import type { ExternalBackend, ExternalRequest, ExternalResult, RuntimeAction, Usage } from '../core/types.ts';
import { activityDeadline } from '../../activity-deadline.ts';
import { codexArgs, confirmCodexProfile } from './codex-profile.ts';
import { codexAccountIdentity, codexIncludedUsage, codexIncludedQuotaRemaining } from './codex-entitlement.ts';
import { quotaSnapshot } from '../inspect.ts';
import { NATIVE_CLIENT_INFO } from '../../client-info.ts';
import { providerAccessFailure } from '../../../provider-access.ts';
import {
  JsonRpcProcess, RpcMethodError, approveOnce, bounded, cancelled, deferred, preview, record, string,
  type BackendOptions,
} from './rpc.ts';

import { terminalReceipt } from '../../../shared/turn-trace.ts';
import { publicSummaries } from '../core/summary.ts';
import { providerWebReceipt, providerWebSource } from '../../provider-web-search.ts';
import type { WebSource } from '../../../shared/web-research.ts';

type Data = Record<string, unknown>;
const supportedTools = ['commandExecution', 'fileChange', 'mcpToolCall', 'dynamicToolCall', 'webSearch', 'imageView', 'collabAgentToolCall', 'collabToolCall'];

function tokenUsage(value: unknown): Usage | undefined {
  const data = record(value);
  const input = data.inputTokens;
  const output = data.outputTokens;
  if (typeof input !== 'number' || typeof output !== 'number' || !Number.isSafeInteger(input) || !Number.isSafeInteger(output) || input < 0 || output < 0) return;
  const cached = data.cachedInputTokens;
  return {
    inputTokens: input, outputTokens: output,
    ...(typeof cached === 'number' && Number.isSafeInteger(cached) && cached >= 0 ? { cachedInputTokens: cached } : {}),
  };
}

/** Native Codex app-server adapter. Authentication and tool execution stay in the official CLI. */
export class CodexBackend implements ExternalBackend {
  private readonly options: Required<BackendOptions>;

  constructor(options: BackendOptions = {}) {
    this.options = { requestTimeoutMs: options.requestTimeoutMs ?? 30_000, turnTimeoutMs: options.turnTimeoutMs ?? 20 * 60_000 };
  }

  async run(request: ExternalRequest): Promise<ExternalResult> {
    if (request.signal.aborted) throw cancelled();
    const includedUsage = request.includedUsageOnly === true;
    const webSearch = includedUsage && request.webSearch === true;
    const forbiddenTextTool = (type:string) => includedUsage && supportedTools.includes(type) && !(webSearch && type === 'webSearch');
    const webSources = new Map<string,WebSource>();
    // Keep room for pages opened after the search listing. A repeated event
    // can add metadata, but never downgrade an observed page to a snippet.
    const rememberSource = (source:WebSource, opened = false) => {
      const previous = webSources.get(source.url);
      if (!previous && webSources.size >= 20) {
        if (!opened) return;
        const expendable = [...webSources.values()].reverse().find(row=>row.retrieval !== 'page');
        if (!expendable) return;
        webSources.delete(expendable.url);
      }
      webSources.set(source.url, {
        ...source,
        title: previous && source.title === new URL(source.url).hostname ? previous.title : source.title,
        excerpt: source.excerpt || previous?.excerpt || '',
        ...(opened || previous?.retrieval === 'page' ? {retrieval:'page'} : {}),
      });
    };
    let webSearchCompleted = false;
    const observeWebSearch = (item: Data) => {
      if (!webSearch || item.type !== 'webSearch' || !string(item.id)) return;
      webSearchCompleted = true;
      if (Array.isArray(item.results)) {
        for (const entry of item.results.slice(0, 20)) {
          const row = record(entry);
          const source = providerWebSource(row.url ?? row.uri ?? row.link, row.title, row.snippet ?? row.description ?? row.excerpt);
          if (source) rememberSource(source);
        }
      }
      const action = record(item.action);
      if (action.type !== 'openPage' && action.type !== 'findInPage') return;
      const source = providerWebSource(action.url);
      if (source) rememberSource(source,true);
    };
    if (includedUsage && (!request.readOnly || request.resumeId || request.workspaceTools))
      throw Object.assign(new Error('Il piano Codex è disponibile per chat testuale senza strumenti del progetto.'), { code: 'INCLUDED_USAGE_ONLY' });
    const controller = new AbortController();
    const completion = deferred<void>();
    const turnReady = deferred<void>();
    let threadId = '';
    let turnId = '';
    let capturing = false;
    let finished = false;
    let textBytes = 0;
    let usage: Usage | undefined;
    let knownQuotaObserved = false;
    const summaries = publicSummaries('codex', summary => request.onEvent({type:'summary', summary}));
    const recordSummaryItem = (item: Data) => {
      if (item.type !== 'reasoning' || !Array.isArray(item.summary)) return;
      const id = string(item.id) || 'reasoning';
      const text = item.summary.filter((part): part is string => typeof part === 'string').join('\n\n');
      summaries.item(id, text);
    };
    let thinkingStart: number | undefined;
    let thinkingEnd: number | undefined;
    const observeReasoning = () => {
      if (thinkingStart === undefined) {
        thinkingStart = performance.now();
        request.onEvent({ type: 'reasoning' });
      }
      thinkingEnd = performance.now();
    };
    const actions: NonNullable<ExternalResult['actions']> = [];
    // Thread totals must never be charged again when resuming a saved thread.
    let baseline: Usage | undefined = request.resumeId ? undefined : { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 };
    const messages = new Map<string, string>();
    const messagePhases = new Map<string,string>();
    const completedMessages = new Map<string,{text:string;phase?:string}>();
    const toolItems = new Map<string, Data>();
    const early: Array<[string, Data]> = [];
    const observedToolPhases = new Set<string>();
    const workspaceTools = request.workspaceTools;
    const toolNames = new Map(workspaceTools?.definitions.map(tool => [`yed1z_${tool.name}`, tool]) ?? []);
    const workspaceCalls = new Set<string>();

    const append = (id: string, text: string, delta = false) => {
      if (!text || finished) return;
      textBytes += Buffer.byteLength(text);
      if (textBytes > 8 * 1024 * 1024) {
        completion.reject(new Error('Codex response exceeded the 8 MiB limit.'));
        return;
      }
      messages.set(id, (messages.get(id) ?? '') + text);
      if (messagePhases.get(id) === 'commentary') {
        if (delta) summaries.delta(id, 0, text);
      } else if (!request.outputSchema) request.onEvent({ type: 'text', text });
    };

    const observeMessage = (item:Data, completed:boolean) => {
      const id=string(item.id);
      if (item.type!=='agentMessage' || !id) return;
      // Only the item carries the phase. Keep legacy unmarked deltas on the answer stream.
      if (typeof item.phase==='string') messagePhases.set(id,item.phase);
      if (!completed) return;
      const text=typeof item.text==='string' ? item.text : messages.get(id) ?? '';
      if (!messages.has(id)) append(id,text);
      else if (request.outputSchema && messages.get(id)!==text) {
        textBytes+=Buffer.byteLength(text);
        if (textBytes>8*1024*1024) {completion.reject(new Error('Codex response exceeded the 8 MiB limit.'));return;}
        messages.set(id,text);
      }
      const phase = messagePhases.get(id);
      if (phase === 'commentary') summaries.item(id, text);
      else if (request.outputSchema) completedMessages.set(id,{text,phase});
    };

    const finish = (turn: Data) => {
      if (finished || string(turn.id) !== turnId) return;
      const status = string(turn.status);
      if (status === 'inProgress') return;
      if (Array.isArray(turn.items)) {
        for (const item of turn.items) {
          const data = record(item);
          if (forbiddenTextTool(string(data.type))) {
            completion.reject(new Error('Codex ha richiesto uno strumento fuori dalla chat testuale.'));
            return;
          }
          recordSummaryItem(data);
          observeWebSearch(data);
          observeMessage(data,true);
        }
      }
      finished = true;
      if (status === 'completed') completion.resolve();
      else if (status === 'interrupted') completion.reject(cancelled());
      else {
        const details = record(turn.error);
        const info = details.codexErrorInfo;
        const code = string(info);
        const access=providerAccessFailure({code,message:string(details.message)});
        if(access){completion.reject(Object.assign(new Error(access.message),{providerCode:access.code}));return;}
        if (code === 'usageLimitExceeded' || Object.values(record(info)).some(value => record(value).httpStatusCode === 429)) {
          completion.reject(Object.assign(new Error('Codex ha raggiunto un limite del provider. Riprova dopo il ripristino della quota.'), { status: 429 }));
          return;
        }
        const allowedCodes = ['contextWindowExceeded', 'badRequest', 'unauthorized', 'sandboxError'];
        completion.reject(new Error(`Codex turn ${status === 'failed' ? 'failed' : 'ended with an unsupported status'}${allowedCodes.includes(code) ? ` (${code})` : ''}. Check the official CLI for details.`));
      }
    };

    const notification = (method: string, params: Data) => {
      // A single RPC read may contain queued events beyond an expired turn.
      if (signal.aborted) return;
      if (method === 'account/rateLimits/updated') {
        // This notification is account-scoped in the official protocol. If a
        // compatible runtime supplies thread scope, reject unrelated threads.
        if (params.threadId && params.threadId !== threadId && params.threadId !== request.resumeId) return;
        const quota = quotaSnapshot(params);
        if (quota.state !== 'unknown') knownQuotaObserved = true;
        request.onEvent({ type: 'quota', quota: { ...quota, source: 'codex_notification', partial: true } });
        return;
      }
      // A resume baseline can arrive before the thread/resume acknowledgement.
      // Accept it only for the exact persisted thread; unrelated events stay out.
      if (params.threadId && params.threadId !== threadId
        && !(method === 'thread/tokenUsage/updated' && !capturing && request.resumeId && params.threadId === request.resumeId)) return;
      if (method === 'thread/tokenUsage/updated' && !capturing) {
        baseline = tokenUsage(record(params.tokenUsage).total) ?? baseline;
        return;
      }
      if (!capturing || finished) return;
      if (!turnId) {
        if (early.length >= 1000) completion.reject(new Error('Codex sent too many events before acknowledging the turn.'));
        else early.push([method, params]);
        return;
      }
      if (params.turnId && params.turnId !== turnId) return;
      if (method === 'turn/completed') { finish(record(params.turn)); return; }
      // A structured call may yield many deltas before a validated final
      // message. Renew on actual work scoped to this turn, never on quota,
      // retry status, unrelated notifications or raw transport traffic.
      const currentTurn = params.threadId === threadId && params.turnId === turnId;
      if (currentTurn && string(params.delta) && (
        method === 'item/agentMessage/delta' || method === 'item/reasoning/textDelta' ||
        method === 'item/reasoning/summaryTextDelta' ||
        (method === 'item/commandExecution/outputDelta' || method === 'item/fileChange/outputDelta') &&
          toolItems.has(string(params.itemId))
      )) deadline.progress();
      if (signal.aborted) return;
      if (method === 'item/agentMessage/delta') {
        append(string(params.itemId) || 'assistant', string(params.delta), true);
      } else if (method === 'item/reasoning/textDelta' || method === 'item/reasoning/summaryPartAdded') {
        observeReasoning();
      } else if (method === 'item/reasoning/summaryTextDelta') {
        const delta = string(params.delta);
        const id = string(params.itemId) || 'reasoning';
        if (delta) {
          observeReasoning();
          const section = typeof params.summaryIndex === 'number' ? params.summaryIndex : 0;
          summaries.delta(id, section, delta);
        }
      } else if (method === 'item/started' || method === 'item/completed') {
        const item = record(params.item);
        const id = string(item.id);
        const type = string(item.type);
        if (type === 'reasoning') {
          observeReasoning();
          if (method === 'item/completed') recordSummaryItem(item);
        }
        observeMessage(item,method==='item/completed');
        if (supportedTools.includes(type)) {
          if (forbiddenTextTool(type)) {
            completion.reject(new Error('Codex ha richiesto uno strumento fuori dalla chat testuale.'));
            return;
          }
          const phase = method + '/' + id;
          if (currentTurn && id && observedToolPhases.size < 512 && !observedToolPhases.has(phase)) {
            observedToolPhases.add(phase);
            deadline.progress();
            if (signal.aborted) return;
          }
          if (method === 'item/started' && toolItems.size < 256) toolItems.set(id, item);
          if (method === 'item/completed') observeWebSearch(item);
          const command = item.command ?? toolItems.get(id)?.command;
          const terminal = type === 'commandExecution' && typeof command === 'string'
            ? terminalReceipt(command, string(item.cwd ?? toolItems.get(id)?.cwd) || undefined, typeof item.aggregatedOutput === 'string' ? item.aggregatedOutput : undefined, false, typeof item.exitCode === 'number' ? item.exitCode : undefined) : undefined;
          const status = type === 'dynamicToolCall' && item.success === false ? 'failed' : string(item.status) || (method === 'item/started' ? 'inProgress' : 'completed');
          const detail = preview({ status, command: terminal?.command, cwd: item.cwd, tool: item.tool, server: item.server }).slice(0, 4000);
          const action: RuntimeAction = {
            title: terminal?.command ?? (string(item.tool) || type),
            kind: type === 'commandExecution' ? 'command' : type === 'fileChange' ? 'file' : 'tool',
            detail: terminal ? undefined : detail, terminal, status,
          };
          request.onEvent({ type: 'tool', name: type, detail, actionId: id, action });
          if (method === 'item/completed' && actions.length < 256) actions.push(action);
          if (method === 'item/completed') toolItems.delete(id);
        }
      } else if (method === 'thread/tokenUsage/updated' && baseline) {
        const total = tokenUsage(record(params.tokenUsage).total);
        if (total && total.inputTokens >= baseline.inputTokens && total.outputTokens >= baseline.outputTokens) {
          usage = {
            inputTokens: total.inputTokens - baseline.inputTokens,
            outputTokens: total.outputTokens - baseline.outputTokens,
            ...(total.cachedInputTokens !== undefined && baseline.cachedInputTokens !== undefined && total.cachedInputTokens >= baseline.cachedInputTokens
              ? { cachedInputTokens: total.cachedInputTokens - baseline.cachedInputTokens } : {}),
          };
          request.onEvent({ type: 'usage', usage });
        }
      } else if (method === 'turn/plan/updated') {
        request.onEvent({ type: 'status', text: 'Codex updated its task plan.' });
      } else if (method === 'error' && params.willRetry === true) {
        const details=record(params.error),access=providerAccessFailure({code:string(details.codexErrorInfo)||string(details.code),message:string(details.message)});
        if(access){completion.reject(Object.assign(new Error(access.message),{providerCode:access.code}));return;}
        request.onEvent({ type: 'status', text: 'Codex is retrying a temporary runtime error.' });
      }
    };

    const rpc = new JsonRpcProcess({
      label: 'Codex', command: request.profile.command || 'codex',
      args: codexArgs(request.profile, false, Boolean(workspaceTools), includedUsage, webSearch),
      cwd: request.cwd, env: includedUsage ? { CODEX_HOME: request.profile.env?.CODEX_HOME ?? '' } : request.profile.env,
      requestTimeoutMs: this.options.requestTimeoutMs,
      omitJsonRpcVersion: true,
      onNotification: notification,
      onRequest: async (method, params) => {
        if (method === 'item/tool/call' && workspaceTools) {
          const reply = (success: boolean, text: string) => ({ success, contentItems: [{ type: 'inputText', text: text.slice(0, 96000) }] });
          if (!capturing || signal.aborted || params.namespace) return reply(false, 'Workspace tool is not available for this turn.');
          await bounded(turnReady.promise, signal, this.options.requestTimeoutMs, 'Codex turn acknowledgement');
          if (params.threadId !== threadId || params.turnId !== turnId || finished) return reply(false, 'Workspace tool request is outside the active turn.');
          const tool = toolNames.get(string(params.tool));
          const callId = string(params.callId);
          if (!callId.trim() || callId.length > 512 || workspaceCalls.has(callId))
            return reply(false, 'Workspace tool call ID is missing, invalid or already used in this turn.');
          if (!tool || workspaceCalls.size >= 64) return reply(false, 'Workspace tool is unavailable or its call limit was reached.');
          if (!params.arguments || typeof params.arguments !== 'object' || Array.isArray(params.arguments))
            return reply(false, 'Workspace tool arguments must be a JSON object.');
          // Bind the model call independently of its RPC envelope, before
          // awaiting execution. A duplicate request can already be in flight.
          workspaceCalls.add(callId);
          deadline.progress();
          signal.throwIfAborted();
          const result = await workspaceTools.execute(tool.name, record(params.arguments), signal);
          if (finished || signal.aborted) return reply(false, 'Turn closed. Check the recorded operation before continuing.');
          deadline.progress();
          return reply(result.ok, result.output);
        }
        if (method === 'mcpServer/elicitation/request') return { action: 'decline', content: null };
        if (method === 'item/permissions/requestApproval') {
          // Do not grant an unfamiliar filesystem/network permission profile by accident.
          request.onEvent({ type: 'status', text: 'An additional Codex permission profile was declined. This adapter supports single command and file approvals.' });
          return { permissions: {}, scope: 'turn' };
        }
        const fileChange = method === 'item/fileChange/requestApproval';
        const command = method === 'item/commandExecution/requestApproval';
        if (!fileChange && !command) throw new RpcMethodError('This client does not implement the requested interactive capability.');
        if (!capturing || signal.aborted || request.readOnly) return { decision: signal.aborted ? 'cancel' : 'decline' };
        await bounded(turnReady.promise, signal, this.options.requestTimeoutMs, 'Codex turn acknowledgement');
        if (params.threadId !== threadId || params.turnId !== turnId || finished) return { decision: 'decline' };
        const network = record(params.networkApprovalContext);
        const isNetwork = Object.keys(network).length > 0;
        const item = toolItems.get(string(params.itemId));
        // A request for additional rights is not covered by a project command
        // or file grant, even when it arrives on the same RPC method.
        const extended = params.grantRoot != null || params.additionalPermissions != null;
        const approved = await approveOnce(scopedRequest, {
          title: isNetwork ? 'Codex requests network access' : extended ? 'Codex requests additional permissions'
            : fileChange ? 'Codex requests a file change' : 'Codex requests command execution',
          kind: isNetwork ? 'network' : extended ? 'other' : fileChange ? 'write' : 'command',
          detail: preview({ reason: params.reason, command: params.command, cwd: params.cwd,
            grantRoot: params.grantRoot, network: isNetwork ? network : undefined,
            changes: fileChange ? item?.changes : undefined,
            commandActions: params.commandActions,
            additionalPermissions: params.additionalPermissions,
          }),
        });
        // Never persist an exec-policy amendment or a session-wide allow rule.
        const available = Array.isArray(params.availableDecisions) ? params.availableDecisions : undefined;
        return { decision: signal.aborted || finished ? 'cancel' : approved && (!available || available.includes('accept')) ? 'accept' : 'decline' };
      },
    });

    const run = async (): Promise<ExternalResult> => {
      request.onEvent({ type: 'status', text: 'Connecting to the official Codex runtime…' });
      const initialized = await rpc.request('initialize', {
        clientInfo: NATIVE_CLIENT_INFO,
        capabilities: { experimentalApi: Boolean(workspaceTools), requestAttestation: false },
      }, { signal });
      rpc.notify('initialized');
      await confirmCodexProfile(rpc, initialized, request.profile.env?.CODEX_HOME, signal, false,
        workspaceTools || includedUsage ? request.cwd : undefined, includedUsage, webSearch);
      if (includedUsage) {
        const [account, limits] = await Promise.all([
          rpc.request('account/read', { refreshToken: false }, { signal }),
          rpc.request('account/rateLimits/read', {}, { signal }),
        ]);
        const identity = codexAccountIdentity(account);
        const extraCreditsAuthorized = !!request.codexExtraCreditsIdentity;
        if (extraCreditsAuthorized && identity !== request.codexExtraCreditsIdentity)
          throw Object.assign(new Error('Il profilo ChatGPT attuale è diverso da quello autorizzato per i crediti Codex.'), { code: 'INCLUDED_USAGE_ONLY' });
        const access = codexIncludedUsage(account, limits, extraCreditsAuthorized);
        const configuredReserve = request.observedQuotaReservePercent ?? 0;
        const reserve = request.codexSharedIncludedOnly ? Math.max(5, configuredReserve) : configuredReserve;
        const remaining = codexIncludedQuotaRemaining(limits);
        const atReserve = reserve > 0 && remaining !== undefined && remaining <= reserve;
        if (!access.eligible && (!access.quotaExhausted || !atReserve))
          throw Object.assign(new Error(access.reason), { code: 'INCLUDED_USAGE_ONLY' });
        if (request.codexSharedIncludedOnly && remaining === undefined)
          throw Object.assign(new Error('Codex non ha comunicato la quota inclusa attiva. Riprova dopo l’aggiornamento dell’account.'), { code: 'INCLUDED_USAGE_ONLY' });
        if (!extraCreditsAuthorized && (!request.codexNoReloadIdentity || identity !== request.codexNoReloadIdentity))
          throw Object.assign(new Error('Per questo profilo Codex serve la conferma del titolare che la ricarica automatica è disattivata.'), { code: 'INCLUDED_USAGE_ONLY' });
        knownQuotaObserved = true;
        request.onEvent({type:'quota', quota: { ...quotaSnapshot(limits), source: 'codex_app_server', partial: false }});
        if (atReserve)
          throw Object.assign(new Error(`Riserva quota Codex del ${reserve}% raggiunta. Residuo ${remaining.toLocaleString('it-IT', {maximumFractionDigits: 2})}%. Attendi il ripristino o scegli un modello disponibile.`),
            { code: 'QUOTA_RESERVE', status: 429 });
      }
      const model = request.profile.model.trim();
      const modelOverride = model && model !== 'default' && model !== 'current' ? { model } : {};
      const policy = {
        cwd: request.cwd,
        approvalPolicy: includedUsage ? 'never' : 'on-request',
        approvalsReviewer: 'user',
        sandbox: request.readOnly ? 'read-only' : 'workspace-write',
        ...(includedUsage ? { modelProvider: 'openai', ephemeral: true, allowProviderModelFallback: false } : {}),
        ...modelOverride,
      };
      const thread = record(await rpc.request(request.resumeId ? 'thread/resume' : 'thread/start', {
        ...policy,
        ...(request.systemInstructions !== undefined ? {developerInstructions:request.systemInstructions} : {}),
        ...(request.resumeId ? { threadId: request.resumeId, excludeTurns: true } : {}),
        ...(!request.resumeId && workspaceTools ? { dynamicTools: [...toolNames].map(([name, tool]) => ({ type: 'function', name, description: tool.description, inputSchema: tool.parameters, deferLoading: false })) } : {}),
      }, { signal }));
      // The resume key is thread.id, not sessionId (which can name the root of a fork tree).
      threadId = string(record(thread.thread).id);
      if (!threadId) throw new Error('Codex did not return a thread ID. Update the official CLI.');
      const effectiveSandbox = string(record(thread.sandbox).type);
      if ((request.readOnly && effectiveSandbox !== 'readOnly')
        || (effectiveSandbox && !request.readOnly && effectiveSandbox !== 'workspaceWrite')) {
        throw new Error('Codex did not confirm the requested sandbox policy. Check the official CLI configuration.');
      }
      if (thread.approvalsReviewer && thread.approvalsReviewer !== 'user') {
        throw new Error('Codex did not route approvals to the user. Check the official CLI approval settings.');
      }
      if (includedUsage) {
        if (thread.modelProvider !== 'openai' || thread.approvalPolicy !== 'never' || record(thread.thread).ephemeral !== true
          || thread.cwd !== request.cwd || record(thread.sandbox).networkAccess !== false
          || (modelOverride.model && thread.model !== modelOverride.model))
          throw Object.assign(new Error('Codex non ha confermato il runtime testuale ufficiale.'), { code: 'NATIVE_WORKSPACE_SETUP' });
      }
      const sandboxPolicy = request.readOnly
        ? { type: 'readOnly', networkAccess: false }
        : { type: 'workspaceWrite', writableRoots: [request.cwd], networkAccess: false,
          excludeTmpdirEnvVar: true, excludeSlashTmp: true };
      capturing = true;
      const started = record(await rpc.request('turn/start', {
        threadId, cwd: request.cwd, input: [{ type: 'text', text: request.prompt, text_elements: [] }],
        approvalPolicy: policy.approvalPolicy, approvalsReviewer: 'user', sandboxPolicy, ...modelOverride,
        ...(request.outputSchema !== undefined ? {outputSchema:request.outputSchema} : {}),
        ...(request.profile.reasoningEffort ? { effort: request.profile.reasoningEffort } : {}),
        summary: 'auto',
      }, { signal }));
      const turn = record(started.turn);
      turnId = string(turn.id);
      if (!turnId) throw new Error('Codex did not return a turn ID.');
      turnReady.resolve();
      for (const [method, params] of early) notification(method, params);
      early.length = 0;
      if (turn.status !== 'inProgress') finish(turn);
      await completion.promise;
      signal.throwIfAborted();
      const answers = [...messages].filter(([id]) => messagePhases.get(id) !== 'commentary').map(([, text]) => text);
      let text=answers.join('\n\n');
      if (request.outputSchema) {
        const terminal=[...completedMessages.values()];
        const final=terminal.filter(item=>item.phase==='final_answer').at(-1) ?? terminal.filter(item=>item.phase===undefined).at(-1);
        if (!final?.text.trim()) throw Object.assign(new Error('Codex non ha restituito un messaggio finale per il contratto strutturato.'),{code:'NATIVE_STRUCTURED_OUTPUT_MISSING'});
        text=final.text;
        request.onEvent({type:'text',text});
      }
      return {
        text,
        ...(webSearchCompleted && { webResearch:providerWebReceipt('Codex',[...webSources.values()]
          .sort((a,b)=>Number(b.retrieval==='page')-Number(a.retrieval==='page')).slice(0,8),answers.at(-1) ?? '') }),
        sessionId: threadId,
        ...(usage ? { usage } : {}),
        reasoningSummary: summaries.snapshot(),
        ...(thinkingStart !== undefined ? { thinkingMs: (thinkingEnd ?? performance.now()) - thinkingStart } : {}),
        ...(actions.length ? { actions } : {})
      };
    };

    const deadline = activityDeadline(AbortSignal.any([request.signal, controller.signal]), this.options.turnTimeoutMs, request.onProgress, 'Codex turn');
    const signal = deadline.signal;
    const scopedRequest = { ...request, signal };
    try {
      const result = await bounded(run(), signal, undefined, 'Codex turn', rpc.failure);
      deadline.dispose();
      // Optional account observation is outside the turn failure race. A CLI
      // closing, lacking this RPC, or timing out cannot fail a completed task.
      if (!request.signal.aborted) {
        try {
          const quota = quotaSnapshot(await rpc.request('account/rateLimits/read', {}, {
            timeoutMs: Math.min(1500, this.options.requestTimeoutMs), signal: request.signal,
          }));
          request.onEvent({ type: 'quota', quota: { ...quota, source: 'codex_app_server', partial: false } });
        } catch {
          if (!request.signal.aborted && !knownQuotaObserved) {
            request.onEvent({ type: 'quota', quota: { ...quotaSnapshot({}), source: 'not_reported', partial: false } });
          }
        }
      }
      return result;
    } finally {
      deadline.dispose();
      controller.abort();
      turnReady.reject(cancelled());
      completion.reject(cancelled());
      if (threadId && turnId && !finished) {
        await rpc.request('turn/interrupt', { threadId, turnId }, { timeoutMs: 300 }).catch(() => undefined);
      }
      rpc.dispose();
    }
  }
}
