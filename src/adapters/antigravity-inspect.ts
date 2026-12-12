import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AdapterConnection, DiscoveryResult, DiscoveredModel } from './types.ts';
import { cleanLabel, unknownQuota } from './http-utils.ts';
import { NATIVE_CLIENT_INFO } from './client-info.ts';
import { advertisedWindow } from './model-windows.ts';
import { providerAccessFailure } from '../provider-access.ts';
import { validReasoningEffort } from '../model-reasoning.ts';
import { acpChoices, acpSelector } from './vendor/backends/acp-options.ts';
import { JsonRpcProcess, RpcMethodError, RpcRemoteError, bounded, record } from './vendor/backends/rpc.ts';

/** Metadata-only ACP handshake. No prompt, tool capability, permission grant or OAuth-token read. */
export async function inspectAntigravity(options: { connection: AdapterConnection; signal: AbortSignal; timeoutMs?: number }): Promise<DiscoveryResult & { authenticated: boolean; capabilities: Record<string, unknown> }> {
  const timeoutMs = options.timeoutMs ?? 10000;
  const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-acp-inspection-'));
  const rpc = new JsonRpcProcess({
    label: 'Antigravity inspection', command: options.connection.command || 'agy',
    args: options.connection.args ?? ['acp', '--sandbox'], cwd: directory, env: options.connection.env,
    requestTimeoutMs: timeoutMs,
    onNotification: () => {},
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
    for (const model of models.values()) {
      if (optionsSignal.aborted) break;
      let options = configs;
      if (model.id !== current) {
        if (!modelSelector?.id || !current) continue;
        // Change only this temporary ACP session. Each model can offer different levels.
        const signal = AbortSignal.any([optionsSignal, AbortSignal.timeout(1_500)]);
        const configured = await rpc.request('session/set_config_option', {
          sessionId: session.sessionId, configId: modelSelector.id, value: model.id
        }, { signal }).then(record, () => undefined);
        if (!Array.isArray(configured?.configOptions)) continue;
        options = configured.configOptions.map(record);
        if (acpSelector(options, 'model')?.currentValue !== model.id) continue;
      }
      const offered = acpChoices(acpSelector(options, 'thought_level')?.options).map(option => option.value);
      const efforts = [...new Set(offered.filter(validReasoningEffort))];
      if (efforts.length) model.supportedReasoningEfforts = efforts;
    }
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
