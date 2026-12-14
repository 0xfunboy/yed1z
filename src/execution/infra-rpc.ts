import { request, type IncomingMessage } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

type Method = 'eth_chainId' | 'eth_blockNumber' | 'eth_syncing' | 'net_peerCount';
const invalid = () => new Error('Invalid RPC health response.');
class Unavailable extends Error {
    readonly reason: 'unsupported' | 'unavailable';
    constructor(code?: number) { super(); this.reason = code === -32601 ? 'unsupported' : 'unavailable'; }
}

function quantity(value: unknown): number {
    if (typeof value !== 'string' || !/^0x(?:0|[1-9A-Fa-f][0-9A-Fa-f]{0,13})$/u.test(value) || !Number.isSafeInteger(Number(value))) throw invalid();
    return Number(value);
}

function syncProgress(value: unknown) {
    if (value === false) return false;
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
    const row = value as Record<string, unknown>;
    return {startingBlock: quantity(row.startingBlock), currentBlock: quantity(row.currentBlock), highestBlock: quantity(row.highestBlock)};
}

// Use a direct, disposable socket. No redirects, ambient proxy, credentials, or caller-supplied request fields.
async function call(port: number, method: Method, id: number, signal: AbortSignal): Promise<unknown> {
    signal.throwIfAborted();
    const response = await new Promise<IncomingMessage>((resolve, reject) => {
        const req = request({
            host: '127.0.0.1', port, path: '/', method: 'POST', agent: false, signal, maxHeaderSize: 8192,
            headers: {'Content-Type': 'application/json', Accept: 'application/json'}
        }, resolve);
        req.once('error', error => reject(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT'].includes((error as NodeJS.ErrnoException).code ?? '') ? new Unavailable() : invalid()));
        req.once('upgrade', (_, socket) => { socket.destroy(); reject(invalid()); });
        req.end(JSON.stringify({jsonrpc: '2.0', id, method, params: []}));
    });
    const chunks: Buffer[] = [];
    let size = 0;
    try {
        if (response.statusCode && response.statusCode >= 400 && response.statusCode < 600) throw new Unavailable();
        if (response.statusCode !== 200 || response.headers['content-encoding']) throw invalid();
        for await (const chunk of response) {
            size += chunk.length;
            if (size > 16 * 1024) throw invalid();
            chunks.push(chunk);
        }
    } finally { response.destroy(); }
    const row = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(Buffer.concat(chunks)));
    if (row?.jsonrpc !== '2.0' || row.id !== id || Object.hasOwn(row, 'result') === Object.hasOwn(row, 'error')) throw invalid();
    if (Object.hasOwn(row, 'error')) {
        if (!Number.isSafeInteger(row.error?.code) || typeof row.error?.message !== 'string') throw invalid();
        throw new Unavailable(row.error.code);
    }
    return row.result;
}

export async function collectRpcHealth(target: {port: number; chainId?: number}, signal: AbortSignal) {
    const {port, chainId: expectedChainId} = target;
    if (!Number.isInteger(port) || port < 1 || port > 65535 ||
        expectedChainId !== undefined && (!Number.isSafeInteger(expectedChainId) || expectedChainId < 0)) throw new Error('Invalid RPC registration.');
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(6000)]);
    const unavailable: Record<string, string> = {};
    async function optional<T>(method: 'eth_syncing' | 'net_peerCount', id: number, parse: (value: unknown) => T) {
        const attempt = AbortSignal.any([deadline, AbortSignal.timeout(1200)]);
        try { return parse(await call(port, method, id, attempt)); }
        catch (error) {
            deadline.throwIfAborted();
            if (!(error instanceof Unavailable) && !attempt.aborted) throw error;
            unavailable[method] = error instanceof Unavailable ? error.reason : 'timeout';
            return null;
        }
    }
    try {
        const chainId = quantity(await call(port, 'eth_chainId', 1, deadline));
        const firstBlock = quantity(await call(port, 'eth_blockNumber', 2, deadline));
        const start = performance.now();
        const syncing = await optional('eth_syncing', 3, syncProgress);
        const peerCount = await optional('net_peerCount', 4, quantity);
        await delay(Math.max(0, 1200 - (performance.now() - start)), undefined, {signal: deadline});
        const blockNumber = quantity(await call(port, 'eth_blockNumber', 5, deadline));
        // A short unchanged sample does not establish that a node is stalled.
        return {chainId, ...(expectedChainId === undefined ? {} : {expectedChainId, chainMatches: chainId === expectedChainId}),
            blockNumber, syncing, peerCount, ...(Object.keys(unavailable).length ? {unavailable} : {}),
            headSample: {firstBlock, delta: blockNumber - firstBlock, elapsedMs: Math.round(performance.now() - start)}};
    } catch {
        signal.throwIfAborted();
        throw new Error(deadline.aborted ? 'RPC health check timed out.' : 'RPC health check unavailable or invalid.');
    }
}
