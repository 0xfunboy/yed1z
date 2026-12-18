import { lookup } from 'node:dns/promises';
import type { LookupAddress } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import { pinnedFetch } from './adapters/vendor/providers/transport.ts';
import { publicWebUrl } from './shared/web-source.ts';
import { AppError } from './util.ts';

const deniedV4 = new BlockList();
for (const [network, bits] of [
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
    ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
    ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) deniedV4.addSubnet(network, bits, 'ipv4');
const globalV6 = new BlockList(); globalV6.addSubnet('2000::', 3, 'ipv6');
const deniedV6 = new BlockList();
for (const [network, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const)
    deniedV6.addSubnet(network, bits, 'ipv6');

/** Public document reads deliberately have a stricter policy than LAN inference. */
export function isPublicDocumentAddress(address: string): boolean {
    if (address.includes('%')) return false;
    const family = isIP(address);
    return family === 4 ? !deniedV4.check(address, 'ipv4')
        : family === 6 && globalV6.check(address, 'ipv6') && !deniedV6.check(address, 'ipv6');
}

export function publicDocumentUrl(input: string): URL | undefined {
    const url = publicWebUrl(input);
    if (!url || url.protocol !== 'https:' || isIP(url.hostname.replace(/^\[|\]$/gu, ''))) return;
    const hostname = url.hostname.toLowerCase().replace(/\.$/u, '');
    if (/(?:^|\.)(?:localhost|local|internal|lan|home|home\.arpa)$/u.test(hostname) || hostname === 'metadata.tencentyun.com') return;
    if ([...url.searchParams.keys()].some(key => /(?:token|secret|password|credential|api[-_]?key|authorization|signature)$/iu.test(key))) return;
    url.hash = '';
    return url;
}

interface PublicDocumentDependencies {
    accept?: string;
    /** The isolated renderer handles each redirect as a separately checked request. */
    followRedirects?: boolean;
    /** Test ports are never populated from a model, request body, provider or workspace. */
    resolve?: (hostname: string) => Promise<LookupAddress[]>;
    fetch?: typeof pinnedFetch;
}

export async function fetchPublicDocument(input: string | URL, signal: AbortSignal, dependencies: PublicDocumentDependencies = {}): Promise<{response: Response; url: string}> {
    let url = publicDocumentUrl(String(input));
    if (!url) throw new AppError(403, 'WEB_SOURCE_UNSUPPORTED', 'La lettura richiede un indirizzo HTTPS pubblico senza credenziali.');
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
    const resolve = dependencies.resolve ?? (hostname => lookup(hostname, { all: true, verbatim: true }));
    const resolvePublic = async (hostname: string) => {
        const addresses = await resolve(hostname);
        if (!addresses.length || addresses.length > 128 || addresses.some(item => isIP(item.address) !== item.family || !isPublicDocumentAddress(item.address)))
            throw new AppError(403, 'WEB_SOURCE_ADDRESS', 'La fonte non risolve esclusivamente a indirizzi pubblici utilizzabili.');
        return addresses;
    };
    const send = dependencies.fetch ?? pinnedFetch;
    const visited = new Set<string>();
    for (let redirects = 0; ; redirects++) {
        deadline.throwIfAborted();
        if (visited.has(url.href)) throw new AppError(502, 'WEB_SOURCE_REDIRECT', 'La fonte contiene un ciclo di reindirizzamenti.');
        visited.add(url.href);
        const response = await send(url, { redirect: 'manual', signal: deadline,
            headers: { Accept: dependencies.accept ?? 'text/html, application/xhtml+xml, text/plain;q=0.8, text/markdown;q=0.8', 'User-Agent': 'YED1Z-public-research' } }, { resolve: resolvePublic, boundedBody:true });
        if (![301, 302, 303, 307, 308].includes(response.status) || dependencies.followRedirects === false) return {response, url:url.href};
        const location = response.headers.get('location');
        await response.body?.cancel().catch(() => {});
        if (!location || redirects >= 3) throw new AppError(502, 'WEB_SOURCE_REDIRECT', 'La fonte supera il limite di reindirizzamenti pubblici.');
        let next: URL | undefined;
        try { next = publicDocumentUrl(new URL(location, url).href); } catch { /* Invalid Location. */ }
        if (!next) throw new AppError(403, 'WEB_SOURCE_REDIRECT', 'Il reindirizzamento non è una destinazione HTTPS pubblica consentita.');
        url = next;
    }
}

/** Internal network port, replaced only in process-local tests. */
export const publicDocumentTransport = { fetch: fetchPublicDocument };

/** Includes streamed bodies and cancellation, not merely the Content-Length header. */
export async function publicDocumentBytes(response: Response, maximumBytes: number, signal: AbortSignal, observeBytes?: (bytes:number)=>void): Promise<Buffer> {
    signal.throwIfAborted();
    const declared = response.headers.get('content-length');
    if (declared && /^\d+$/u.test(declared) && Number(declared) > maximumBytes) {
        await response.body?.cancel().catch(() => {});
        throw new AppError(413, 'WEB_SOURCE_LIMIT', 'La fonte supera il limite di lettura.');
    }
    if (!response.body) return Buffer.alloc(0);
    const reader = response.body.getReader(), chunks: Uint8Array[] = [];
    let length = 0;
    const cancel = () => { void reader.cancel(signal.reason).catch(() => {}); };
    signal.addEventListener('abort', cancel, {once:true});
    try {
        for (;;) {
            signal.throwIfAborted();
            const {done,value} = await reader.read();
            signal.throwIfAborted();
            if (done) return Buffer.concat(chunks,length);
            length += value.byteLength;
            if (length > maximumBytes) throw new AppError(413, 'WEB_SOURCE_LIMIT', 'La fonte supera il limite di lettura.');
            observeBytes?.(value.byteLength);
            chunks.push(value);
        }
    } finally { signal.removeEventListener('abort',cancel); await reader.cancel().catch(() => {}); }
}
