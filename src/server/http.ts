import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AppError, assert, object, safeError } from '../util.ts';
import { MAX_HTTP_BODY_BYTES } from './ingress.ts';

export function json(res: ServerResponse, status: number, data: unknown): void {
    if (res.writableEnded) return;
    sendJson(res, status, JSON.stringify(data));
}

const compress = promisify(gzip);

/** Compress large refreshes off the event loop. Keep the decoded response
 * identical across clients and leave mutation, login and event streams alone. */
export async function chatIndex(req: IncomingMessage, res: ServerResponse, data: unknown): Promise<void> {
    const body = JSON.stringify(data);
    const acceptsGzip = req.headers['accept-encoding']?.split(',').some(value =>
        /^gzip(?:\s*;\s*q=(?:1(?:\.0{0,3})?|0\.(?=\d*[1-9])\d{1,3}))?$/iu.test(value.trim()));
    res.appendHeader('Vary', 'Accept-Encoding');
    if (!acceptsGzip || body.length < 16_384) return sendJson(res, 200, body);
    const compressed = await compress(body, { level: 1 });
    if (res.destroyed || res.writableEnded) return;
    res.setHeader('Content-Encoding', 'gzip');
    sendJson(res, 200, compressed);
}

function sendJson(res: ServerResponse, status: number, body: string | Buffer): void {
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
    });
    res.end(body);
}

export function sendHttpError(res: ServerResponse, error: unknown, inference = false): void {
    if (res.destroyed) return;
    if (res.headersSent) {
        res.end();
        return;
    }
    const status = error instanceof AppError ? error.status : 500;
    const code = error instanceof AppError ? error.code : 'INTERNAL';
    const message = error instanceof AppError ? error.message : 'Errore interno. Controlla la configurazione e i log locali.';
    if (error instanceof AppError && code === 'EXTERNAL_BUSY' && !res.hasHeader('Retry-After')) {
        const seconds = error.retryAfterSeconds;
        if (seconds !== undefined && Number.isSafeInteger(seconds) && seconds >= 1 && seconds <= 600)
            res.setHeader('Retry-After', String(seconds));
    }
    if (code === 'NODE_COLD_RESERVE' && !res.hasHeader('Retry-After')) res.setHeader('Retry-After', '120');
    if (code === 'NODE_START_FAILED_STOPPED' && !res.hasHeader('Retry-After')) res.setHeader('Retry-After', '600');
    if (['INGRESS_BUSY', 'QUEUE_LIMIT', 'CONCURRENCY', 'QUEUE_TIMEOUT', 'EXTERNAL_BUSY', 'NODE_BUSY',
        'LIFECYCLE_BUSY', 'RESIDENCY_WAIT', 'LOAD_UNAVAILABLE', 'MODEL_CAPACITY'].includes(code) && !res.hasHeader('Retry-After'))
        res.setHeader('Retry-After', '5');
    if (!res.req.complete) res.setHeader('Connection', 'close');
    if (inference) {
        const types: Record<number, string> = {401: 'authentication_error', 403: 'permission_error', 429: 'rate_limit_error'};
        const type = types[status] ?? (status >= 500 ? 'server_error' : 'invalid_request_error');
        const apiCode = status === 401 ? 'unauthorized' : status === 429 ? 'rate_limit_exceeded' : code;
        json(res, status, {error: {message, type, code: apiCode}, code, message});
    } else json(res, status, {error: message, code});
    if (!(error instanceof AppError)) process.stderr.write('[yed1z] ' + safeError(error) + '\n');
}

export { MAX_HTTP_BODY_BYTES };
export const STANDARD_CONTEXT_CHARS = 500_000;

const bodies = new WeakMap<IncomingMessage, Promise<Record<string, unknown>>>();

/** Read once, so authentication can be refreshed after a slow request body. */
export function body(req: IncomingMessage, reserveBytes?: (bytes: number) => void): Promise<Record<string, unknown>> {
    let pending = bodies.get(req);
    if (!pending) {
        pending = readBody(req, reserveBytes);
        bodies.set(req, pending);
    }
    return pending;
}

export function hasJsonBody(req: IncomingMessage): boolean {
    return !['GET', 'HEAD', 'OPTIONS'].includes(req.method ?? 'GET')
        && (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() === 'application/json'
        && (Number(req.headers['content-length'] ?? 0) > 0 || !!req.headers['transfer-encoding']);
}

// A short JSON body can still contain millions of objects or be too deep
// for downstream serialization. Count structural tokens before allocating the
// object graph. Braces and escapes inside prompts do not count.
function checkStructure(text: string): void {
    let depth = 0, items = 0, quoted = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c === '\\') i++;
            else if (c === '"') quoted = false;
        } else if (c === '"') quoted = true;
        else if (c === '}' || c === ']') depth--;
        else if (c === '{' || c === '[' || c === ',') {
            if (c !== ',') depth++;
            if (++items > 100_000 || depth > 256)
                throw new AppError(413, 'SIZE', 'Struttura JSON troppo complessa.');
        }
    }
}

async function readBody(req: IncomingMessage, reserveBytes?: (bytes: number) => void): Promise<Record<string, unknown>> {
    assert((req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() === 'application/json', 415, 'CONTENT_TYPE', 'Usa application/json.');
    const declared = Number(req.headers['content-length'] ?? 0);
    assert(Number.isSafeInteger(declared) && declared >= 0 && declared <= MAX_HTTP_BODY_BYTES, 413, 'SIZE', 'Richiesta troppo grande.');
    if (declared) reserveBytes?.(declared);
    let buffer = Buffer.allocUnsafe(declared);
    let bytes = 0;
    // Keep a bounded contiguous buffer even for one-byte chunks. On early
    // rejection keep the socket writable until the 413/429 has gone out.
    for await (const part of req.iterator({destroyOnReturn:false})) {
        const next = bytes + part.length;
        assert(next <= MAX_HTTP_BODY_BYTES, 413, 'SIZE', 'Richiesta troppo grande.');
        if (next > buffer.length) {
            const capacity = Math.min(MAX_HTTP_BODY_BYTES, Math.max(next, 8192, buffer.length * 2));
            reserveBytes?.(capacity);
            const replacement = Buffer.allocUnsafe(capacity);
            buffer.copy(replacement, 0, 0, bytes);
            buffer = replacement;
        }
        buffer.set(part, bytes);
        bytes = next;
    }
    if (bytes < buffer.length) reserveBytes?.(bytes);
    try {
        const text = buffer.toString('utf8', 0, bytes);
        checkStructure(text);
        return object(JSON.parse(text));
    } catch (e) {
        if (e instanceof AppError) throw e;
        throw new AppError(400, 'JSON', 'JSON non valido.');
    }
}
