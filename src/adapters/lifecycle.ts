import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { AdapterError, pinnedFetch, readJSON, record } from './http-utils.ts';
import { engineModelStatus, type EngineModelStatus } from './engine-model-status.ts';
import { nodeSecret } from '../node-secret.ts';

// Only the node bridge can mark a recipe as local. A JSON field in a
// coordinator configuration or an API request cannot grant file access.
const localReadiness = Symbol('node-engine-readiness');

export interface EngineReadiness {
  /** Direct engine /v1/models URL, never a node-agent static catalog. */
  modelsUrl: string;
  expectedModel: string | string[];
  modelsSecret?: string;
  modelsSecretEnv?: string;
  modelsSecretFile?: string;
  [localReadiness]?: boolean;
  timeoutMs?: number;
  pollMs?: number;
}
export function nodeEngineSpec<T extends EngineReadiness>(spec: T): T {
  return { ...spec, [localReadiness]: true };
}
export interface HttpEngineSpec extends EngineReadiness {
  /** Operator-configured lifecycle endpoint, called at most once under an exclusive resource lease. */
  switchUrl?: string;
  body?: Record<string, unknown>;
  switchSecret?: string;
  switchSecretEnv?: string;
  lifecycleSecretEnv?: string;
  /** Negotiate the durable node protocol and attach fencing/idempotency headers. */
  nodeProtocol?: boolean;
  /** Stable ID from the coordinator journal, not a fresh retry ID. */
  operationId?: string;
  residency?: ResidencyFence;
}
export interface StopEngineSpec { url: string; healthUrl: string; secret?: string; secretEnv?: string; healthSecret?: string; healthSecretEnv?: string; nodeProtocol?: boolean; operationId?: string; }
interface LifecycleControl {
  shutdown?: AbortSignal;
  beforeDispatch?(): Promise<void>;
  onDispatch(generation?: number): void;
}

/** Before the POST the caller can still prevent the change. From dispatch on,
 * the coordinator owns the observation and the original deadline. Dropping
 * the request socket at this point would also cancel the node's executor. */
function lifecycleWindow(request: AbortSignal, milliseconds: number, control?: LifecycleControl) {
  const deadline = AbortSignal.timeout(milliseconds);
  const execution = control?.shutdown ? AbortSignal.any([deadline, control.shutdown]) : deadline;
  const preflight = AbortSignal.any([request, execution]);
  return {
    preflight,
    dispatch(generation?: number) {
      preflight.throwIfAborted();
      control?.onDispatch(generation);
      return control ? execution : preflight;
    }
  };
}

function url(value: string): URL {
  let parsed: URL; try { parsed = new URL(value); } catch { throw new AdapterError('Invalid engine endpoint.'); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.hash || parsed.search) throw new AdapterError('Engine endpoint must be HTTP(S) without embedded credentials or query parameters.');
  return parsed;
}
function expected(spec: EngineReadiness): string[] {
  const ids = typeof spec.expectedModel === 'string' ? [spec.expectedModel] : spec.expectedModel;
  if (!Array.isArray(ids) || !ids.length || ids.length > 32 || ids.some(id => typeof id !== 'string' || !id.trim() || id.length > 1000)) throw new AdapterError('Readiness requires explicit expected engine model identifiers.');
  return ids;
}
function timeout(spec: EngineReadiness): number {
  const n = spec.timeoutMs ?? 5 * 60_000;
  if (!Number.isSafeInteger(n) || n < 100 || n > 60 * 60_000) throw new AdapterError('Invalid engine readiness timeout.'); return n;
}
function auth(secret?: string): Record<string, string> { return secret ? { authorization: `Bearer ${secret}` } : {}; }
function configuredSecret(secret?: string, environment?: string): string | undefined {
  if (!environment) return secret;
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(environment) || !process.env[environment]) throw new AdapterError('Configured lifecycle credential is unavailable.');
  return process.env[environment];
}
/** Only use on the configured direct engine or its same-origin metrics endpoint. */
export function engineObservationHeaders(spec: EngineReadiness): Record<string, string> {
  if (spec.modelsSecretFile !== undefined) {
    const target = url(spec.modelsUrl);
    if (!spec[localReadiness] || target.protocol !== 'http:' || target.hostname !== '127.0.0.1' || !target.port ||
        spec.modelsSecret !== undefined || spec.modelsSecretEnv !== undefined)
      throw new AdapterError('Engine file credentials require a local node readiness endpoint.');
    return auth(nodeSecret(spec.modelsSecretFile));
  }
  return auth(configuredSecret(spec.modelsSecret, spec.modelsSecretEnv));
}
function switchCredential(spec: HttpEngineSpec): string | undefined {
  return spec.switchSecretEnv || spec.switchSecret ? configuredSecret(spec.switchSecret, spec.switchSecretEnv) : lifecycleSecret(spec.lifecycleSecretEnv);
}
export class LifecycleNotAdmitted extends AdapterError {
  readonly code: string;
  constructor(message: string, status: number, code: string) { super(message, status); this.code = code; }
}
/** A busy response by itself is ambiguous. Only a scoped, explicit refusal
 * from the durable bridge proves that no node job was started. */
async function checkRefusal(response: Response, signal: AbortSignal, operationId?: string): Promise<void> {
  if (!operationId || ![409,423,503].includes(response.status)) {
    await response.body?.cancel();
    return;
  }
  const result = record(await readJSON(response, signal, 65536));
  const error = record(result.error), code = String(error.code);
  if (result.admitted === false && result.operationId === operationId &&
      ['RESIDENCY_CHANGED','NODE_BUSY','NODE_COLD_RESERVE','NODE_FENCED','NODE_QUARANTINED'].includes(code))
    throw new LifecycleNotAdmitted(typeof error.message === 'string' ? error.message : 'Il nodo ha rifiutato la commutazione prima dell’avvio.',response.status,code);
}
export interface ResidencyFence { generation:number; revision:number; groups:string[]; }
export async function observeResidencyFence(spec: HttpEngineSpec, groups:string[], signal:AbortSignal):Promise<ResidencyFence> {
  if (!spec.switchUrl || !spec.nodeProtocol) throw new AdapterError('Durable node admission required.');
  const secret=switchCredential(spec);
  if (!secret) throw new AdapterError('Authenticated node control required.');
  const scoped=AbortSignal.any([signal,AbortSignal.timeout(3000)]);
  const response=await pinnedFetch(new URL('/health',url(spec.switchUrl)),{headers:auth(secret),signal:scoped});
  if (!response.ok) { await response.body?.cancel(); throw new AdapterError('Node admission observations unavailable.',response.status); }
  const state=record(await readJSON(response,scoped,65536)), resources=Array.isArray(state.resources)?state.resources.map(record):[];
  if (state.scope!=='registered-ingress' || state.protocol!=='yed1z-node/1' || state.durable!==true || !Number.isSafeInteger(state.generation) || Number(state.generation)<1 ||
      !Number.isSafeInteger(state.admissionRevision) || Number(state.admissionRevision)<0 || state.queuedRequests!==0 ||
      !groups.length || !groups.every(id=>resources.some(r=>r.id===id && r.capacity===1 && r.active===0 && r.quarantined===false))) throw new AdapterError('Physical domain unconfirmed, busy or quarantined.',409);
  return {generation:Number(state.generation),revision:Number(state.admissionRevision),groups:[...groups].sort()};
}
async function nodeHeaders(target: URL, secret: string | undefined, signal: AbortSignal, operationId: string = randomUUID()): Promise<Record<string, string>> {
  const response = await pinnedFetch(new URL('/health', target), { headers: auth(secret), signal });
  if (!response.ok) { await response.body?.cancel(); throw new AdapterError('The node control protocol could not be verified.', response.status); }
  const state = record(await readJSON(response, signal, 65536));
  if (state.protocol !== 'yed1z-node/1' || state.durable !== true || !Number.isSafeInteger(state.generation) || Number(state.generation) < 1) throw new AdapterError('The configured node does not confirm durable admission and fencing.');
  return { 'x-yed1z-node-generation': String(state.generation), 'x-yed1z-job-id': operationId };
}
/** A failed HTTP exchange cannot establish that an engine stopped. Read the
 * terminal record written by the guarded bridge after both ranks were checked.
 * The caller persists the negotiated generation before dispatching the POST. */
export async function confirmedStrixStop(spec: HttpEngineSpec, operationId: string, generation: number, signal: AbortSignal): Promise<boolean> {
  if (!spec.nodeProtocol || !spec.switchUrl || !/^life_[0-9a-f]{32}$/.test(operationId) ||
      !Number.isSafeInteger(generation) || generation < 1) return false;
  const endpoint = url(spec.switchUrl), secret = switchCredential(spec);
  if (!secret || endpoint.pathname !== '/node/v1/lifecycle/strix-nixlab1214') return false;
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(2500)]);
  const response = await pinnedFetch(new URL('/node/v1/jobs/' + operationId, endpoint), {
    headers: {...auth(secret), 'cache-control': 'no-store'}, signal: bounded
  });
  if (response.status !== 200) { await response.body?.cancel(); return false; }
  const data = record(await readJSON(response, bounded, 65536)), job = record(data.job);
  return data.generation === generation && job.generation === generation && job.id === operationId &&
    job.kind === 'lifecycle' && job.lifecycleAction === 'strix-nixlab1214' &&
    job.status === 'failed' && job.httpStatus === 503 && job.reason === 'NODE_START_FAILED_STOPPED' &&
    job.reconciliation === undefined && Array.isArray(job.resources) && job.resources.length === 2 &&
    job.resources[0] === 'strix01-memory' && job.resources[1] === 'strix02-memory';
}
/** Reconcile the matching node receipt first. The coordinator must retain its
 * quarantine when the node is unavailable, fenced, or still running. */
export async function reconcileNodeLifecycle(spec: HttpEngineSpec, operationId: string, input: { outcome: 'completed' | 'not_applied' | 'rolled_back'; actorId: string; note: string; executorStopped: boolean }, signal: AbortSignal): Promise<void> {
  if (!spec.switchUrl || !spec.nodeProtocol || !/^[A-Za-z0-9_-]{1,120}$/.test(operationId)) throw new AdapterError('A durable node control endpoint and operation ID are required.');
  const target=url(spec.switchUrl), secret=switchCredential(spec), headers=await nodeHeaders(target,secret,signal,operationId);
  const receiptUrl=new URL('/node/v1/jobs/'+operationId,target);
  const observed=await pinnedFetch(receiptUrl,{headers:auth(secret),signal});
  if(!observed.ok){await observed.body?.cancel();throw new AdapterError('The node operation receipt is not available; keep the resource quarantined.',observed.status);}
  let receipt=record(record(await readJSON(observed,signal,65536)).job);
  if(receipt.id!==operationId)throw new AdapterError('The node returned a different operation receipt.');
  if(receipt.status==='running')throw new AdapterError('The original node operation is still active. Stop its executor before reconciliation.');
  if(receipt.status==='uncertain'){
    if(input.executorStopped!==true)throw new AdapterError('Explicit confirmation that the old executor stopped is required.');
    const response=await pinnedFetch(new URL(receiptUrl.pathname+'/reconcile',target),{method:'POST',headers:{...auth(secret),...headers,'content-type':'application/json'},body:JSON.stringify({outcome:input.outcome==='completed'?'completed':'cancelled',actor:input.actorId,evidence:input.note,executorStopped:true}),signal});
    if(!response.ok){await response.body?.cancel();throw new AdapterError('The node did not confirm reconciliation; keep the resource quarantined.',response.status);}
    receipt=record(record(await readJSON(response,signal,65536)).job);
  }
  if(receipt.id!==operationId || !['completed','failed','cancelled'].includes(String(receipt.status)))throw new AdapterError('The node has not confirmed a terminal receipt.');
}

/** An advertised catalog is not enough: point this at the actual inference engine. */
async function readEngineStatus(spec: EngineReadiness, signal: AbortSignal): Promise<EngineModelStatus | 'unreachable'> {
  const target = url(spec.modelsUrl), ids = expected(spec);
  const attempt = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
  try {
    const response = await pinnedFetch(target, { headers: engineObservationHeaders(spec), signal: attempt });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 401 || response.status === 403) throw new AdapterError(`Engine readiness requires valid authorization (HTTP ${response.status}).`, response.status);
      return 'unreachable';
    }
    const payload = record(await readJSON(response, attempt, 1024 * 1024));
    if (!Array.isArray(payload.data)) return 'unknown';
    const models = payload.data.map(item => ({ id: record(item).id, state: engineModelStatus(item) }));
    const matching = models.filter(model => typeof model.id === 'string' && ids.includes(model.id));
    const ready = new Set(matching.filter(model => model.state === 'ready').map(model => model.id));
    if (matching.some(model => model.state !== 'ready' && ready.has(model.id))) return 'unknown';
    if (ready.size) return 'ready';
    if (models.some(model => model.state === 'unknown')) return 'unknown';
    return 'standby';
  } catch (error) {
    signal.throwIfAborted();
    if (attempt.aborted) return 'unreachable';
    const code = record(error).code;
    if (typeof code === 'string' && ['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'ETIMEDOUT'].includes(code)) return 'unreachable';
    // Misconfiguration, redirects, metadata targets and malformed responses are
    // not evidence that an engine is simply unloaded: do not activate on them.
    throw error;
  }
}
export async function observedEngineStatus(spec: EngineReadiness, signal: AbortSignal): Promise<EngineModelStatus> {
  const state = await readEngineStatus(spec, signal);
  return state === 'unreachable' ? 'unknown' : state;
}
export async function isEngineReady(spec: EngineReadiness, signal: AbortSignal): Promise<boolean> {
  const state = await readEngineStatus(spec, signal);
  if (state === 'unknown') throw new AdapterError('Engine catalog reports an indeterminate model status. Activation was not authorized.');
  return state === 'ready';
}
export async function waitEngineReady(spec: EngineReadiness, signal: AbortSignal, onStatus: (status: string) => void = () => {}): Promise<void> {
  url(spec.modelsUrl); expected(spec);
  const scoped = AbortSignal.any([signal, AbortSignal.timeout(timeout(spec))]);
  const pollMs = spec.pollMs ?? 1000; if (!Number.isSafeInteger(pollMs) || pollMs < 20 || pollMs > 30_000) throw new AdapterError('Invalid readiness polling interval.');
  try {
    onStatus('loading');
    while (!await isEngineReady(spec, scoped)) await delay(pollMs, undefined, { signal: scoped });
    onStatus('ready');
  } catch (error) { signal.throwIfAborted(); if (scoped.aborted) throw new AdapterError('The expected engine model did not become ready before the deadline.'); throw error; }
}

/** The caller must hold all required resource groups until inference completes. */
export async function ensureHttpEngine(spec: HttpEngineSpec, signal: AbortSignal, onStatus: (status: string) => void = () => {}, control?: LifecycleControl): Promise<void> {
  url(spec.modelsUrl); expected(spec);
  const switchUrl = spec.switchUrl ? url(spec.switchUrl) : undefined;
  const serialized = JSON.stringify(spec.body ?? {}); if (Buffer.byteLength(serialized) > 32 * 1024) throw new AdapterError('Engine activation payload exceeds the limit.');
  const window = lifecycleWindow(signal, timeout(spec), control);
  let scoped = window.preflight;
  try {
    onStatus('checking'); if (await isEngineReady(spec, scoped)) { onStatus('ready'); return; }
    if (switchUrl) {
      onStatus('switching');
      const secret = switchCredential(spec);
      const headers:Record<string,string> = spec.residency ? {
        'x-yed1z-node-generation':String(spec.residency.generation), 'x-yed1z-job-id':spec.operationId ?? randomUUID(),
        'x-yed1z-residency-revision':String(spec.residency.revision), 'x-yed1z-residency-groups':spec.residency.groups.join(',')
      } : spec.nodeProtocol ? await nodeHeaders(switchUrl, secret, scoped, spec.operationId) : {};
      if (control?.beforeDispatch) await control.beforeDispatch();
      scoped = window.dispatch(spec.nodeProtocol ? Number(headers['x-yed1z-node-generation']) : undefined);
      const response = await pinnedFetch(switchUrl, { method: 'POST', body: serialized, headers: { ...auth(secret), ...headers, 'content-type': 'application/json' }, signal: scoped });
      if (!response.ok) {
        await checkRefusal(response, scoped, headers['x-yed1z-job-id']);
        throw new AdapterError(`Engine activation returned HTTP ${response.status}.`, response.status);
      }
      if (response.status !== 204) {
        const result = record(await readJSON(response, scoped, 1024 * 1024));
        if (result.ok === false || result.error) throw new AdapterError('The node agent rejected engine activation.');
        if (spec.nodeProtocol) {
          const receipt=record(result.job);
          if(result.terminationConfirmed!==true || receipt.status!=='completed' || receipt.id!==headers['x-yed1z-job-id'])throw new AdapterError('The node did not confirm the expected activation receipt.');
        }
      } else if (spec.nodeProtocol) throw new AdapterError('The node returned no durable activation receipt.');
    }
    await waitEngineReady(spec, scoped, onStatus);
  } catch (error) {
    if (scoped === window.preflight) signal.throwIfAborted();
    control?.shutdown?.throwIfAborted();
    if (scoped.aborted) throw new AdapterError('Engine activation exceeded its deadline.');
    throw error;
  }
}

/** The Strata node agent acknowledges the stop, then independently reports idle via health. */
export function lifecycleSecret(name?:string): string|undefined {
  if (!name) return;
  const value=process.env[name]; if(!value || value.length<24) throw new AdapterError('Credenziale lifecycle configurata assente o troppo corta.');
  return value;
}
export async function stopStrataEngine(spec: StopEngineSpec,signal:AbortSignal,legacySecret?:string,control?:LifecycleControl):Promise<void> {
  const stop=url(spec.url), health=url(spec.healthUrl);
  const window=lifecycleWindow(signal,30000,control);
  const secret = configuredSecret(spec.secret ?? legacySecret, spec.secretEnv), healthSecret = configuredSecret(spec.healthSecret, spec.healthSecretEnv);
  const headers: Record<string,string> = spec.nodeProtocol ? await nodeHeaders(stop, secret, window.preflight, spec.operationId) : {};
  const scope = window.dispatch();
  const response=await pinnedFetch(stop,{method:'POST',headers:{'content-type':'application/json',...auth(secret),...headers},body:'{}',signal:scope});
  if (!response.ok) {
    await checkRefusal(response, scope, headers['x-yed1z-job-id']);
    throw new AdapterError('Il nodo non ha accettato l’arresto del motore.',response.status);
  }
  const acknowledged = record(await readJSON(response,scope,65536));
  if(acknowledged.ok!==true) throw new AdapterError('Arresto non confermato.');
  if(spec.nodeProtocol){
    const receipt=record(acknowledged.job);
    if(acknowledged.terminationConfirmed!==true || receipt.status!=='completed' || receipt.id!==headers['x-yed1z-job-id'])throw new AdapterError('Il nodo non ha confermato la ricevuta di arresto prevista.');
    return;
  }
  while(true) {
    const checked=await pinnedFetch(health,{signal:scope,headers:auth(healthSecret)});
    if(checked.ok) {
      const data=record(await readJSON(checked,scope,65536));
      if(data.strata_state==='idle' && (data.active_model===null || data.active_model==='none')) return;
    } else await checked.body?.cancel();
    await delay(350,undefined,{signal:scope});
  }
}
