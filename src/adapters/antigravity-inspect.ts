import { mkdtemp, rm } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AdapterConnection, DiscoveryResult, DiscoveredModel } from './types.ts';
import { cleanLabel, unknownQuota } from './http-utils.ts';
import { NATIVE_CLIENT_INFO } from './client-info.ts';
import { advertisedWindow } from './model-windows.ts';
import { providerAccessFailure } from '../provider-access.ts';
import { validReasoningEffort } from '../model-reasoning.ts';
import { acpChoices, acpSelector } from './vendor/backends/acp-options.ts';
import { JsonRpcProcess, RpcMethodError, RpcRemoteError, bounded, deferred, record } from './vendor/backends/rpc.ts';

// A usage_update is scoped to a session, not a model. After switching,
// wait for the CLI's matching config_option_update before accepting it.
// The response and notifications can arrive in one JSON-RPC read.
class SessionWindow {
  private session = '';
  private expected = '';
  private confirmed = true;
  private initial = new Map<string, number>();
  private sample = deferred<number>();

  notify(method: string, params: Record<string, unknown>) {
    const id = params.sessionId;
    if (method !== 'session/update' || typeof id !== 'string' || (this.session && id !== this.session)) return;
    const update = record(params.update);
    if (update.sessionUpdate === 'config_option_update' && this.expected && Array.isArray(update.configOptions)) {
      this.confirmed = acpSelector(update.configOptions.map(record), 'model')?.currentValue === this.expected;
    } else if (update.sessionUpdate === 'usage_update' && this.confirmed) {
      const size = advertisedWindow({contextWindow:update.size});
      if (!size || update.used !== 0) return;
      if (this.session) this.sample.resolve(size);
      else if (this.initial.size < 8) this.initial.set(id, size);
    }
  }

  start(id: string) {
    this.session = id;
    const early = this.initial.get(id);
    if (early) this.sample.resolve(early);
    this.initial.clear();
  }

  selecting(model: string) {
    this.expected = model;
    this.confirmed = false;
    this.sample = deferred<number>();
  }

  read(signal: AbortSignal, wait: number) {
    return Promise.race([this.sample.promise, delay(wait, undefined, {signal}).catch(() => undefined)]);
  }
}

/** Metadata-only ACP handshake. No prompt, tool capability, permission grant or OAuth-token read. */
export async function inspectAntigravity(options: { connection: AdapterConnection; signal: AbortSignal; timeoutMs?: number }): Promise<DiscoveryResult & { authenticated: boolean; capabilities: Record<string, unknown> }> {
  const timeoutMs = options.timeoutMs ?? 10000;
  const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-acp-inspection-'));
  const window = new SessionWindow();
  const rpc = new JsonRpcProcess({
    label: 'Antigravity inspection', command: options.connection.command || 'agy',
    args: options.connection.args ?? ['acp', '--sandbox'], cwd: directory, env: options.connection.env,
    requestTimeoutMs: timeoutMs,
    onNotification: (method, params) => window.notify(method, params),
    onRequest: async () => { throw new RpcMethodError('Model inspection does not authorize file, terminal or tool actions.'); }
  });
  const run = async () => {
    const initialized = record(await rpc.request('initialize', {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, auth: { terminal: true } },
      clientInfo: NATIVE_CLIENT_INFO
    }, { signal: options.signal }));
    if (initialized.protocolVersion !== 1) throw new Error('Antigravity ACP version is unsupported. Update the official CLI or this adapter.');
    const authMethods = (Array.isArray(initialized.authMethods) ? initialized.authMethods : []).slice(0, 16)
      .map(value => record(value)).map(value => ({ id: cleanLabel(value.id), label: cleanLabel(value.name), terminal: value.type === 'terminal' })).filter(value => value.id);
    const capabilities = { modes: ['agent'], login: authMethods.some(method => method.terminal), inspection: true, authMethods, approvalBoundary: 'official-runtime', readOnly: false, readOnlyStatus: 'unsupported', writes: 'trusted-operator-only', commands: 'official-runtime-policy' };
    let session: Record<string, unknown>;
    try {
      session = record(await rpc.request('session/new', { cwd: directory, mcpServers: [] }, { signal: options.signal }));
    } catch (error) {
      const access=providerAccessFailure(error);
      if (access && access.kind !== 'authentication') throw error;
      if (!(error instanceof RpcRemoteError) || error.code !== -32000) throw error;
      return { models: [], authenticated: false, quota: unknownQuota(), capabilities,
        warnings: ['Accesso Antigravity richiesto. Completa il login ufficiale nel profilo indicato, poi verifica l’account.'] };
    }
    if (typeof session.sessionId !== 'string' || !session.sessionId) throw new Error('Antigravity did not confirm an ACP session.');
    window.start(session.sessionId);
    const models = new Map<string, DiscoveredModel>();
    const add = (id: unknown, name: unknown) => {
      const key = cleanLabel(id);
      if (key && models.size < 500) models.set(key, { id: key, label: cleanLabel(name, key), capabilities: ['chat', 'tools'], capabilitySource: 'provider' });
    };
    const configs = (Array.isArray(session.configOptions) ? session.configOptions : []).map(record);
    const modelSelector = acpSelector(configs, 'model');
    const modelOptions = acpChoices(modelSelector?.options);
    for (const option of modelOptions) add(option.value, option.name);
    const legacy = record(session.models);
    const variants = (Array.isArray(legacy.availableModels) ? legacy.availableModels : []).slice(0, 500).map(record);
    if (!modelSelector) for (const variant of variants) add(variant.modelId, variant.name);
    for (const model of models.values()) {
      const option = modelOptions.find(row => row.value === model.id);
      const variant = variants.find(row => row.modelId === model.id);
      const window = (option && advertisedWindow(option)) ?? (variant && advertisedWindow(variant));
      if (window) model.contextWindow = window;
    }
    const current = cleanLabel(modelSelector?.currentValue);
    if (modelSelector) for (const model of models.values()) {
      const prefix = model.id + '-';
      const efforts = variants.flatMap(({modelId}) =>
        typeof modelId === 'string' && modelId.startsWith(prefix) ? [modelId.slice(prefix.length)] : []).filter(validReasoningEffort);
      if (efforts.length) model.supportedReasoningEfforts = [...new Set(efforts)];
    }
    const optionsSignal = AbortSignal.any([options.signal, AbortSignal.timeout(Math.min(timeoutMs, 6_000))]);
    const initial = models.get(current);
    const observed = new Map<number, string>();
    const measure = async (model: DiscoveredModel, wait: number) => {
      const size = await window.read(optionsSignal, wait);
      if (!size) return;
      observed.set(size, model.id);
      if (!model.contextWindow) model.acpContextWindow = size;
    };
    if (initial) await measure(initial, 120);
    let selected = current;
    const select = async (model: DiscoveredModel) => {
      if (!modelSelector?.id || !initial || optionsSignal.aborted) return;
      const signal = AbortSignal.any([optionsSignal, AbortSignal.timeout(1_500)]);
      window.selecting(model.id);
      selected = '';
      const configured = await rpc.request('session/set_config_option', {
        sessionId: session.sessionId, configId: modelSelector.id, value: model.id
      }, { signal }).then(record, () => undefined);
      if (!Array.isArray(configured?.configOptions)) return;
      const options = configured.configOptions.map(record);
      const selector = acpSelector(options, 'model');
      if (selector?.currentValue !== model.id) return;
      selected = model.id;
      const option = acpChoices(selector.options).find(row => row.value === model.id);
      if (option) model.contextWindow ??= advertisedWindow(option);
      if (observed.size) await measure(model, 65);
      return options;
    };
    for (const model of models.values()) {
      if (optionsSignal.aborted) break;
      const options = model.id === current ? configs : await select(model);
      if (!options) continue;
      const offered = acpChoices(acpSelector(options, 'thought_level')?.options).map(option => option.value);
      const efforts = [...new Set(offered.filter(validReasoningEffort))];
      if (efforts.length) model.supportedReasoningEfforts = efforts;
    }
    // agy may omit the event for equal-sized windows. Revisit missing
    // models after a different measured size in this temporary session.
    // Never assign one model's observation to another model.
    if (observed.size >= 2) {
      const alternatives = [...observed.values()].reverse().slice(0, 2);
      for (const model of models.values()) {
        for (const alternative of alternatives) {
          if (optionsSignal.aborted || model.contextWindow || model.acpContextWindow) break;
          if (selected !== alternative && !await select(models.get(alternative)!)) continue;
          await select(model);
        }
      }
    }
    if (initial && selected !== current) await select(initial);
    const catalogComplete = models.size > 0;
    const warnings: string[] = [];
    if (!models.size) {
      // "current" is a supported adapter selection, not an invented provider model ID.
      models.set('current', { id: 'current', label: 'Modello corrente della CLI Antigravity', capabilities: ['chat', 'tools'], capabilitySource: 'unknown' });
      warnings.push('La CLI è autenticata ma non espone un selettore modelli: viene mantenuto il modello corrente della CLI.');
    }
    if (!options.connection.isolatedProfilePath) warnings.push('Profilo Antigravity del servizio preesistente. I nuovi account usano profili dedicati.');
    return { models: [...models.values()], authenticated: true, quota: unknownQuota(), capabilities, warnings, catalogComplete };
  };
  try { return await bounded(run(), options.signal, timeoutMs * 2, 'Antigravity inspection', rpc.failure); }
  finally { rpc.dispose(); await rm(directory, { recursive: true, force: true }); }
}
