import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { timingSafeEqual, createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { Readable, Transform, Writable } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import { pinnedFetch, readBoundedText } from './adapters/http-utils.ts';
import { speculativeCounts } from './adapters/speculative-counts.ts';
import { collectLocalTelemetry } from './adapters/local-telemetry.ts';
import { runProcess } from './execution/process.ts';
import { CudaPressureGuard, type CudaConfig } from './cuda-pressure.ts';
import type { readCudaHardware } from './cuda-hardware.ts';
import { CudaSupervisor } from './cuda-supervisor.ts';
import { nodeSecret } from './node-secret.ts';
import { nodeEngineSpec, ensureHttpEngine, isEngineReady, waitEngineReady, stopStrataEngine, type EngineReadiness, type HttpEngineSpec, type StopEngineSpec } from './adapters/lifecycle.ts';
import { nativeAdmissionServer, type NativeAdmissionConfig } from './native-admission.ts';
import { NodeSupervisor, reservedCommand, validateDomain, type PressureConfig, type StrixGuard } from './node-supervisor.ts';
import { NodeAdmission, NodeAdmissionError, type NodeJob, type NodeResource } from './node-admission.ts';

const openAI = new Map([['/v1/models','GET'],['/v1/chat/completions','POST'],['/v1/embeddings','POST'],['/v1/responses','POST']]);
const ollama = new Map([['/api/tags','GET'],['/api/show','POST'],['/api/chat','POST'],['/api/embed','POST']]);
const digest = (input: string) => createHash('sha256').update(input).digest();
const hash = (input: string | Buffer) => createHash('sha256').update(input).digest('hex');
export type NodeLifecycleAction = ({ kind: 'switch'; spec: HttpEngineSpec } | { kind: 'stop'; spec: StopEngineSpec } | {kind:'recipe'; argv:string[]; cwd:string; readiness:EngineReadiness}) & { resources?: string[] };
interface EngineUpstream { upstream:string; secretFile?:string; secretEnv?:string; resources?:string[] }
export interface NodeBridgeOptions {
    upstream: string;
    token: string;
    upstreamToken?: string;
    kind: 'openai' | 'ollama';
    /** A separate, operator-only credential for lifecycle and reconciliation. */
    adminToken?: string;
    admission?: { statePath?: string; resources?: NodeResource[]; requireGeneration?: boolean };
    inferenceResources?: string[];
    /** Several endpoints on the same physical hardware share ONE admission domain. */
    modelUpstreams?: Record<string, EngineUpstream>;
    /** Each mount keeps its own catalog while sharing a single durable admission journal. */
    engineMounts?: Record<string, EngineUpstream>;
    nativeAdmission?: NativeAdmissionConfig;
    pressureGuard?: PressureConfig | CudaConfig;
    lifecycleActions?: Record<string, NodeLifecycleAction>;
    timeoutMs?: number;
}
function endpoint(value: string): URL {
    const result = new URL(value);
    if (!['http:', 'https:'].includes(result.protocol) || result.username || result.password || result.search || result.hash) throw new Error('Usa la base HTTP del motore, senza credenziali o query.');
    return result;
}
function generation(req: IncomingMessage, required: boolean): number | undefined {
    const value = req.headers['x-yed1z-node-generation'];
    if (value === undefined && !required) return;
    if (typeof value !== 'string' || !/^\d{1,15}$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) throw new NodeAdmissionError(409, 'NODE_GENERATION_REQUIRED', 'Leggi /health e invia X-Yed1z-Node-Generation prima di controllare il nodo.');
    return Number(value);
}
async function body(req: IncomingMessage, maximum = 7 * 1024 * 1024): Promise<Buffer> {
    const chunks: Buffer[] = []; let bytes = 0;
    for await (const part of req) {
        bytes += part.length;
        if (bytes > maximum) throw new NodeAdmissionError(413, 'NODE_BODY', 'Richiesta troppo grande.');
        chunks.push(Buffer.from(part));
    }
    return Buffer.concat(chunks);
}
/** Observe protocol terminal markers without retaining prompts or full streams. */
function completionObserver(route: string, contentType: string, httpStatus: number, completed: (terminal: boolean, resultDigest: string) => void): Transform {
    const checksum = createHash('sha256');
    const lines = /event-stream|ndjson/.test(contentType);
    let pending = '', json = '', tooLarge = false, terminal = false, streamEnded = false, recorded = false;
    const record = (confirmed: boolean) => {
        if (recorded) return;
        completed(confirmed, checksum.copy().digest('hex'));
        recorded = true;
    };
    const inspect = (value: unknown) => {
        if (!value || typeof value !== 'object') return;
        const v = value as Record<string, any>;
        if (v.done === true || ['completed', 'incomplete', 'failed', 'cancelled'].includes(v.status) || ['response.completed','response.failed','response.incomplete'].includes(v.type)) terminal = true;
        if (Array.isArray(v.choices) && v.choices.length && v.choices.every((choice: any) => typeof choice.finish_reason === 'string' && choice.finish_reason)) terminal = true;
        if ((route.endsWith('/embeddings') && Array.isArray(v.data)) || (route.endsWith('/embed') && Array.isArray(v.embeddings))) terminal = true;
    };
    const line = (text: string) => {
        let value = text.trim();
        if (value.startsWith('data:')) value = value.slice(5).trim();
        if (value === '[DONE]') { terminal = true; streamEnded = true; return; }
        try { inspect(JSON.parse(value)); } catch { /* partial or non-data event */ }
    };
    return new Transform({
        transform(chunk: Buffer, _encoding, callback) {
            checksum.update(chunk);
            const text = chunk.toString('utf8');
            if (lines) {
                pending += text;
                let index: number;
                while ((index = pending.indexOf('\n')) >= 0) { line(pending.slice(0, index)); pending = pending.slice(index + 1); }
                if (Buffer.byteLength(pending) > 1024 * 1024) { tooLarge = true; pending = ''; }
            } else if (!tooLarge) {
                json += text;
                if (Buffer.byteLength(json) > 16 * 1024 * 1024) { tooLarge = true; json = ''; }
            }
            // OpenAI clients may stop reading at [DONE], before transport EOF.
            // Persist the protocol-wide terminal boundary before forwarding it,
            // so their normal cancellation cannot quarantine completed compute.
            // A single choice's finish_reason is not a stream-wide boundary.
            if (streamEnded && !tooLarge && httpStatus >= 200 && httpStatus < 300) {
                try { record(true); } catch (error) { callback(error instanceof Error ? error : new Error('Node receipt failed.')); return; }
            }
            callback(null, chunk);
        },
        flush(callback) {
            try {
                if (lines && pending) line(pending);
                if (!lines && !tooLarge) { try { inspect(JSON.parse(json)); } catch {} }
                // A complete 4xx response is a rejected admission. A 5xx may have
                // lost the upstream result; keep that resource quarantined.
                record(httpStatus >= 400 && httpStatus < 500 || httpStatus >= 200 && httpStatus < 300 && terminal && !tooLarge);
                callback();
            } catch (error) { callback(error instanceof Error ? error : new Error('Node receipt failed.')); }
        }
    });
}

/** Keep observing the engine if the downstream caller disappears. Only the
 * receipt is retained. A connected client still applies HTTP backpressure. */
function inferenceOutput(response: ServerResponse): Writable {
    return new Writable({
        write(chunk: Buffer, _encoding, callback) {
            if (response.destroyed || response.writableEnded) { callback(); return; }
            let settled = false;
            const next = () => {
                if (settled) return;
                settled = true;
                response.removeListener('close', next);
                callback();
            };
            response.once('close', next);
            response.write(chunk, error => {
                if (error && !response.destroyed) response.destroy();
                next();
            });
        },
        final(callback) {
            if (!response.destroyed && !response.writableEnded) response.end();
            callback();
        }
    });
}

// The upstream counters are aggregate. Attribute them only on an exclusive
// mount with a single live request. Never forward upstream labels or text.
async function generatedTokens(selected:URL,secret:string|undefined,parent:AbortSignal) {
    const signal=AbortSignal.any([parent,AbortSignal.timeout(900)]);
    try {
        const url=new URL(selected);
        url.pathname=url.pathname.replace(/\/(?:v1|api)\/?$/, '').replace(/\/$/, '')+'/metrics';
        const response=await pinnedFetch(url,{signal,headers:secret?{authorization:'Bearer '+secret}:{}});
        if (!response.ok) { await response.body?.cancel(); return; }
        const text=await readBoundedText(response,signal,128*1024);
        const running=/^tensorfold:requests_running[ \t]+1(?:\.0+)?\r?$/m;
        const generated=/^tensorfold:generation_tokens_running[ \t]+(\d{1,9})\r?$/m.exec(text);
        if (running.test(text) && generated) return Number(generated[1]);
    } catch { /* Metrics are optional. Admission and cancellation take priority. */ }
}

// The engine can still see work outside our journal. Reject a busy or
// unobservable native queue even if the gateway has an exclusive lease.
async function assertIdleEngine(mount:string, selected:URL, secret:string|undefined, parent:AbortSignal) {
    const names = mount === 'strix-qwen' ? ['llamacpp:requests_processing','llamacpp:requests_deferred'] :
        ['tensorfold:requests_running','tensorfold:requests_waiting'];
    const signal = AbortSignal.any([parent,AbortSignal.timeout(1200)]);
    try {
        const response = await pinnedFetch(new URL('/metrics',selected),{signal,headers:secret ? {authorization:'Bearer '+secret} : {}});
        if (!response.ok) { await response.body?.cancel(); throw new Error(); }
        const text = await readBoundedText(response,signal,128*1024);
        const seen = new Set<string>();
        for (const line of text.split(/\r?\n/)) {
            const [key,value,...extra] = line.trim().split(/\s+/);
            if (!names.includes(key)) continue;
            if (extra.length || seen.has(key) || !/^0(?:\.0+)?$/.test(value)) throw new Error();
            seen.add(key);
        }
        if (seen.size !== names.length) throw new Error();
    } catch {
        throw new NodeAdmissionError(503,'NODE_BUSY','Coda del motore occupata o non verificabile. Nessuna richiesta inoltrata.');
    }
}

function upstreamKey(item:EngineUpstream) {
    if (item.secretFile!==undefined) {
        const url=endpoint(item.upstream);
        if (url.protocol!=='http:' || url.hostname!=='127.0.0.1' || !url.port || item.secretEnv!==undefined)
            throw new Error('La credenziale privata del nodo richiede un motore locale.');
        return nodeSecret(item.secretFile);
    }
    return item.secretEnv?process.env[item.secretEnv]:undefined;
}
export function createNodeBridge(options: NodeBridgeOptions, guard?: StrixGuard, hardware?:typeof readCudaHardware) {
    validateDomain(options);
    if (!['openai', 'ollama'].includes(options.kind)) throw new Error('Protocollo nodo non valido.');
    const upstream = endpoint(options.upstream);
    if (options.token.length < 24) throw new Error('La chiave del nodo deve avere almeno 24 caratteri.');
    if (options.adminToken !== undefined && (options.adminToken.length < 24 || options.adminToken === options.token)) throw new Error('La chiave di controllo deve essere distinta e avere almeno 24 caratteri.');
    if (Object.keys(options.lifecycleActions ?? {}).some(id => !/^[A-Za-z0-9_-]{1,80}$/.test(id))) throw new Error('ID ricetta nodo non valido.');
    if (Object.keys(options.engineMounts ?? {}).some(id=>!/^[-a-zA-Z0-9_]{1,80}$/.test(id))) throw new Error('ID mount del nodo non valido.');
    for (const item of [...Object.values(options.modelUpstreams ?? {}),...Object.values(options.engineMounts ?? {})]) { endpoint(item.upstream); if (item.secretFile!==undefined) upstreamKey(item); if (item.secretEnv && !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(item.secretEnv)) throw new Error('Variabile credenziale non valida.'); }
    for (const action of Object.values(options.lifecycleActions ?? {})) if (action.kind==='recipe' && (!Array.isArray(action.argv) || !action.argv.length || !path.isAbsolute(action.argv[0]) || !path.isAbsolute(action.cwd) || !action.readiness?.expectedModel)) throw new Error('Ricetta locale e readiness del nodo non valide.');
    const timeoutMs = options.timeoutMs ?? 600000;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 3600000) throw new Error('Timeout nodo non valido.');
    const expected = digest('Bearer ' + options.token), admin = options.adminToken ? digest('Bearer ' + options.adminToken) : undefined;
    const routes = options.kind === 'openai' ? openAI : ollama;
    const cudaGuard=options.pressureGuard?.profile==='rtx-3090-v1' ? new CudaPressureGuard(options,hardware) : undefined;
    const admission = new NodeAdmission(options.admission?.statePath, options.admission?.resources);
    const supervisor = options.pressureGuard?.profile==='dual-strix-v1' ? new NodeSupervisor(admission, options.pressureGuard, guard) : undefined;
    const cuda=cudaGuard && new CudaSupervisor(admission,cudaGuard);
    const protectedNode=cuda ?? supervisor;
    let incoming = 0;
    const native=options.nativeAdmission && nativeAdmissionServer(admission,options.nativeAdmission,cuda && ((j,a,s)=>cuda.authorize(j,a,s)));
    const active = new Map<string, AbortController>();
    const monitors = new Map<string, {job:NodeJob; sample:()=>Promise<number|undefined>}>();
    const server = createServer(async (req, res) => {
        const fail = (status: number, code: string, message: string, extra?: Record<string, unknown>) => { if (!res.headersSent) res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(code === 'NODE_BUSY' ? { 'Retry-After': '1' } : {}) }); res.end(JSON.stringify({ error: { code, message }, ...extra })); };
        const supplied = digest(req.headers.authorization ?? '');
        const isAdmin = !!admin && timingSafeEqual(admin, supplied);
        if (!timingSafeEqual(expected, supplied) && !isAdmin) { fail(401, 'NODE_AUTH', 'Chiave del nodo richiesta.'); return; }
        const json = (value: unknown, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); };
        const controller = new AbortController();
        let drainInference = false, inferenceConfirmed = false;
        res.on('close', () => {
            if (!res.writableFinished && (!drainInference || inferenceConfirmed)) controller.abort();
        });
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutMs)]);
        let job: NodeJob | undefined;
        let attempt: string | undefined;
        let slot = false, beforeDispatch = true;
        try {
            if (req.method === 'GET' && (req.url === '/health' || req.url === '/load')) {
                const id = req.headers['x-yed1z-observe-job'];
                const monitor = req.url==='/load' && typeof id==='string' && monitors.get(id);
                const [generated,pressure] = await Promise.all([monitor ? monitor.sample() : undefined, protectedNode?.observe()]);
                const current = admission.snapshot();
                const inference = monitor && monitors.get(monitor.job.id)===monitor && admission.get(monitor.job.id)?.status==='running'
                    ? {id:monitor.job.id,generation:monitor.job.generation,running:true,generated} : undefined;
                json({ ok:true,kind:options.kind,scope:'registered-ingress',...current,inference,pressure,
                    ...(pressure && !pressure.ok ? {capacity:0} : {}),
                    ...(pressure?.profile==='rtx-3090-v1' && pressure.ok && pressure.nodes[0]?.resident && !current.uncertainRequests
                        ? {residentModel:pressure.nodes[0].resident} : {}) });
                return;
            }
            if (req.method === 'GET' && req.url === '/telemetry') { json(await collectLocalTelemetry(signal)); return; }
            if (req.method === 'GET' && req.url === '/node/v1/jobs') { json({ jobs: admission.jobs().slice(0, 200), generation: admission.generation, truncated: admission.jobs().length > 200 }); return; }
            const jobRoute = /^\/node\/v1\/jobs\/([A-Za-z0-9._:-]{1,128})(?:\/(cancel|reconcile))?$/.exec(req.url ?? '');
            if (jobRoute) {
                const found = admission.get(jobRoute[1]);
                if (!found) throw new NodeAdmissionError(404, 'NODE_JOB', 'Lavoro non trovato.');
                // A superseded bridge cannot attest to a receipt in its old generation.
                if (req.method === 'GET' && !jobRoute[2]) { json({ job: found, generation: admission.snapshot().generation }); return; }
                if (req.method !== 'POST' || !jobRoute[2]) throw new NodeAdmissionError(405, 'NODE_METHOD', 'Metodo non ammesso.');
                if (!isAdmin) throw new NodeAdmissionError(403, 'NODE_CONTROL_AUTH', 'Chiave di controllo operatore richiesta.');
                const expectedGeneration = generation(req, true)!;
                if (expectedGeneration !== admission.generation) throw new NodeAdmissionError(409, 'NODE_FENCED', 'La generazione del nodo è cambiata.');
                if (jobRoute[2] === 'cancel') {
                    await body(req, 8192);
                    active.get(found.id)?.abort(new Error('Node cancellation requested.'));
                    admission.settle(found.id, 'uncertain', { reason: 'Annullamento richiesto; la chiusura del trasporto non conferma la fine del calcolo.' });
                    const current = admission.get(found.id)!;
                    json({ job: current, terminationConfirmed: ['completed','failed','cancelled'].includes(current.status) }, 202); return;
                }
                const input = JSON.parse((await body(req, 8192)).toString('utf8'));
                json({ job: admission.reconcile(found.id, { ...input, expectedGeneration }) }); return;
            }
            const actionRoute = /^\/node\/v1\/lifecycle\/([A-Za-z0-9_-]{1,80})$/.exec(req.url ?? '');
            if (actionRoute && req.method === 'POST') {
                if (!isAdmin) throw new NodeAdmissionError(403, 'NODE_CONTROL_AUTH', 'Chiave di controllo operatore richiesta.');
                const action = options.lifecycleActions && Object.hasOwn(options.lifecycleActions, actionRoute[1]) ? options.lifecycleActions[actionRoute[1]] : undefined;
                if (!action) throw new NodeAdmissionError(404, 'NODE_ACTION', 'Ricetta del nodo non registrata.');
                const payload = (await body(req, 8192)).toString('utf8');
                if (payload.trim() && JSON.stringify(JSON.parse(payload)) !== '{}') throw new NodeAdmissionError(400, 'NODE_ACTION', 'Il client può selezionare soltanto una ricetta registrata, senza modificarla.');
                const revision=req.headers['x-yed1z-residency-revision'], scope=req.headers['x-yed1z-residency-groups'];
                let residency: {revision:number;groups:string[]}|undefined;
                if (revision!==undefined || scope!==undefined) {
                    if (typeof revision!=='string' || !/^\d+$/.test(revision) || !Number.isSafeInteger(Number(revision)) || typeof scope!=='string') throw new NodeAdmissionError(400,'RESIDENCY_FENCE','Precondizioni residenza non valide.');
                    residency={revision:Number(revision),groups:scope.split(',').sort()};
                }
                attempt = typeof req.headers['x-yed1z-job-id'] === 'string' ? req.headers['x-yed1z-job-id'] : undefined;
                const result = admission.begin({ residency, id: attempt, lifecycleAction: actionRoute[1], requestDigest: hash(JSON.stringify({ action: actionRoute[1], definition: action })), kind: 'lifecycle', resources: action.resources, expectedGeneration: generation(req, true) });
                if (result.duplicate) { fail(409, 'NODE_JOB_EXISTS', 'Operazione già registrata: consulta la ricevuta; nessun reinvio.', { job: result.job }); return; }
                job = result.job; active.set(job.id, controller);
                res.setHeader('X-Yed1z-Job-Id', job.id); res.setHeader('X-Yed1z-Node-Generation', admission.generation);
                if (supervisor) await supervisor.authorize(job,actionRoute[1],signal);
                if (cuda && action.kind!=='recipe') await cuda.authorize(job,action.kind,signal,
                    action.kind==='switch' ? String(action.spec.expectedModel):undefined);
                let nativeDispatched = false;
                if (action.kind === 'switch') {
                    const lease=job;
                    const token=native?.delegate(lease,'switch',action.spec.switchUrl);
                    const spec=nodeEngineSpec(token?{...action.spec,switchSecret:token,switchSecretEnv:undefined,lifecycleSecretEnv:undefined}:action.spec);
                    if (cuda) {
                        // Readiness can block for seconds. Sample again at the actual
                        // handoff and only then cross the ambiguous-dispatch boundary.
                        await ensureHttpEngine(spec,signal,undefined,{
                            shutdown:signal,
                            beforeDispatch:()=>cuda.authorize(lease,'switch',signal,String(spec.expectedModel)),
                            onDispatch() { beforeDispatch=false; nativeDispatched=true; }
                        });
                    } else {
                        beforeDispatch=false;
                        await ensureHttpEngine(spec,signal,phase=>{ if (token && phase==='switching') nativeDispatched=true; });
                    }
                } else if (action.kind==='stop') {
                    beforeDispatch = false;
                    const token=native?.delegate(job,'stop',action.spec.url);
                    nativeDispatched = Boolean(token);
                    await stopStrataEngine(token?{...action.spec,secret:token,secretEnv:undefined}:action.spec,signal);
                }
                else if (!await isEngineReady(action.readiness,signal)) {
                    if (supervisor) await supervisor.authorize(job,actionRoute[1],signal);
                    const revision = supervisor && admission.snapshot().admissionRevision;
                    beforeDispatch = false;
                    const result=await runProcess(supervisor ? reservedCommand(job,action.argv) : action.argv,{cwd:action.cwd,signal,timeoutMs:action.readiness.timeoutMs ?? 300000});
                    // The guarded controller reserves exit 75 for a veto before
                    // any model start/stop. A timeout is never a refusal receipt.
                    if (supervisor && result.exitCode === 75 && !result.timedOut && !result.cancelled) {
                        beforeDispatch = true;
                        throw new NodeAdmissionError(503,'NODE_BUSY','Il controller ha rifiutato il cambio prima di avviare o fermare un modello.');
                    }
                    // 77 is reserved for a refused cold-memory check before any
                    // engine change. Do not retry this as a short queue conflict.
                    if (supervisor && revision !== undefined && job.lifecycleAction === 'strix-nixlab1214' &&
                        result.exitCode === 77 && !result.timedOut && !result.cancelled && !result.signal && !signal.aborted) {
                        const receipt = admission.deferColdStart(job,revision);
                        res.setHeader('Retry-After','120');
                        fail(503,'NODE_COLD_RESERVE','Avvio DeepSeek rinviato. Il controllo della memoria non ha confermato il margine necessario. Riprova tra due minuti.',
                            { operationId:receipt.id, admitted:false });
                        return;
                    }
                    if (!result.ok) {
                        const stopped = supervisor && revision !== undefined && await supervisor.confirmFailedStartup(job, revision, result, signal);
                        if (!stopped) throw new Error('La ricetta registrata del motore non si è conclusa.');
                        fail(503, 'NODE_START_FAILED_STOPPED', 'Avvio di DeepSeek fallito. I motori sono fermi su entrambi i nodi. Pausa di sicurezza di 10 minuti.',
                            { operationId: stopped.id, terminationConfirmed: true, job: stopped });
                        return;
                    }
                    await waitEngineReady(action.readiness,signal);
                }
                if(native)await native.confirmDelegate(job,signal,nativeDispatched);
                admission.settle(job.id, 'completed');
                json({ ok: true, job: admission.get(job.id), terminationConfirmed: true }); return;
            }
            const mounted=/^\/engines\/([a-zA-Z0-9_-]{1,80})(\/metrics|\/(?:v1|api)\/[^/?]+(?:\/[^/?]+)?)$/.exec(req.url ?? '');
            const mount=mounted && options.engineMounts && Object.hasOwn(options.engineMounts,mounted[1]) ? options.engineMounts[mounted[1]] : undefined;
            const route = mount && mounted ? mounted[2] : req.url ?? '';
            const readCounters = !!mount && options.kind === 'openai' && route === '/metrics' && req.method === 'GET';
            if (!readCounters && routes.get(route) !== req.method) { fail(404, 'NODE_ENDPOINT', 'Endpoint non disponibile.'); return; }
            const mutating = req.method === 'POST' && route !== '/api/show';
            if (mutating) {
                attempt = typeof req.headers['x-yed1z-job-id'] === 'string' ? req.headers['x-yed1z-job-id'] : undefined;
                if (protectedNode) {
                    if (supervisor && !mount) throw new NodeAdmissionError(400,'NODE_TARGET','Seleziona un motore registrato.');
                    if (incoming >= 4) {
                        res.setHeader('Connection','close');
                        throw new NodeAdmissionError(503,'NODE_BUSY','Troppe richieste contemporanee al nodo.');
                    }
                    incoming++;
                    slot = true;
                }
            }
            const payload = await body(req, req.method === 'GET' ? 0 : undefined);
            let selected=mount?endpoint(mount.upstream):upstream;
            let secret=mount?upstreamKey(mount):options.upstreamToken;
            let resources=mount?.resources ?? options.inferenceResources;
            if (mount?.secretEnv && !secret) throw new NodeAdmissionError(503,'NODE_CONFIG','Credenziale del motore configurato non disponibile.');
            if (mutating) {
                const parsed = JSON.parse(payload.toString('utf8'));
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new NodeAdmissionError(400, 'NODE_BODY', 'Richiesta modello non valida.');
                if (protectedNode) {
                    if ((parsed.n !== undefined && parsed.n !== 1) || (parsed.best_of !== undefined && parsed.best_of !== 1))
                        throw new NodeAdmissionError(400,'NODE_BATCH','Il nodo consente una generazione per prenotazione.');
                }
                if (supervisor && mounted) {
                    const recipe = options.lifecycleActions?.[mounted[1]];
                    if (recipe?.kind !== 'recipe' || parsed.model !== recipe.readiness.expectedModel)
                        throw new NodeAdmissionError(400,'NODE_TARGET','Il modello richiesto non corrisponde al motore selezionato.');
                }
                const configured = !mount && typeof parsed.model === 'string' && options.modelUpstreams && Object.hasOwn(options.modelUpstreams, parsed.model) ? options.modelUpstreams[parsed.model] : undefined;
                if (configured) { selected = endpoint(configured.upstream); resources = configured.resources ?? resources; secret = upstreamKey(configured); if (configured.secretEnv && !secret) throw new NodeAdmissionError(503, 'NODE_CONFIG', 'Credenziale del motore configurato non disponibile.'); }
                const cudaTarget=cudaGuard?.model(selected,parsed.model);
                if (cuda && !cudaTarget) throw new NodeAdmissionError(400,'NODE_TARGET','Il modello richiesto non corrisponde al motore CUDA selezionato.');
                const result = admission.begin({ id: attempt,
                    requestDigest: hash(selected.href + '\n' + route + '\n' + payload.toString('utf8')), kind: /\/embed(?:dings)?$/.test(route) ? 'embedding' : 'inference', resources, expectedGeneration: generation(req, options.admission?.requireGeneration === true) });
                if (result.duplicate) { fail(409, 'NODE_JOB_EXISTS', 'Operazione già registrata: consulta la ricevuta; nessun reinvio.', { job: result.job }); return; }
                job = result.job; active.set(job.id, controller);
                if (cuda) await cuda.authorize(job,'inference',signal,cudaTarget?.expected);
                if (supervisor && mounted) {
                    await supervisor.authorize(job,mounted[1],signal);
                    await assertIdleEngine(mounted[1],selected,secret,signal);
                    signal.throwIfAborted();
                    admission.assertRunning(job);
                }
                if (job.kind==='inference' && mount && typeof req.headers['x-yed1z-job-id']==='string') {
                    const engine=selected, credential=secret;
                    const exclusive=admission.snapshot().resources.some(r=>job!.resources.includes(r.id) && r.capacity===1);
                    let reading:Promise<number|undefined>|undefined, sampledAt=0;
                    monitors.set(job.id,{job,sample:()=>{
                        if (exclusive && (!reading || Date.now()-sampledAt>=1000)) {
                            sampledAt=Date.now();
                            reading=generatedTokens(engine,credential,signal);
                        }
                        return reading ?? Promise.resolve(undefined);
                    }});
                }
                res.setHeader('X-Yed1z-Job-Id', job.id); res.setHeader('X-Yed1z-Node-Generation', admission.generation);
            }
            beforeDispatch = false;
            drainInference = !!job;
            const url = new URL(selected);
            url.pathname = selected.pathname.replace(/\/(?:v1|api)\/?$/, '').replace(/\/$/, '') + route;
            const response = await pinnedFetch(url, { method: req.method, signal,
                headers: { 'content-type': 'application/json', ...(secret ? { authorization: 'Bearer ' + secret } : {}) },
                ...(req.method === 'POST' ? { body: payload.toString('utf8') } : {}) });
            if (readCounters) {
                // A shared bridge exposes only the two unlabelled counters consumed
                // by the HUD. Upstream labels, errors and arbitrary series stay private.
                if (!response.ok) { await response.body?.cancel(); fail(response.status, 'NODE_METRICS', 'Metriche motore non disponibili.'); return; }
                const counts = speculativeCounts(await readBoundedText(response, signal, 128 * 1024));
                if (!counts) { res.writeHead(204, { 'Cache-Control': 'no-store' }); res.end(); return; }
                res.writeHead(200, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('llamacpp:spec_decode_num_accepted_tokens_total ' + counts.accepted + '\n' +
                    'llamacpp:spec_decode_num_draft_tokens_total ' + counts.drafted + '\n');
                return;
            }
            const headers: Record<string,string> = { 'Cache-Control': 'no-store' };
            for (const name of ['content-type', 'retry-after', 'x-ratelimit-remaining-requests', 'ratelimit-remaining',
                'x-ratelimit-remaining-tokens', 'x-ratelimit-remaining-project-tokens',
                'x-ratelimit-reset-requests', 'x-ratelimit-reset-tokens', 'x-ratelimit-reset-project-tokens']) {
                const value = response.headers.get(name); if (value !== null) headers[name] = value;
            }
            if (!res.destroyed) res.writeHead(response.status, headers);
            if (response.body) {
                const stream = Readable.fromWeb(response.body as NodeReadableStream<Uint8Array>);
                if (job) {
                    const current = job;
                    await pipeline(stream, completionObserver(route, response.headers.get('content-type') ?? '', response.status, (terminal, resultDigest) => {
                        admission.settle(current.id, terminal ? response.ok ? 'completed' : 'failed' : 'uncertain', { resultDigest, httpStatus: response.status, ...(!terminal ? { reason: 'Risposta senza conferma terminale del protocollo; verificare il motore prima di liberare la risorsa.' } : {}) });
                        inferenceConfirmed = terminal;
                        if (terminal && res.destroyed) controller.abort();
                    }), inferenceOutput(res), { signal });
                } else await pipeline(stream, res, { signal });
            } else {
                if (job) admission.settle(job.id, response.status >= 400 && response.status < 500 ? 'failed' : 'uncertain', { httpStatus: response.status, reason: 'Risposta priva di esito verificabile del motore.' });
                if (!res.destroyed) res.end();
            }
        } catch (error) {
            if (job) {
                try {
                    if (beforeDispatch) admission.settle(job.id, 'failed', {
                        httpStatus:error instanceof NodeAdmissionError ? error.status : 503,
                        reason:error instanceof NodeAdmissionError ? error.message : 'Interruzione prima dell’invio al motore.'
                    });
                    else admission.settle(job.id, 'uncertain', { reason: 'Connessione interrotta o timeout dopo ammissione: terminazione del motore non confermata.' });
                } catch { beforeDispatch = false; }
            }
            if (!res.headersSent && !res.destroyed) {
                if (error instanceof NodeAdmissionError) {
                    const refused = beforeDispatch && attempt && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(attempt);
                    if (refused && error.code === 'NODE_BUSY') res.setHeader('X-Yed1z-Not-Dispatched',attempt!);
                    fail(error.status, error.code, error.message, refused ? { admitted: false, operationId: attempt } : undefined);
                }
                else if (error instanceof SyntaxError) fail(400, 'NODE_BODY', 'JSON non valido.');
                else fail(502, 'NODE_UPSTREAM', 'Motore del nodo irraggiungibile o risposta interrotta.');
            } else if (!res.destroyed) res.destroy();
        } finally {
            if (slot) incoming--;
            if (job) {monitors.delete(job.id);active.delete(job.id);native?.revoke(job);}
        }
    });
    if (protectedNode) {
        server.requestTimeout = 15000;
        server.headersTimeout = 10000;
        server.maxConnections = 128;
        server.once('listening',() => {
            supervisor?.start();
            const stop=options.lifecycleActions?.stop;
            if (cuda && native && stop?.kind==='stop') cuda.start(native,stop.spec);
        });
    }
    server.on('close', () => { supervisor?.close(); cuda?.close(); for (const controller of active.values()) controller.abort(); admission.close(); });
    if (native) {
        server.once('listening',()=>native.server.listen(options.nativeAdmission!.port,'127.0.0.1'));
        native.server.once('error',()=>{server.close();server.closeAllConnections();});
        server.once('close',()=>{native.server.close();native.server.closeAllConnections();});
    }
    return Object.assign(server, { admission });
}

if (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
    const bind = process.env.YED1Z_NODE_BIND || '127.0.0.1', port = Number(process.env.YED1Z_NODE_PORT ?? 8181);
    const config = process.env.YED1Z_NODE_CONFIG ? JSON.parse(readFileSync(process.env.YED1Z_NODE_CONFIG, 'utf8')) as Partial<NodeBridgeOptions> : {};
    if (process.env.YED1Z_REQUIRE_PRESSURE_GUARD && config.pressureGuard?.profile !== process.env.YED1Z_REQUIRE_PRESSURE_GUARD)
        throw new Error('Profilo di protezione del nodo mancante o incompatibile.');
    const server = createNodeBridge({ ...config, upstream: process.env.YED1Z_NODE_UPSTREAM ?? config.upstream ?? 'http://127.0.0.1:8080/v1',
        kind: (process.env.YED1Z_NODE_KIND ?? config.kind ?? 'openai') as 'openai' | 'ollama',
        token: process.env.YED1Z_NODE_TOKEN ?? '', adminToken: process.env.YED1Z_NODE_ADMIN_TOKEN,
        upstreamToken: process.env.YED1Z_ENGINE_TOKEN,
        admission: { ...config.admission, statePath: process.env.YED1Z_NODE_STATE ?? config.admission?.statePath ?? path.join(homedir(), '.local', 'state', 'yed1z-node', 'admission.sqlite') } });
    server.listen(port, bind, () => process.stdout.write('Adapter di inferenza con ammissione persistente in ascolto su ' + bind + ':' + port + '\n'));
    const stop = () => { server.close(); server.closeAllConnections(); };
    process.once('SIGTERM', stop); process.once('SIGINT', stop);
}
