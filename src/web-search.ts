import { documentationTopic, githubRepository, githubSearchTopic, type WebResearch, type WebSource } from './shared/web-research.ts';
import { publicWebUrl } from './shared/web-source.ts';
import { publicDocumentTransport, publicDocumentUrl } from './public-web-fetch.ts';
import { AppError, now } from './util.ts';

const maximumResponseBytes = 256 * 1024;
const maximumSources = 5;
const maximumDetailedExcerpt = 1400;
const duckDuckGoEndpoint = 'https://html.duckduckgo.com/html/';
const commonWords = new Set(`about also and any are but can could does for from get how into its look most new now only our please search should some tell than that the their them then these this through use using was web were what when where which who why will with would you your
agli anche cerca cercami che come con dai dal dalla dalle dei del della delle degli dici fammi fare gli hai loro nel nella nelle non per puoi qua quale quali quando quanto qui ricerca riesci senza sono stata stato sul sulla sulle sugli suoi tra una uno voglio
doc docs documentazione documentation manual manuale official ufficiale ufficiali reference online link links fonti sources pubbliche public modo informazioni maggiori ulteriori sapere details information whether include`.split(/\s+/u));

// Known publisher shortcuts supplement the general reader for observed public sources.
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
    const url = publicWebUrl(plainText(link));
    title = plainText(title).slice(0, 200);
    if (url && title) return { title, url:url.href, excerpt:plainText(excerpt).slice(0, excerptLimit) };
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

async function publicGitHub(endpoint: URL, signal: AbortSignal): Promise<Response> {
    return (await publicDocumentTransport.fetch(endpoint, signal, {accept:'application/vnd.github+json'})).response;
}

async function repositoryReadme(repository: string, signal: AbortSignal): Promise<WebSource> {
    const response = await publicGitHub(new URL(`https://api.github.com/repos/${repository}/readme`), signal);
    if (response.status === 404) {
        await response.body?.cancel();
        throw new AppError(404, 'WEB_SEARCH_EMPTY', 'README pubblico non trovato su GitHub.');
    }
    const record = JSON.parse(await responseText(response, /^application\/json\b/iu));
    if (record.encoding !== 'base64' || typeof record.content !== 'string') throw new Error('Invalid public README');
    const markdown = Buffer.from(record.content, 'base64').toString('utf8');
    const prose = markdown.replace(/\[!\[[^\n]*?\]\([^\n]*?\)\]\([^\n]*?\)|!\[[^\n]*?\]\([^\n]*?\)/gu, '')
        .replace(/\[([^\]\n]+)\]\([^\s)]+\)/gu, '$1');
    const item = source(`${repository} · README`, `https://github.com/${repository}#readme`, prose, maximumDetailedExcerpt);
    if (!item?.excerpt) throw new AppError(404, 'WEB_SEARCH_EMPTY', 'Il README pubblico non contiene testo leggibile.');
    return { ...item, retrieval:'page' };
}

async function searchRepositories(topic: string, signal: AbortSignal): Promise<WebSource[]> {
    const endpoint = new URL('https://api.github.com/search/repositories');
    endpoint.searchParams.set('q', topic);
    endpoint.searchParams.set('per_page', String(maximumSources));
    const response = await publicGitHub(endpoint, signal);
    const data = JSON.parse(await responseText(response, /^application\/json\b/iu));
    if (!Array.isArray(data.items)) throw new Error('Invalid repository search');
    return data.items.slice(0, maximumSources).flatMap((record: {full_name?: unknown; private?: unknown; description?: unknown} | null) => {
        if (typeof record?.full_name !== 'string' || record.private !== false) return [];
        const url = `https://github.com/${record.full_name}`;
        if (!githubRepository(url)) return [];
        const item = source(record.full_name, url, typeof record.description === 'string' ? record.description : '');
        return item ? [item] : [];
    });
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
    const body = /<body\b[^>]*>([\s\S]*?)<\/body\s*>/iu.exec(html)?.[1] ?? html.replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/giu, '');
    const content = (article ?? (main ? html.slice(main.index + main[0].length) : body))
        .replace(/<(script|style|noscript|nav|header|footer)\b[^>]*>[\s\S]*?<\/\1\s*>/giu, '').slice(0, 24_000);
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
    if (rows.length >= 2) return [...rows, expanded ? paragraphs[0] : description || paragraphs[0]].filter(Boolean).join(' · ');
    if (!expanded && description) return description;
    if (paragraphs.length) return paragraphs.slice(0, 3).join(' ');
    return [...content.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li\s*>/giu)]
        .slice(0, 12).map(([, text]) => plainText(text!)).filter(Boolean).join(' · ');
}

const publisherTitles = new Map<string, RegExp>();
for (const site of documentationSites) {
    for (const url of site.urls) publisherTitles.set(url, site.title);
    if ('detailedUrls' in site) for (const url of site.detailedUrls) publisherTitles.set(url, site.title);
}

async function publisherPage(url: string, signal: AbortSignal, expanded?: true): Promise<WebSource | undefined> {
    const publisher = publisherTitles.get(url);
    if (!publisher) return;
    return documentPage(url, signal, expanded, publisher);
}

async function documentPage(url: string, signal: AbortSignal, expanded?: true, publisher?: RegExp): Promise<WebSource | undefined> {
    const received = await publicDocumentTransport.fetch(url, signal), response = received.response;
    const type = response.headers.get('content-type') ?? '';
    if (/^text\/(?:plain|markdown)\b/iu.test(type)) {
        const text = await responseText(response, /^text\/(?:plain|markdown)\b/iu);
        const parsed = new URL(received.url);
        const item = source(parsed.hostname + parsed.pathname, received.url, text, maximumDetailedExcerpt);
        return item?.excerpt ? {...item, retrieval:'page'} : undefined;
    }
    const html = await responseText(response, /^(?:text\/html|application\/xhtml\+xml)\b/iu);
    const head = html.split(/<\/head\s*>|<body\b/iu, 1)[0] ?? '';
    const title = /<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/iu.exec(head)?.[1];
    if (publisher && (!title || !publisher.test(plainText(title)))) return;
    const item = source(title ?? new URL(received.url).hostname, received.url, documentationExcerpt(html, head, expanded), expanded ? maximumDetailedExcerpt : undefined);
    return item?.excerpt ? { ...item, retrieval:'page' } : undefined;
}

// A section reference identifies the same document. Only the exact registered
// URL goes on the wire, never the received link or its fragment.
function publisherUrl(reference: string): string | undefined {
    const url = reference.split('#', 1)[0]!;
    return publisherTitles.has(url) ? url : undefined;
}

/** GitHub's README citation is also an exact reference to the repository root. */
function repositorySource(url: string): string | undefined {
    return githubRepository(url.replace(/#readme$/u,''));
}

export function canOpenWebSource(url: string): boolean {
    return publicDocumentUrl(url) !== undefined;
}

export async function openWebSource(url: string, signal: AbortSignal): Promise<WebSource> {
    signal.throwIfAborted();
    const repository = repositorySource(url);
    const publisher = publisherUrl(url);
    const publicUrl = publicDocumentUrl(url);
    if (!publicUrl)
        throw new AppError(403, 'WEB_SOURCE_UNSUPPORTED', 'Questo indirizzo non è abilitato alla lettura diretta.');
    try {
        const page = repository ? await repositoryReadme(repository, signal) : publisher ? await publisherPage(publisher, signal, true) : await documentPage(publicUrl.href, signal, true);
        signal.throwIfAborted();
        if (!page?.excerpt) throw new AppError(404, 'WEB_SOURCE_EMPTY', 'La fonte non ha restituito un estratto leggibile.');
        return page;
    } catch (error) {
        signal.throwIfAborted();
        if (error instanceof AppError) throw error;
        throw new AppError(502, 'WEB_SOURCE_UNAVAILABLE', 'Lettura della fonte pubblica non riuscita.');
    }
}

async function officialDocumentation(topic: string, signal: AbortSignal, expanded?: true, references: readonly WebSource[] = []): Promise<WebSource[]> {
    const knownUrls = new Set(references.map(item => publisherUrl(item.url)).filter(Boolean));
    let matches = documentationSites.filter(site => site.topic.test(topic));
    if (!matches.length && expanded && knownUrls.size)
        matches = documentationSites.filter(site => [...site.urls, ...('detailedUrls' in site ? site.detailedUrls : [])].some(url => knownUrls.has(url)));
    if (matches.length !== 1) return [];
    const site = matches[0]!;
    const extra = expanded && 'detailedUrls' in site ? site.detailedUrls : [];
    const urls = [...site.urls, ...extra].slice(0, maximumSources);
    const observed = await Promise.allSettled(urls.map(url => publisherPage(url, signal, expanded)));
    signal.throwIfAborted();
    return observed.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : []);
}

async function readSearchSources(sources: readonly WebSource[], signal: AbortSignal): Promise<WebSource[]> {
    const urls = [...new Set(sources.map(item => publisherUrl(item.url) ?? item.url).filter(canOpenWebSource))].slice(0, maximumSources);
    const pages = await Promise.allSettled(urls.map(url => openWebSource(url, signal)));
    signal.throwIfAborted();
    return pages.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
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

/** Queries go only to public indexes; page reads use observed sources and a pinned public-only transport. */
export async function searchWeb(query: string, signal: AbortSignal, expandDocumentation?: true, references: readonly WebSource[] = []): Promise<WebResearch> {
    signal.throwIfAborted();
    const repository = githubRepository(query);
    const githubTopic = githubSearchTopic(query);
    if (repository || githubTopic) {
        try {
            let sources = repository ? [await repositoryReadme(repository, signal)] : await searchRepositories(githubTopic!, signal);
            if (expandDocumentation && !repository) sources = await readSearchSources(sources, signal);
            signal.throwIfAborted();
            if (sources.length) return {provider: 'GitHub', query, observedAt: now(), sources};
        } catch (error) {
            signal.throwIfAborted();
            if (repository) {
                if (error instanceof AppError) throw error;
                throw new AppError(502, 'WEB_SEARCH_UNAVAILABLE', 'Lettura del README pubblico su GitHub non riuscita.');
            }
            // Public repository discovery can also use the configured web index.
        }
    }
    const topic = documentationTopic(query);
    const documentation = topic || expandDocumentation ? await officialDocumentation(topic ?? query, signal, expandDocumentation, references) : [];
    const documentationResult = () => ({provider:'Documentation' as const, observedAt:now(), query, sources:documentation});
    if (documentation.some(item => item.excerpt)) return documentationResult();
    if (expandDocumentation) {
        const pages = await readSearchSources(references, signal);
        if (pages.length) return {provider:pages.every(item=>repositorySource(item.url)) ? 'GitHub' : 'Documentation', query, observedAt:now(), sources:pages};
    }

    const { token, provider } = searchConfiguration();
    try {
        const lookup = topic ? `${topic} documentation${expandDocumentation ? ' technical guide' : ''}` : query;
        const searchIndex = async (term: string) => {
            const sources = await providerSources(githubTopic ?? query, term, token, signal);
            return githubTopic ? sources.filter(item => githubRepository(item.url)) : sources;
        };
        let sources = await searchIndex(lookup);
        // A valid but empty results page often comes from a long question.
        // Retry once with keywords from the same authorized turn.
        if (!sources.length) {
            const keywords = searchKeywords(githubTopic ?? topic ?? query).slice(0, 5);
            const shorter = (githubTopic ? 'site:github.com ' : '') + keywords.concat(topic ? ['documentation'] : []).join(' ');
            if (keywords.length && terms(shorter).length < terms(lookup).length)
                sources = await searchIndex(shorter);
        }
        if (!sources.length) throw new AppError(404, 'WEB_SEARCH_EMPTY', 'La ricerca web non ha restituito fonti pertinenti. Prova con una domanda più specifica.');
        if (expandDocumentation) {
            const pages = await readSearchSources(sources, signal);
            if (!pages.length) throw new AppError(502, 'WEB_SEARCH_PAGE_UNAVAILABLE', 'Ho trovato risultati di ricerca, ma non sono riuscito ad aprire le pagine della documentazione.');
            return { provider, observedAt:now(), query, sources:pages };
        }
        return { provider, observedAt: now(), query, sources };
    } catch (error) {
        signal.throwIfAborted();
        if (documentation.length) return documentationResult();
        if (error instanceof AppError) throw error;
        throw new AppError(502, 'WEB_SEARCH_UNAVAILABLE', 'Il servizio di ricerca web non ha risposto. Riprova tra poco.');
    }
}
