import type { IncomingMessage, ServerResponse } from 'node:http';
import { AppError, assert, object, safeError } from '../util.ts';

export function json(res: ServerResponse, status: number, data: unknown): void {
    if (res.writableEnded) return;
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
    });
    res.end(JSON.stringify(data));
}

export function sendHttpError(res: ServerResponse, error: unknown, inference = false): void {
    if (res.headersSent) {
        res.end();
        return;
    }
    const status = error instanceof AppError ? error.status : 500;
    const code = error instanceof AppError ? error.code : 'INTERNAL';
    const message = error instanceof AppError ? error.message : 'Errore interno. Controlla la configurazione e i log locali.';
    if (inference) {
        const types: Record<number, string> = {401: 'authentication_error', 403: 'permission_error', 429: 'rate_limit_error'};
        const type = types[status] ?? (status >= 500 ? 'server_error' : 'invalid_request_error');
        const apiCode = status === 401 ? 'unauthorized' : status === 429 ? 'rate_limit_exceeded' : code;
        json(res, status, {error: {message, type, code: apiCode}, code, message});
    } else json(res, status, {error: message, code});
    if (!(error instanceof AppError)) process.stderr.write('[yed1z] ' + safeError(error) + '\n');
}

export const MAX_HTTP_BODY_BYTES = 7 * 1024 * 1024;
export const STANDARD_CONTEXT_CHARS = 500_000;

const bodies = new WeakMap<IncomingMessage, Promise<Record<string, unknown>>>();

/** Read once, so authentication can be refreshed after a slow request body. */
export function body(req: IncomingMessage): Promise<Record<string, unknown>> {
    let pending = bodies.get(req);
    if (!pending) {
        pending = readBody(req);
        bodies.set(req, pending);
    }
    return pending;
}

export function hasJsonBody(req: IncomingMessage): boolean {
    return !['GET', 'HEAD', 'OPTIONS'].includes(req.method ?? 'GET')
        && (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() === 'application/json'
        && (Number(req.headers['content-length'] ?? 0) > 0 || !!req.headers['transfer-encoding']);
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
    assert((req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() === 'application/json', 415, 'CONTENT_TYPE', 'Usa application/json.');
    let bytes = 0;
    const parts: Buffer[] = [];
    for await (const part of req) {
        bytes += part.length;
        assert(bytes <= MAX_HTTP_BODY_BYTES, 413, 'SIZE', 'Richiesta troppo grande.');
        parts.push(Buffer.from(part));
    }
    try {
        return object(JSON.parse(Buffer.concat(parts).toString('utf8')));
    } catch (e) {
        if (e instanceof AppError) throw e;
        throw new AppError(400, 'JSON', 'JSON non valido.');
    }
}
