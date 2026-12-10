import { documentationTopic, type WebResearch, type WebSource } from './shared/web-research.ts';
import { AppError, now } from './util.ts';

const maximumResponseBytes = 256 * 1024;
const maximumSources = 5;
const maximumDetailedExcerpt = 1400;
const duckDuckGoEndpoint = 'https://html.duckduckgo.com/html/';
const commonWords = new Set(`about also and any are but can could does for from get how into its look most new now only our please search should some tell than that the their them then these this through use using was web were what when where which who why will with would you your
agli anche cerca cercami che come con dai dal dalla dalle dei del della delle degli dici fammi fare gli hai loro nel nella nelle non per puoi qua quale quali quando quanto qui ricerca riesci senza sono stata stato sul sulla sulle sugli suoi tra una uno voglio
doc docs documentazione documentation manual manuale official ufficiale ufficiali reference online link links fonti sources pubbliche public modo informazioni maggiori ulteriori sapere details information whether include`.split(/\s+/u));

// Only these verified publisher URLs can be fetched directly. A query or a
// result link cannot add a host, path, query parameter or redirect target.
const documentationSites = [
    { topic: /\b(?:robinhood|ribunhood)[\s\p{Pd}]+c?hain\b/iu, title: /\brobinhood\s+chain\b/iu, urls: [
        'https://docs.robinhood.com/chain/',
        'https://docs.robinhood.com/chain/connecting/',
    ], detailedUrls: [
        'https://docs.robinhood.com/chain/differences-from-ethereum/',
        'https://docs.robinhood.com/chain/gas-and-fees/',
        'https://docs.robinhood.com/chain/transaction-finality/',
    ] },
    { topic: /\bnode\.?js\b/iu, title: /\bnode\.js\b/iu, urls: [
        'https://nodejs.org/api/index.html',
        'https://nodejs.org/api/globals.html',
    ] },
    { topic: /\bpython\b.*\b(?:asyncio|taskgroup)\b|\basyncio\b.*\bpython\b/iu, title: /\bpython\b/iu, urls: [
        'https://docs.python.org/3/library/asyncio-task.html',
    ] },
] as const;

function searchConfiguration() {
    const token = process.env.BRAVE_SEARCH_API_KEY?.trim();
    return { token, provider: token ? 'Brave' as const : 'DuckDuckGo' as const };
}

export function configuredWebSearchProvider(): 'DuckDuckGo' | 'Brave' {
    return searchConfiguration().provider;
}

function terms(value: string): string[] {
    return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function searchKeywords(query: string): string[] {
    return [...new Set(terms(query).filter(term => (term.length >= 3 || /^\p{N}+$/u.test(term)) && !commonWords.has(term)))];
}

// A broad keyword can match an unrelated homepage. Require a second query
// term where available and rank stronger matches before the provider's ties.
function relevantSources(query: string, candidates: WebSource[]): WebSource[] {
    const keywords = searchKeywords(query);
    if (!keywords.length) return candidates;
    const minimum = Math.min(2, keywords.length);
    return candidates.map(item => {
        const words = new Set(terms(`${item.title} ${item.url} ${item.excerpt}`));
        const matches = keywords.filter(word => words.has(word)).length;
        return { item, matches };
    }).filter(({ matches }) => matches >= minimum)
        .sort((a, b) => b.matches - a.matches)
        .map(({ item }) => item);
}

function plainText(value: string): string {
    return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gu, '$1')
        .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos|nbsp));/giu, (original, decimal, hexadecimal, name) => {
            if (name) return ({ amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", nbsp:' ' } as Record<string, string>)[name.toLowerCase()] ?? original;
            const point = decimal ? Number(decimal) : Number.parseInt(hexadecimal, 16);
            return point > 31 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : ' ';
        })
        .replace(/<[^>]*>/gu, '').replace(/[\x00-\x1f\x7f]+|\s+/gu, ' ').trim();
}

function source(title: string, link: string, excerpt: string, excerptLimit = 450): WebSource | undefined {
    try {
        const url = new URL(plainText(link));
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port || url.href.length > 2000) return;
        if (!url.hostname.includes('.') || /^\d[\d.]*$/u.test(url.hostname) || /\.(?:local|localhost|internal|lan)$/iu.test(url.hostname)) return;
        title = plainText(title).slice(0, 200);
        if (title) return { title, url:url.href, excerpt:plainText(excerpt).slice(0, excerptLimit) };
    } catch { /* Skip malformed public result links. */ }
}

function anchorAttribute(attributes: string, name: 'class' | 'href'): string | undefined {
    const value = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'iu').exec(attributes);
    return value?.[1] ?? value?.[2];
}

function duckDuckGoResultUrl(href: string): string | undefined {
    const link = URL.parse(plainText(href), duckDuckGoEndpoint);
    if (!link || link.username || link.password || link.port) return;
    const wrapper = link.pathname === '/l/' || link.pathname === '/l';
    if (link.origin === 'https://duckduckgo.com' || link.origin === 'https://html.duckduckgo.com')
        return wrapper ? link.searchParams.get('uddg') ?? undefined : undefined;
    // A redirect-shaped link on another host must never unwrap into a source.
    if (wrapper && link.searchParams.has('uddg')) return;
    return link.href;
}

function duckDuckGoSources(html: string): WebSource[] {
    if (/<(?:form|div)\b[^>]*\b(?:id|class)\s*=\s*["'](?:challenge-form|anomaly-modal)\b/iu.test(html))
        throw new AppError(502, 'WEB_SEARCH_UNAVAILABLE', 'DuckDuckGo richiede una verifica per questa ricerca. Riprova più tardi.');
    const titles: Array<{ url: string; title: string }> = [];
    const excerpts = new Map<string, string>();
    for (const [, attributes, text] of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/giu)) {
        const classes = anchorAttribute(attributes!, 'class')?.split(/\s+/u) ?? [];
        const isTitle = classes.includes('result__a');
        if (!isTitle && !classes.includes('result__snippet')) continue;
        const href = anchorAttribute(attributes!, 'href');
        const url = href && duckDuckGoResultUrl(href);
        if (!url) continue;
        if (isTitle) titles.push({ url, title:text! });
        else excerpts.set(url, text!);
    }
    return titles.flatMap(({ url, title }) => {
        const item = source(title, url, excerpts.get(url) ?? '');
        return item ? [item] : [];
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

function expandedDocumentationExcerpt(content: string): string {
    const body = content.replace(/<(nav|script|style|pre)\b[^>]*>[\s\S]*?<\/\1\s*>/giu, '');
    const technical = /\b(?:architectur\w*|sequenc\w*|finality|transactions?|gas|fees?|validat\w*|data availability|fraud proofs?|consensus|account abstraction|L[12])\b/iu;
    const passages: Array<{ heading: string; text: string; priority: number }> = [];
    let heading = '';
    for (const [, headingText, paragraph] of body.matchAll(/<h[2-6]\b[^>]*>([\s\S]*?)<\/h[2-6]\s*>|<(?:p|li)\b[^>]*>([\s\S]*?)(?=<\/?(?:p|li|h[1-6]|ul|ol|div|table|blockquote|section|nav|hr)\b|$)/giu)) {
        if (headingText !== undefined) {
            heading = plainText(headingText);
            continue;
        }
        const text = plainText(paragraph!);
        if (text.length < 35) continue;
        passages.push({ heading, text, priority: Number(technical.test(text)) + Number(technical.test(heading)) });
    }
    // Keep source order with the technical paragraphs chosen first for the budget.
    const selected = new Set(passages.toSorted((a, b) => b.priority - a.priority).slice(0, 6));
    let lastHeading = '';
    return passages.filter(passage => selected.has(passage)).map(({ heading, text }) => {
        const label = heading && heading !== lastHeading ? heading + ' — ' : '';
        lastHeading = heading;
        return label + text.slice(0, 280);
    }).join(' · ');
}

function documentationExcerpt(html: string, head: string, expanded?: true): string {
    const descriptionTag = [...head.matchAll(/<meta\b[^>]*>/giu)].find(([tag]) =>
        /\b(?:name|property)\s*=\s*["']?(?:description|og:description)\b/iu.test(tag))?.[0];
    const meta = descriptionTag && /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/iu.exec(descriptionTag);
    const description = meta ? plainText(meta[1] ?? meta[2] ?? meta[3] ?? '') : '';

    // Node's generated reference uses role=main and omits many optional </p> tags.
    const article = /<(article|main)\b[^>]*>([\s\S]*?)<\/\1\s*>/iu.exec(html)?.[2];
    const main = /<div\b[^>]*\brole\s*=\s*["']?main\b[^>]*>/iu.exec(html);
    const content = (article ?? (main ? html.slice(main.index + main[0].length) : '')).slice(0, 24_000);
    const firstTable = /<table\b[^>]*>([\s\S]*?)<\/table\s*>/iu.exec(content)?.[1] ?? '';
    const rows = [...firstTable.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/giu)].slice(0, expanded ? 6 : 4)
        .map(([, row]) => [...row!.matchAll(/<(td|th)\b[^>]*>([\s\S]*?)<\/\1\s*>/giu)]
            .map(([, , cell]) => plainText(cell!).slice(0, 100)).join(' | '))
        .filter(Boolean);
    if (expanded) {
        const excerpt = expandedDocumentationExcerpt(content);
        const technicalTable = rows.length >= 2 && /\b(?:stage|property|status|gas|fees?|finality|proof|chain id)\b/iu.test(rows[0]!);
        if (excerpt) return technicalTable ? rows.join(' · ').slice(0, 650) + ' · ' + excerpt : excerpt;
    }
    const paragraphs = [...content.matchAll(/<p\b[^>]*>([\s\S]*?)(?=<\/?(?:p|h[1-6]|ul|ol|div|table|blockquote|section|nav|hr)\b|$)/giu)]
        .map(([, text]) => plainText(text!)).filter(text => text.length >= 30);
    if (rows.length >= 2) return [...rows, description || paragraphs[0]].filter(Boolean).join(' · ');
    if (description) return description;
    if (paragraphs.length) return paragraphs.slice(0, 3).join(' ');
    return [...content.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li\s*>/giu)]
        .slice(0, 12).map(([, text]) => plainText(text!)).filter(Boolean).join(' · ');
}

async function officialDocumentation(topic: string, signal: AbortSignal, expanded?: true): Promise<WebSource[]> {
    const matches = documentationSites.filter(site => site.topic.test(topic));
    if (matches.length !== 1) return [];
    const site = matches[0]!;
    const extra = expanded && 'detailedUrls' in site ? site.detailedUrls : [];
    const urls = [...site.urls, ...extra].slice(0, maximumSources);
    const observed = await Promise.allSettled(urls.map(async url => {
        const response = await fetch(url, { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(3500)]),
            headers: { Accept: 'text/html' } });
        const html = await responseText(response, /^text\/html\b/iu);
        const head = html.split(/<\/head\s*>|<body\b/iu, 1)[0] ?? '';
        const title = /<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/iu.exec(head)?.[1];
        if (!title || !site.title.test(plainText(title))) return;
        return source(title, url, documentationExcerpt(html, head, expanded), expanded ? maximumDetailedExcerpt : undefined);
    }));
    signal.throwIfAborted();
    return observed.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : []);
}

async function providerSources(query: string, lookup: string, token: string | undefined, signal: AbortSignal): Promise<WebSource[]> {
    const endpoint = new URL(token ? 'https://api.search.brave.com/res/v1/web/search' : duckDuckGoEndpoint);
    endpoint.searchParams.set('q', lookup);
    if (token) endpoint.searchParams.set('count', String(maximumSources));
    const response = await fetch(endpoint, { redirect:'error', signal:AbortSignal.any([signal, AbortSignal.timeout(8000)]),
        headers: token ? { Accept:'application/json', 'X-Subscription-Token':token } : { Accept:'text/html' } });
    if (!token && response.status === 202) {
        await response.body?.cancel().catch(() => {});
        throw new AppError(502, 'WEB_SEARCH_UNAVAILABLE', 'DuckDuckGo richiede una verifica per questa ricerca. Riprova più tardi.');
    }
    const raw = await responseText(response, token ? /^application\/json\b/iu : /^text\/html\b/iu);
    const candidates = token ? ((JSON.parse(raw).web?.results ?? []) as Array<{ title?: unknown; url?: unknown; description?: unknown }>).flatMap(item => {
        if (typeof item.title !== 'string' || typeof item.url !== 'string') return [];
        const result = source(item.title, item.url, typeof item.description === 'string' ? item.description : '');
        return result ? [result] : [];
    }) : duckDuckGoSources(raw);
    const seen = new Set<string>();
    return relevantSources(query, candidates).filter(item => {
        if (seen.has(item.url)) return false;
        seen.add(item.url);
        return true;
    }).slice(0, maximumSources);
}

/** Search result URLs are never fetched. Known documentation is checked at fixed publishers. */
export async function searchWeb(query: string, signal: AbortSignal, expandDocumentation?: true): Promise<WebResearch> {
    signal.throwIfAborted();
    const topic = documentationTopic(query);
    const documentation = topic ? await officialDocumentation(topic, signal, expandDocumentation) : [];
    const documentationResult = () => ({provider:'Documentation' as const, observedAt:now(), query, sources:documentation});
    if (documentation.some(item => item.excerpt)) return documentationResult();

    const { token, provider } = searchConfiguration();
    try {
        const lookup = topic ? `${topic} documentation${expandDocumentation ? ' technical guide' : ''}` : query;
        let sources = await providerSources(query, lookup, token, signal);
        // A valid but empty results page often comes from a long question.
        // Retry once with keywords from the same authorized turn.
        if (!sources.length) {
            const keywords = searchKeywords(topic ?? query).slice(0, 5);
            const shorter = keywords.concat(topic ? ['documentation'] : []).join(' ');
            if (keywords.length && terms(shorter).length < terms(lookup).length)
                sources = await providerSources(query, shorter, token, signal);
        }
        if (!sources.length) throw new AppError(404, 'WEB_SEARCH_EMPTY', 'La ricerca web non ha restituito fonti pertinenti. Prova con una domanda più specifica.');
        return { provider, observedAt: now(), query, sources };
    } catch (error) {
        signal.throwIfAborted();
        if (documentation.length) return documentationResult();
        if (error instanceof AppError) throw error;
        throw new AppError(502, 'WEB_SEARCH_UNAVAILABLE', 'Il servizio di ricerca web non ha risposto. Riprova tra poco.');
    }
}
