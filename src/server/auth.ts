import type { IncomingMessage } from 'node:http';
import type { User } from '../contracts.ts';
import { assert } from '../util.ts';

/** Inference credentials are explicit and never fall back to the browser session. */
export function inferenceKey(req: IncomingMessage): string {
    const fields = [...(req.headersDistinct.authorization ?? []), ...(req.headersDistinct['x-api-key'] ?? [])];
    assert(fields.length <= 1, 400, 'AUTH', 'Indica una sola credenziale di inferenza.');
    const token = req.headersDistinct.authorization
        ? fields[0]?.match(/^Bearer +([a-z0-9_-]{1,1024})$/i)?.[1]
        : fields[0]?.match(/^[a-zA-Z0-9_-]{1,1024}$/)?.[0];
    assert(token, 401, 'UNAUTHORIZED', 'Fornisci una chiave del gateway con Authorization: Bearer oppure X-API-Key.');
    return token;
}

export function rejectCredentialQuery(url: URL): void {
    assert(![...url.searchParams.keys()].some(k => /key|token|password|secret/i.test(k)), 400, 'AUTH', 'Credenziali nella query non ammesse.');
}

export function operator(user: User): void {
    assert(['admin', 'operator'].includes(user.role), 403, 'FORBIDDEN', 'Operazione riservata agli operatori.');
}

export function cookie(req: IncomingMessage): string | undefined {
    const values = (req.headers.cookie ?? '').split(';').map(s => s.trim()).filter(s => s.startsWith('yed1z_session='));
    assert(values.length <= 1, 400, 'COOKIE', 'Cookie duplicato.');
    return values[0]?.slice('yed1z_session='.length);
}
