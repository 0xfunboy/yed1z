import type { WebResearch, WebSource } from './shared/web-research.ts';
import { AppError, now } from './util.ts';

const maximumResponseBytes = 256 * 1024;
const maximumSources = 5;

function plainText(value: string): string {
    return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gu, '$1')
        .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos|nbsp));/giu, (original, decimal, hexadecimal, name) => {
            if (name) return ({ amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", nbsp:' ' } as Record<string, string>)[name.toLowerCase()] ?? original;
            const point = decimal ? Number(decimal) : Number.parseInt(hexadecimal, 16);
            return point > 31 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : ' ';
        })
        .replace(/<[^>]*>/gu, '').replace(/[\x00-\x1f\x7f]+|\s+/gu, ' ').trim();
}

function source(title: string, link: string, excerpt: string): WebSource | undefined {
    try {
        const url = new URL(plainText(link));
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port || url.href.length > 2000) return;
        if (!url.hostname.includes('.') || /^\d[\d.]*$/u.test(url.hostname) || /\.(?:local|localhost|internal|lan)$/iu.test(url.hostname)) return;
        title = plainText(title).slice(0, 200);
        if (title) return { title, url:url.href, excerpt:plainText(excerpt).slice(0, 450) };
    } catch { /* Skip malformed public result links. */ }
}

function bingSources(xml: string): WebSource[] {
    if (!/<rss(?:\s|>)/iu.test(xml)) throw new Error('Invalid search feed');
    return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/giu)].flatMap(([, item]) => {
        const field = (tag: string) => new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'iu').exec(item!)?.[1] ?? '';
        const record = source(field('title'), field('link'), field('description'));
        return record ? [record] : [];
    });
}

async function responseText(response: Response, subtype: RegExp): Promise<string> {
    if (!response.ok || !response.body || !subtype.test(response.headers.get('content-type') ?? '')) {
        await response.body?.cancel().catch(() => {});
        throw new Error('Search provider request failed');
    }
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let bytes = 0, text = '';
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) return text + decoder.decode();
            bytes += value.byteLength;
            if (bytes > maximumResponseBytes) throw new Error('Search response exceeds size limit');
            text += decoder.decode(value, { stream:true });
        }
    } finally { await reader.cancel().catch(() => {}); }
}

/** Only this adapter can contact the search engine. Result URLs are never fetched. */
export async function searchWeb(query: string, signal: AbortSignal): Promise<WebResearch> {
    const token = process.env.BRAVE_SEARCH_API_KEY?.trim();
    const provider = token ? 'Brave' : 'Bing';
    const endpoint = new URL(token ? 'https://api.search.brave.com/res/v1/web/search' : 'https://www.bing.com/search');
    endpoint.searchParams.set('q', query);
    if (token) endpoint.searchParams.set('count', String(maximumSources));
    else endpoint.searchParams.set('format', 'rss');
    try {
        const response = await fetch(endpoint, { redirect:'error', signal:AbortSignal.any([signal, AbortSignal.timeout(8000)]),
            headers: token ? { Accept:'application/json', 'X-Subscription-Token':token } : { Accept:'application/rss+xml, text/xml' } });
        const raw = await responseText(response, token ? /^application\/json\b/iu : /^(?:application\/(?:rss\+)?xml|text\/xml)\b/iu);
        const candidates = token ? ((JSON.parse(raw).web?.results ?? []) as Array<{ title?: unknown; url?: unknown; description?: unknown }>).flatMap(item => {
            if (typeof item.title !== 'string' || typeof item.url !== 'string') return [];
            const result = source(item.title, item.url, typeof item.description === 'string' ? item.description : '');
            return result ? [result] : [];
        }) : bingSources(raw);
        const sources = [...new Map(candidates.map(item => [item.url, item])).values()].slice(0, maximumSources);
        if (!sources.length) throw new AppError(404, 'WEB_SEARCH_EMPTY', 'La ricerca web non ha restituito fonti. Prova con una domanda più specifica.');
        return { provider, observedAt: now(), sources };
    } catch (error) {
        signal.throwIfAborted();
        if (error instanceof AppError) throw error;
        throw new AppError(502, 'WEB_SEARCH_UNAVAILABLE', 'Il servizio di ricerca web non ha risposto. Riprova tra poco.');
    }
}
