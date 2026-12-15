import type { ApprovalRequest, ExternalBackend, ExternalRequest, ExternalResult, RuntimeAction } from '../core/types.ts';
import { acpChoices, acpSelector } from './acp-options.ts';
import { AntigravityWebLookup } from './antigravity-web.ts';
import { activityDeadline } from '../../activity-deadline.ts';
import { NATIVE_CLIENT_INFO } from '../../client-info.ts';
import { ANTIGRAVITY_VERIFICATION_DETAIL, ANTIGRAVITY_VERIFICATION_REQUIRED } from '../../../shared/provider-status.ts';
import {
  JsonRpcProcess, RpcMethodError, approveOnce, bounded, cancelled, preview, record, string,
  type BackendOptions,
} from './rpc.ts';

function permissionKind(value: unknown): ApprovalRequest['kind'] {
  if (value === 'execute') return 'command';
  if (value === 'edit' || value === 'delete' || value === 'move') return 'write';
  if (value === 'fetch') return 'network';
  return 'other';
}

// Some CLI versions send this account gate as the only ACP text and then report end_turn.
const verificationBanner = '⚠ Verification Required';
function normalizeBanner(text: string): string {
  return text.replaceAll('\uFE0F', '').trim();
}

/** ACP v1 client for the official Antigravity CLI; it never reads or copies OAuth tokens. */
export class AntigravityBackend implements ExternalBackend {
  private readonly options: Required<BackendOptions>;

  constructor(options: BackendOptions = {}) {
    this.options = { requestTimeoutMs: options.requestTimeoutMs ?? 30_000, turnTimeoutMs: options.turnTimeoutMs ?? 20 * 60_000 };
  }

  async run(request: ExternalRequest): Promise<ExternalResult> {
    if (request.signal.aborted) throw cancelled();
    if (request.outputSchema !== undefined)
      throw Object.assign(new Error('Antigravity ACP non offre il contratto di output strutturato richiesto.'), {code:'NATIVE_OUTPUT_SCHEMA_UNSUPPORTED'});
    // ACP permission callbacks are not a filesystem boundary: persistent
    // allow rules can let the runtime write without requesting a permission.
    // Refuse before constructing JsonRpcProcess (which starts the CLI).
    if (request.readOnly) throw Object.assign(new Error('Antigravity read-only is unavailable: this adapter cannot enforce a verified filesystem boundary. Use an authorized writer task or another read-only capable runtime.'), { code: 'READ_ONLY_UNSUPPORTED' });
    const web = request.webSearch && request.webQuery ? new AntigravityWebLookup(request.webQuery) : undefined;
    const controller = new AbortController();
    let sessionId = '';
    let prompting = false;
    let finished = false;
    let promptResponse: Promise<unknown> | undefined;
    let text = '';
    let emittedTextLength = 0;
    let textBytes = 0;
    let thinkingStart: number | undefined;
    let thinkingEnd: number | undefined;
    const actions = new Map<string, RuntimeAction>();
    const emitText = () => {
      if (emittedTextLength === text.length) return;
      const delta = text.slice(emittedTextLength);
      emittedTextLength = text.length;
      request.onEvent({ type: 'text', text: delta });
    };
    const rpc = new JsonRpcProcess({
      label: 'Antigravity', command: request.profile.command || 'agy',
      args: request.profile.args ?? ['acp', '--sandbox'],
      cwd: request.cwd, env: request.profile.env,
      requestTimeoutMs: this.options.requestTimeoutMs,
      onNotification: (method, params) => {
        // session/load replays stored messages; the canonical chat already has those.
        if (method !== 'session/update' || !prompting || signal.aborted || params.sessionId !== sessionId) return;
        const update = record(params.update);
        if (update.sessionUpdate === 'agent_message_chunk') {
          const content = record(update.content);
          if (content.type === 'text' && typeof content.text === 'string') {
            textBytes += Buffer.byteLength(content.text);
            if (textBytes > 8 * 1024 * 1024) throw new Error('Antigravity response exceeded the 8 MiB limit.');
            if (content.text) deadline.progress();
            if (signal.aborted) return;
            text += content.text;
            if (emittedTextLength || !verificationBanner.startsWith(normalizeBanner(text))) emitText();
          }
        } else if (update.sessionUpdate === 'agent_thought_chunk') {
          const content = record(update.content);
          if (content.type === 'text' && typeof content.text === 'string' && content.text) {
            deadline.progress();
            if (signal.aborted) return;
            if (thinkingStart === undefined) {
              thinkingStart = performance.now();
              request.onEvent({ type: 'reasoning' });
            }
            thinkingEnd = performance.now();
          }
        } else if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
          web?.observe(update);
          const id = string(update.toolCallId);
          const previous = actions.get(id);
          const title = (string(update.title) || previous?.title || string(update.name) || string(update.kind) || 'tool').slice(0, 512);
          const kind = string(update.kind);
          const locations = Array.isArray(update.locations) ? update.locations.slice(0, 32).map(record)
            .flatMap(location => typeof location.path === 'string' ? [{ path: location.path, line: location.line }] : []) : undefined;
          const action: RuntimeAction = {
            title,
            kind: kind === 'execute' ? 'command' : ['read', 'edit', 'delete', 'move'].includes(kind) ? 'file' : previous?.kind ?? 'tool',
            status: update.status === 'in_progress' ? 'running' : string(update.status) || previous?.status || 'pending',
            detail: locations ? preview(locations).slice(0, 4000) : previous?.detail,
          };
          if (id && (previous || actions.size < 256)) {
            if (!previous || previous.status !== action.status) deadline.progress();
            if (signal.aborted) return;
            actions.set(id, action);
          }
          request.onEvent({ type: 'tool', name: title, detail: action.detail, actionId: id, action });
        } else if (update.sessionUpdate === 'plan') {
          request.onEvent({ type: 'status', text: 'Antigravity updated its task plan.' });
        }
      },
      onRequest: async (method, params) => {
        if (method !== 'session/request_permission') {
          throw new RpcMethodError('This client does not provide file, terminal, or interactive-input capabilities.');
        }
        const cancelledOutcome = { outcome: { outcome: 'cancelled' } };
        if (!prompting || params.sessionId !== sessionId || signal.aborted) return cancelledOutcome;
        const choices = Array.isArray(params.options) ? params.options.map(record) : [];
        const allow = choices.find(option => option.kind === 'allow_once' && typeof option.optionId === 'string');
        const reject = choices.find(option => option.kind === 'reject_once' && typeof option.optionId === 'string');
        // A boolean confirmation cannot authorize a persistent allow_always rule.
        if (!allow) return reject ? { outcome: { outcome: 'selected', optionId: reject.optionId } } : cancelledOutcome;
        const tool = record(params.toolCall);
        const approved = web ? web.permits(tool) : await approveOnce(scopedRequest, {
          title: 'Antigravity requests permission', kind: permissionKind(tool.kind),
          detail: preview({ kind: tool.kind, title: tool.title, locations: tool.locations, input: tool.rawInput, content: tool.content }),
        });
        if (signal.aborted || !prompting) return cancelledOutcome;
        const choice = approved ? allow : reject;
        return choice ? { outcome: { outcome: 'selected', optionId: choice.optionId } } : cancelledOutcome;
      },
    });

    const deadline = activityDeadline(AbortSignal.any([request.signal, controller.signal]), this.options.turnTimeoutMs, request.onProgress, 'Antigravity turn');
    const signal = deadline.signal;
    const scopedRequest = { ...request, signal };
    const run = async (): Promise<ExternalResult> => {
      request.onEvent({ type: 'status', text: 'Connecting to the official Antigravity runtime…' });
      const initialized = record(await rpc.request('initialize', {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: NATIVE_CLIENT_INFO,
      }, { signal }));
      if (initialized.protocolVersion !== 1) throw new Error('Antigravity did not negotiate ACP version 1. Update the CLI or this extension.');
      const capabilities=record(initialized.agentCapabilities);
      const appendSystem=record(record(record(capabilities._meta).antigravity).systemPrompt).append === true;
      if (request.systemInstructions !== undefined && !appendSystem)
        throw Object.assign(new Error('Antigravity non ha confermato il canale per le istruzioni dell’harness. Aggiorna il runtime prima di proseguire.'), {code:'NATIVE_SYSTEM_INSTRUCTIONS_UNSUPPORTED'});
      if (request.resumeId && capabilities.loadSession !== true) {
        throw new Error('This Antigravity version cannot reload saved ACP sessions. Start a new conversation or update the official CLI.');
      }
      const setup = record(await rpc.request(request.resumeId ? 'session/load' : 'session/new', {
        cwd: request.cwd, mcpServers: [], ...(request.resumeId ? { sessionId: request.resumeId } : {}),
        ...(request.systemInstructions !== undefined ? {_meta:{antigravity:{systemPrompt:{append:request.systemInstructions}}}} : {}),
      }, { signal }));
      sessionId = request.resumeId || string(setup.sessionId);
      if (!sessionId) throw new Error('Antigravity did not return an ACP session ID.');
      const options = await this.setModel(rpc, setup, sessionId, request.profile.model.trim(), signal);
      const effort = request.profile.reasoningEffort;
      const thinking = acpSelector(options, 'thought_level');
      if (effort) {
        if (!thinking || !acpChoices(thinking.options).some(option => option.value === effort))
          throw Object.assign(new Error('Antigravity non offre il livello di ragionamento richiesto per questo modello.'), {code:'REASONING'});
        if (thinking.currentValue !== effort) {
          const result = record(await rpc.request('session/set_config_option', { sessionId, configId: thinking.id, value: effort }, { signal }));
          const updated = Array.isArray(result.configOptions) ? result.configOptions.map(record).find(option => option.id === thinking.id) : undefined;
          if (updated?.currentValue !== effort) throw new Error('Antigravity did not confirm the requested reasoning effort.');
        }
      }
      if (signal.aborted) throw cancelled();
      prompting = true;
      // Keep this request alive during cancellation so the agent can acknowledge it.
      promptResponse = rpc.request('session/prompt', {
        sessionId, prompt: [{ type: 'text', text: request.prompt }],
      }, { timeoutMs: null, onSettled: () => { prompting = false; } });
      const response = record(await promptResponse);
      signal.throwIfAborted();
      finished = true;
      if (response.stopReason === 'cancelled') throw cancelled();
      if (normalizeBanner(text) === verificationBanner) {
        throw Object.assign(new Error(ANTIGRAVITY_VERIFICATION_DETAIL), {
          code: ANTIGRAVITY_VERIFICATION_REQUIRED, status: 409
        });
      }
      if (response.stopReason !== 'end_turn' && response.stopReason !== 'refusal') {
        const stop = response.stopReason === 'max_tokens' || response.stopReason === 'max_turn_requests' ? response.stopReason : 'unsupported stop reason';
        throw new Error(`Antigravity stopped before completing the task (${stop}).`);
      }
      emitText();
      if (response.stopReason === 'refusal') request.onEvent({ type: 'status', text: 'Antigravity declined this request.' });
      return {
        text,
        sessionId,
        ...(web && {webResearch:web.research(text),webDiagnostics:web.diagnostics()}),
        ...(thinkingStart !== undefined ? { thinkingMs: (thinkingEnd ?? performance.now()) - thinkingStart } : {}),
        ...(actions.size ? { actions: [...actions.values()] } : {})
      };
    };

    try {
      return await bounded(run(), deadline.signal, undefined, 'Antigravity turn', rpc.failure);
    } finally {
      deadline.dispose();
      controller.abort();
      if (prompting && sessionId && !finished) {
        rpc.notify('session/cancel', { sessionId });
        if (promptResponse) await bounded(promptResponse, new AbortController().signal, 300, 'Antigravity cancellation').catch(() => undefined);
      }
      rpc.dispose();
    }
  }

  private async setModel(rpc: JsonRpcProcess, setup: Record<string, unknown>, sessionId: string, model: string, signal: AbortSignal): Promise<Record<string, unknown>[]> {
    const configs = Array.isArray(setup.configOptions) ? setup.configOptions.map(record) : [];
    if (!model || model === 'current' || model === 'default') return configs;
    const config = acpSelector(configs, 'model');
    if (config) {
      if (!acpChoices(config.options).some(option => option.value === model)) {
        throw new Error('The selected model is not offered to this Antigravity ACP client. Choose a model in the official CLI or use "current".');
      }
      if (config.currentValue === model) return configs;
      const result = record(await rpc.request('session/set_config_option', { sessionId, configId: config.id, value: model }, { signal }));
      const updatedOptions = Array.isArray(result.configOptions) ? result.configOptions.map(record) : [];
      const updated = updatedOptions.find(option => option.id === config.id);
      if (!updated || updated.currentValue !== model) throw new Error('Antigravity did not confirm the requested model change.');
      return updatedOptions;
    }
    // Compatibility with agents exposing the earlier ACP model selector.
    const models = record(setup.models);
    const available = Array.isArray(models.availableModels) ? models.availableModels.map(record) : [];
    if (!available.some(option => option.modelId === model)) {
      throw new Error('Antigravity did not advertise the requested model. Use "current" to keep the official CLI selection.');
    }
    if (models.currentModelId !== model) await rpc.request('session/set_model', { sessionId, modelId: model }, { signal });
    return [];
  }
}
