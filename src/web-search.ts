import { githubRepository, githubSearchTopic, type WebResearch, type WebSource } from './shared/web-research.ts';
import { publicWebUrl } from './shared/web-source.ts';
import { publicDocumentTransport, publicDocumentUrl, publicDocumentBytes } from './public-web-fetch.ts';
import { createHash } from 'node:crypto';
import { extractAttachmentDocument } from './attachment-documents.ts';
import { publicDocumentBrowser } from './web-browser.ts';
import { AppError, now } from './util.ts';
import { htmlDocument, textDocument, type DocumentReadOptions } from './web-document.ts';

const maximumResponseBytes = 256 * 1024;
const maximumHtmlBytes = 2 * 1024 * 1024;
// Search indexes and untargeted prose keep their smaller budget. A targeted
// read can scan a larger file but still only returns one 12 KiB window.
const maximumTextScanBytes = 4 * 1024 * 1024;
const maximumSources = 5;
const duckDuckGoEndpoint = 'https://html.duckduckgo.com/html/';
const commonWords = new Set(`about also and any are but can could does for from get how into its look most new now only our please search should some tell than that the their them then these this through use using was web were what when where which who why will with would you your
agli anche cerca cercami che come con dai dal dalla dalle dei del della delle degli dici fammi fare gli hai loro nel nella nelle non per puoi qua quale quali quando quanto qui ricerca riesci senza sono stata stato sul sulla sulle sugli suoi tra una uno voglio
doc docs documentazione documentation manual manuale official ufficiale ufficiali reference online link links fonti sources pubbliche public modo informazioni maggiori ulteriori sapere details information whether include`.split(/\s+/u));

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

async function repositoryReadme(repository: string, signal: AbortSignal, options: DocumentReadOptions = {}): Promise<WebSource> {
    const response = await publicGitHub(new URL(`https://api.github.com/repos/${repository}/readme`), signal);
    if (response.status === 404) {
        await response.body?.cancel();
        throw new AppError(404, 'WEB_SEARCH_EMPTY', 'README pubblico non trovato su GitHub.');
    }
    const record = JSON.parse(await responseText(response, /^application\/json\b/iu));
    if (record.encoding !== 'base64' || typeof record.content !== 'string') throw new Error('Invalid public README');
    const markdown = Buffer.from(record.content, 'base64').toString('utf8');
    const url = `https://github.com/${repository}#readme`;
    const document = textDocument(markdown,url,options);
    if (!document.excerpt) throw new AppError(404, 'WEB_SEARCH_EMPTY', 'Il README pubblico non contiene testo leggibile.');
    return {title:`${repository} · README`,url,...document,retrieval:'page'};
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

async function documentPage(url: string, signal: AbortSignal, options: DocumentReadOptions): Promise<WebSource | undefined> {
    const hash=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
    const renderedPage=async()=>{
        const rendered=await publicDocumentBrowser.render(url,signal);
        const selection=new URL(rendered.url);selection.hash=new URL(url).hash;
        const extracted=htmlDocument(rendered.html,selection.href,options);
        return extracted.excerpt?{url:rendered.url,...extracted,retrieval:'page' as const,
            document:{method:'javascript' as const,contentSha256:rendered.documentSha256,
                extractedSha256:hash(extracted.excerpt),bytes:rendered.bytes,requests:rendered.requests,
                blockedRequests:rendered.blockedRequests,settled:rendered.settled}}:undefined;
    };
    if(options.render==='javascript')return renderedPage();
    const requestUrl=new URL(url),fragment=requestUrl.hash;
    requestUrl.hash='';
    const received = await publicDocumentTransport.fetch(requestUrl.href, signal,{accept:'text/html, application/xhtml+xml, application/pdf, text/plain;q=0.8, text/markdown;q=0.8'}), response = received.response;
    const type = response.headers.get('content-type') ?? '';
    const selection = new URL(received.url);
    selection.hash = fragment;
    if(/^application\/pdf\b/iu.test(type)){
        if(!response.ok){await response.body?.cancel().catch(()=>{});throw new AppError(502,'WEB_SOURCE_UNAVAILABLE','Il documento PDF non è disponibile.');}
        const original=await publicDocumentBytes(response,5*1024*1024,signal);
        let text:string;
        try{text=await extractAttachmentDocument(original,'pdf',signal);}catch(error){
            signal.throwIfAborted();
            throw new AppError(error instanceof AppError?error.status:502,'WEB_SOURCE_PDF','Il PDF non è leggibile entro i limiti del convertitore isolato.');
        }
        const extracted=textDocument(text,selection.href,options);
        return extracted.excerpt?{title:selection.hostname+selection.pathname,url:received.url,...extracted,retrieval:'page',
            document:{method:'pdf',contentSha256:hash(original),extractedSha256:hash(extracted.excerpt),bytes:original.length}}:undefined;
    }
    const plain = /^text\/(?:plain|markdown|x-python|x-script\.python)\s*(?:;|$)/iu.test(type);
    if(!response.ok||!plain&&!/^(?:text\/html|application\/xhtml\+xml)\b/iu.test(type)){
        await response.body?.cancel().catch(()=>{});throw new AppError(502,'WEB_SOURCE_UNAVAILABLE','La fonte non ha restituito un documento leggibile.');
    }
    if (plain) {
        const code = /^text\/x-/iu.test(type) || /\.(?:pyi?|[cm]?[jt]sx?|rs|go|java|cpp|hpp|[ch]|cs|rb|sh|gd)$/iu.test(selection.pathname);
        const targeted = code || options.startLine !== undefined || options.query?.trim();
        const original = await publicDocumentBytes(response,targeted ? maximumTextScanBytes : maximumResponseBytes,signal);
        const document = textDocument(original.toString('utf8'),selection.href,options,code);
        return document.excerpt ? {title:selection.hostname+selection.pathname,url:received.url,...document,retrieval:'page',
            document:{method:'static',contentSha256:hash(original),extractedSha256:hash(document.excerpt),bytes:original.length}} : undefined;
    }
    const original=await publicDocumentBytes(response,maximumHtmlBytes,signal),html=original.toString('utf8');
    const document = htmlDocument(html,selection.href,options);
    // Sparse HTML shells are rendered automatically. An explicit JavaScript read
    // is also available when meaningful server-rendered text coexists with an app.
    if(options.render!=='static'&&!document.excerpt&&/<script\b/iu.test(html))return renderedPage();
    return document.excerpt ? {url:received.url,...document,retrieval:'page',
        document:{method:'static',contentSha256:hash(original),extractedSha256:hash(document.excerpt),bytes:original.length}} : undefined;
}

/** GitHub's README citation is also an exact reference to the repository root. */
function repositorySource(url: string): string | undefined {
    return githubRepository(url.replace(/#readme$/u,''));
}

export function canOpenWebSource(url: string): boolean {
    return publicDocumentUrl(url) !== undefined;
}

export async function openWebSource(url: string, signal: AbortSignal, options: DocumentReadOptions = {}): Promise<WebSource> {
    signal.throwIfAborted();
    const repository = repositorySource(url), publicUrl = publicDocumentUrl(url);
    if (!publicUrl) throw new AppError(403, 'WEB_SOURCE_UNSUPPORTED', 'Questo indirizzo non è abilitato alla lettura diretta.');
    if (options.startLine !== undefined && (!Number.isSafeInteger(options.startLine) || options.startLine < 1))
        throw new AppError(400,'WEB_SOURCE_RANGE','Indica una riga iniziale positiva.');
    if(options.render!==undefined&&!['auto','static','javascript'].includes(options.render))throw new AppError(400,'WEB_SOURCE_RENDER','Modalità di consultazione non valida.');
    publicUrl.hash = new URL(url).hash;
    try {
        const page = repository&&options.render!=='javascript' ? await repositoryReadme(repository, signal,options) : await documentPage(publicUrl.href, signal,options);
        signal.throwIfAborted();
        if (!page?.excerpt) throw new AppError(404, 'WEB_SOURCE_EMPTY', 'La fonte non ha restituito testo leggibile nella finestra richiesta.');
        return page;
    } catch (error) {
        signal.throwIfAborted();
        if (error instanceof AppError) throw error;
        throw new AppError(502, 'WEB_SOURCE_UNAVAILABLE', 'Lettura della fonte pubblica non riuscita.');
    }
}

async function readSearchSources(sources: readonly WebSource[], signal: AbortSignal, query: string): Promise<WebSource[]> {
    const urls = [...new Set(sources.map(item => item.url).filter(canOpenWebSource))].slice(0, maximumSources);
    const pages = await Promise.allSettled(urls.map(url => openWebSource(url, signal,{query})));
    signal.throwIfAborted();
    return pages.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
}

function relevantReferences(query: string, references: readonly WebSource[]): WebSource[] {
    const keywords = searchKeywords(query);
    if (!keywords.length) return [];
    return references.filter(item=>{
        const observed = new Set(terms(item.title+' '+item.url+' '+item.excerpt));
        return keywords.every(word=>observed.has(word));
    });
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
    const repository = githubRepository(query), githubTopic = githubSearchTopic(query);
    if (repository) return {provider:'GitHub',query,observedAt:now(),sources:[await repositoryReadme(repository,signal)]};
    const direct = publicDocumentUrl(query.trim());
    if (direct) return {provider:'Documentation',query,observedAt:now(),sources:[await openWebSource(query.trim(),signal)]};
    if (githubTopic) {
        try {
            let sources = await searchRepositories(githubTopic,signal);
            if (expandDocumentation) sources = await readSearchSources(sources,signal,githubTopic);
            if (sources.length) return {provider:'GitHub',query,observedAt:now(),sources};
        } catch { signal.throwIfAborted(); }
    }
    const {token,provider} = searchConfiguration();
    try {
        const searchIndex = async (term:string)=>{
            const sources=await providerSources(githubTopic??query,term,token,signal);
            return githubTopic?sources.filter(item=>githubRepository(item.url)):sources;
        };
        // Preserve the authorized topic, symbols, versions and qualifiers. A
        // known publisher never substitutes an unrelated homepage for the query.
        let sources=await searchIndex(query);
        if(!sources.length){
            const keywords=searchKeywords(githubTopic??query);
            const shorter=(githubTopic?'site:github.com ':'')+keywords.join(' ');
            if(keywords.length&&terms(shorter).length<terms(query).length)sources=await searchIndex(shorter);
        }
        if(!sources.length)throw new AppError(404,'WEB_SEARCH_EMPTY','La ricerca web non ha restituito fonti pertinenti. Prova con una domanda più specifica.');
        if(expandDocumentation){
            const pages=await readSearchSources(sources,signal,query);
            if(!pages.length)throw new AppError(502,'WEB_SEARCH_PAGE_UNAVAILABLE','Ho trovato risultati di ricerca, ma non sono riuscito ad aprire le pagine della documentazione.');
            return {provider,query,observedAt:now(),sources:pages};
        }
        return {provider,query,observedAt:now(),sources};
    } catch(error) {
        signal.throwIfAborted();
        // Prior receipts may help only when every meaningful query term is
        // represented. Their origin and the failed index stay explicit.
        const relevant=relevantReferences(query,references);
        if(expandDocumentation&&relevant.length){
            const pages=relevantReferences(query,await readSearchSources(relevant,signal,query));
            if(pages.length)return {provider:'Documentation',query,observedAt:now(),sources:pages,
                summary:'Indice di ricerca non disponibile o senza risultati pertinenti; lette nuovamente fonti già osservate e attinenti alla query.'};
        }
        if(error instanceof AppError)throw error;
        throw new AppError(502,'WEB_SEARCH_UNAVAILABLE','Il servizio di ricerca web non ha risposto. Riprova tra poco.');
    }
}
