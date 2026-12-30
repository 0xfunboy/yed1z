import { createServer } from 'node:http';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { identity, listenerOwned, closedListener, sameProcess, taskIdentity, type NativeProcess } from './native-process.ts';
import { NodeAdmission, NodeAdmissionError, type NodeJob } from './node-admission.ts';
import { engineModelStatus } from './adapters/engine-model-status.ts';
import { pinnedFetch, readJSON, record } from './adapters/http-utils.ts';
import { nodeSecret } from './node-secret.ts';
/** Adapter for the two fixed privileged actions of the installed accelerator HTTPServer. */
export interface NativeAdmissionConfig {
    port: number;
    tokenEnv: string;
    resources: string[];
    confirmMs?: number;
    control: {
        healthUrl: string;
        models: Array<{
            aliases: string[];
            modelsUrl: string;
            modelsSecretFile?: string;
            expected: string;
        }>;
    };
}
function deferred() { let resolve!: (confirmed: boolean) => void; const promise = new Promise<boolean>(done => { resolve = done; }); return { resolve, promise }; }
type Action = 'stop' | 'switch';
type Worker = {
    pid: number;
    tid: number;
    start: string;
    action: Action;
    before: NativeProcess[];
    previous?: {
        model: string;
        owner: NativeProcess;
    };
};
function localUrl(raw: string): URL {
    const url = new URL(raw);
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || url.username || url.password || url.hash || url.search)
        throw new Error('Native observations require fixed loopback URLs.');
    return url;
}
async function read(url: URL, signal: AbortSignal, modelsSecretFile?: string): Promise<Record<string, unknown> | undefined> {
    const scope = AbortSignal.any([signal, AbortSignal.timeout(2500)]);
    try {
        const headers = modelsSecretFile === undefined ? undefined : { authorization: 'Bearer ' + nodeSecret(modelsSecretFile) };
        const r = await pinnedFetch(url, { signal: scope, headers });
        if (!r.ok) {
            await r.body?.cancel();
            return;
        }
        return record(await readJSON(r, scope, 1048576));
    }
    catch {
        return;
    }
}
const contains = (data: Record<string, unknown> | undefined, expected: string) => Array.isArray(data?.data) && data.data.some(raw => record(raw).id === expected && engineModelStatus(raw) === 'ready');
export function nativeAdmissionServer(admission: NodeAdmission, config: NativeAdmissionConfig,
    authorize?: (job: NodeJob, action: Action, signal: AbortSignal) => Promise<void>) {
    const key = process.env[config.tokenEnv], confirmMs = config.confirmMs ?? 300000;
    if (!key || key.length < 32 || !Number.isSafeInteger(config.port) || config.port < 1 || config.port > 65535 || !config.resources.length ||
        config.resources.some(id => !admission.resources.some(r => r.id === id)) || !config.control?.models?.length ||
        !Number.isSafeInteger(confirmMs) || confirmMs < 250 || confirmMs > 300000)
        throw new Error('Native control requires a private credential and registered physical resources.');
    const models = config.control.models.map(m => ({ ...m, url: localUrl(m.modelsUrl) })), health = localUrl(config.control.healthUrl);
    const digest = (v: string) => createHash('sha256').update(v).digest();
    const bearer = digest('Bearer ' + key), workers = new Map<string, Worker>(), delegates = new Map<string, {
        used: boolean;
        done: ReturnType<typeof deferred>;
    }>(), shutdown = new AbortController();
    const signature = (value: string) => createHmac('sha256', key).update(value).digest('hex');
    function delegate(job: NodeJob, action: Action, url: string | undefined): string | undefined {
        // Do not send a native capability to unrelated lifecycle destinations.
        if (!url || new URL(url).origin !== health.origin)
            return;
        const payload = [job.generation, job.id, action].join('.');
        delegates.set(payload, { used: false, done: deferred() });
        return 'yed1z-native-v1.' + payload + '.' + signature(payload);
    }
    async function confirmDelegate(job: NodeJob, signal: AbortSignal, dispatched: boolean): Promise<void> {
        const d = ['switch', 'stop'].map(a => delegates.get([job.generation, job.id, a].join('.'))).find(x => x?.used);
        if (!d) {
            if (dispatched) throw new Error('Native executor did not claim the dispatched lifecycle operation.');
            return;
        }
        const gate = AbortSignal.any([signal, shutdown.signal, AbortSignal.timeout(confirmMs + 2000)]);
        gate.throwIfAborted();
        const expired = deferred(), abort = () => expired.resolve(false);
        gate.addEventListener('abort', abort, { once: true });
        try {
            if (!await Promise.race([d.done.promise, expired.promise]))
                throw new Error('Native lifecycle did not attest the executor and its actual effect.');
        }
        finally {
            gate.removeEventListener('abort', abort);
        }
    }
    function revoke(job: NodeJob) { for (const a of ['switch', 'stop'])
        delegates.delete([job.generation, job.id, a].join('.')); }
    async function confirm(worker: Worker, proof: Record<string, unknown>) {
        const model = models.find(m => m.aliases.includes(String(proof.target).toLowerCase()));
        const warm = worker.action === 'switch' && proof.warm === true && worker.previous?.model === model?.expected && worker.previous?.owner;
        const candidate = warm || identity(proof.launchedPid);
        if (worker.action === 'switch' && (!model || !candidate || (!warm && worker.before.some(p => sameProcess(p, candidate)))))
            return false;
        const sig = AbortSignal.any([shutdown.signal, AbortSignal.timeout(confirmMs)]);
        while (!sig.aborted) {
            if (worker.action === 'stop') {
                const data = await read(health, sig);
                if (data?.strata_state === 'idle' && (data.active_model === null || data.active_model === 'none') &&
                    worker.before.every(p => !sameProcess(p, identity(p.pid))) && models.every(m => closedListener(Number(m.url.port))))
                    return true;
            }
            else if (model && candidate && (warm || worker.before.every(p => !sameProcess(p, identity(p.pid)))) && listenerOwned(Number(model.url.port), candidate) && contains(await read(model.url, sig, model.modelsSecretFile), model.expected))
                return true;
            try {
                await delay(200, undefined, { signal: sig });
            }
            catch {
                return false;
            }
        }
        return false;
    }
    const timer = setInterval(() => {
        for (const [id, w] of workers)
            if (taskIdentity(w.pid, w.tid) !== w.start) {
                try {
                    admission.settle(id, 'uncertain', { reason: 'Native control executor disappeared before its terminal receipt.' });
                }
                catch { /* Fenced owner cannot settle. */ }
                workers.delete(id);
            }
    }, 500);
    timer.unref();
    const server = createServer(async (req, res) => {
        const reply = (status: number, data: object) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
        try {
            if (req.socket.remoteAddress !== '127.0.0.1' || !timingSafeEqual(digest(req.headers.authorization ?? ''), bearer)) {
                reply(401, { code: 'NATIVE_AUTH' });
                return;
            }
            if (req.method !== 'POST') {
                reply(404, { code: 'NATIVE_ENDPOINT' });
                return;
            }
            const chunks: Buffer[] = [];
            let n = 0;
            for await (const bytes of req) {
                n += bytes.length;
                if (n > 4096)
                    throw new NodeAdmissionError(413, 'NATIVE_BODY', 'Body too large');
                chunks.push(bytes);
            }
            admission.snapshot(); // All grants and checks must reject a superseded controller.
            const body = record(JSON.parse(Buffer.concat(chunks).toString()));
            if (req.url === '/begin' || req.url === '/parent') {
                const action = body.action;
                if (action !== 'switch' && action !== 'stop') {
                    reply(400, { code: 'NATIVE_ACTION' });
                    return;
                }
                const pid = Number(body.pid), tid = Number(body.tid);
                if (!Number.isSafeInteger(pid) || !Number.isSafeInteger(tid) || pid <= 0 || tid <= 0 || typeof body.start !== 'string' || taskIdentity(pid, tid) !== body.start || !Array.isArray(body.enginePids) || body.enginePids.length > 100) {
                    reply(409, { code: 'NATIVE_EXECUTOR' });
                    return;
                }
                const before = body.enginePids.flatMap(p => identity(p) ?? []);
                for (const m of models) {
                    const port = Number(m.url.port);
                    if (!closedListener(port) && !before.some(p => listenerOwned(port, p))) {
                        reply(409, { code: 'NATIVE_LISTENER_UNVERIFIED' });
                        return;
                    }
                }
                let job: NodeJob;
                if (req.url === '/parent') {
                    const match = /^yed1z-native-v1\.(\d+)\.([a-zA-Z0-9_-]+)\.(stop|switch)\.([0-9a-f]{64})$/.exec(String(body.delegation));
                    if (!match) {
                        reply(401, { code: 'NATIVE_DELEGATION' });
                        return;
                    }
                    const payload = [match[1], match[2], match[3]].join('.'), existing = admission.get(match[2]), d = delegates.get(payload);
                    if (!existing) {
                        reply(409, { code: 'NATIVE_FENCED' });
                        return;
                    }
                    job = existing;
                    if (!job || job.source === 'native' || job.generation !== Number(match[1]) || job.generation !== admission.generation || job.holder !== admission.holder || job.status !== 'running' || job.kind !== 'lifecycle' || match[3] !== body.action ||
                        !config.resources.every(id => job.resources.includes(id)) || !timingSafeEqual(digest(match[4]), digest(signature(payload))) || !d || d.used) {
                        reply(409, { code: 'NATIVE_FENCED' });
                        return;
                    }
                    d.used = true;
                }
                else {
                    const id = 'native-' + randomUUID();
                    job = admission.begin({ id, kind: 'lifecycle', source: 'native', requestDigest: digest(id + ' ' + action).toString('hex'), resources: config.resources }).job;
                    // A delegated /parent already passed the bridge gate. A
                    // direct control request needs its own fresh physical check
                    // while it holds the very same exclusive reservation.
                    try {
                        // The native handler has not read its target yet. Do
                        // not start a switch we would be unable to attest.
                        if (action === 'switch') for (const m of models)
                            if (m.modelsSecretFile !== undefined) nodeSecret(m.modelsSecretFile);
                        if (authorize) {
                            const disconnected = new AbortController();
                            const cancel = () => disconnected.abort();
                            const signal = AbortSignal.any([shutdown.signal, disconnected.signal, AbortSignal.timeout(3000)]);
                            if (res.destroyed) cancel();
                            signal.throwIfAborted();
                            let refuse!: () => void;
                            const aborted = new Promise<never>((_, reject) => { refuse = () => reject(signal.reason); });
                            res.once('close', cancel);
                            signal.addEventListener('abort', refuse, { once: true });
                            try { await Promise.race([authorize(job, action, signal), aborted]); }
                            finally {
                                res.removeListener('close', cancel);
                                signal.removeEventListener('abort', refuse);
                            }
                            signal.throwIfAborted();
                            admission.assertRunning(job);
                        }
                    } catch {
                        admission.settle(id, 'failed', { httpStatus: 503, reason: 'Native admission refused before grant.' });
                        reply(503, { code: 'NODE_BUSY' });
                        return;
                    }
                }
                const id = job.id;
                const w: Worker = { pid, tid, start: body.start, action, before };
                workers.set(id, w);
                if (action === 'switch')
                    for (const m of models) {
                        const owner = before.find(p => listenerOwned(Number(m.url.port), p));
                        if (owner && contains(await read(m.url, shutdown.signal, m.modelsSecretFile), m.expected))
                            w.previous = { model: m.expected, owner };
                    }
                admission.snapshot();
                const authorized = admission.get(id);
                if (authorized?.status !== 'running' || authorized.holder !== admission.holder || taskIdentity(pid, tid) !== w.start) {
                    reply(409, { code: 'NATIVE_FENCED' });
                    return;
                }
                reply(req.url === '/parent' ? 200 : 201, { id, generation: job.generation });
                return;
            }
            const id = String(body.id), job = admission.get(id), w = workers.get(id);
            if (req.url !== '/settle' || !w || !job || job.status !== 'running' || job.generation !== body.generation || job.generation !== admission.generation || job.holder !== admission.holder) {
                reply(409, { code: 'NATIVE_FENCED' });
                return;
            }
            workers.delete(id);
            const proof = record(body.proof), delegated = delegates.get([job.generation, id, w.action].join('.'));
            const terminal = (done: boolean) => {
                if (delegated?.used) {
                    delegated.done.resolve(done);
                    return;
                }
                admission.settle(id, done ? 'completed' : 'uncertain', { httpStatus: Number(proof.http) || undefined, reason: done ? 'Original native worker returned and the previous executor stopped or the exact launching process owns the expected live listener.' : 'Native executor or effect could not be confirmed.' });
            };
            if (proof.http === 200 && proof.ok === true && proof.transportLost === false) {
                void confirm(w, proof).then(terminal).catch(() => { try {
                    terminal(false);
                }
                catch { /* Fenced owner. */ } });
                reply(202, { observing: true });
                return;
            }
            terminal(false);
            reply(200, { status: 'uncertain' });
        }
        catch (error) {
            reply(error instanceof NodeAdmissionError ? error.status : 400, { code: error instanceof NodeAdmissionError ? error.code : 'NATIVE_INPUT' });
        }
    });
    server.once('close', () => { clearInterval(timer); shutdown.abort(); });
    return { server, delegate, confirmDelegate, revoke };
}
