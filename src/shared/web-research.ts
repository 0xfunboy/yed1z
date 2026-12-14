import type { ChatMessage } from '../contracts.ts';
import { splitRequestSteps } from './request-steps.ts';
import { publicWebUrl } from './web-source.ts';

export interface WebSource {
    title: string;
    url: string;
    excerpt: string;
    /** A page read was observed. Search listings and model-supplied links omit this field. */
    retrieval?: 'page';
    /** Public links actually observed in the fetched document; never fetched implicitly. */
    links?: Array<{title:string;url:string}>;
    /** One bounded window of extracted document lines, not complete-page coverage. */
    readWindow?: {startLine:number;endLine:number;totalLines:number;truncated:boolean;nextLine?:number};
    /** Observed retrieval method and byte provenance, never inferred from a URL. */
    document?: {method:'static'|'pdf'|'javascript';contentSha256:string;extractedSha256:string;bytes:number;requests?:number;blockedRequests?:number;settled?:boolean};
}

export interface WebResearch {
    provider: 'Bing' | 'Brave' | 'DuckDuckGo' | 'Documentation' | 'GitHub' | 'Codex' | 'Claude Code' | 'Antigravity';
    observedAt: string;
    query?: string;
    evidenceId?: string;
    sources: WebSource[];
    /** Public synthesis of an observed native lookup, when the runtime supplies it. */
    summary?: string;
}

export function isNativeWebProvider(provider: WebResearch['provider']): boolean {
    return provider === 'Codex' || provider === 'Claude Code' || provider === 'Antigravity';
}

export const webSearchQueryLimit = 240;
/** An explicit no-web instruction removes the outbound capability for the turn. */
export function permitsWebResearch(text: string): boolean {
    return !noWeb.test(text.normalize('NFKC').replace(/\s+/gu,' '));
}

/** Model-selected public keywords, never a concatenated workspace or transcript. */
export function publicToolResearchQuery(input: string): string | undefined {
    const query = input.normalize('NFKC').trim();
    if (!query || query.length > webSearchQueryLimit || /[\r\n\x00-\x1f]/u.test(query) ||
        namesLocalScope(query) || noWeb.test(query) ||
        /\b(?:sk-[a-zA-Z0-9_-]{12,}|ghp_[a-zA-Z0-9]+|github_pat_[a-zA-Z0-9_]+)|-----BEGIN [^-]+PRIVATE KEY-----/u.test(query)) return;
    if (githubRepository(query)) return query;
    if (privateRepositoryTopic.test(query) || /\b[^\s@]+@[^\s@]+\.[^\s@]+\b/u.test(query)) return;
    return query;
}
export type WebSearchHistory = readonly (Pick<ChatMessage, 'role' | 'status' | 'webResearch'> & Partial<Pick<ChatMessage, 'text'>>)[];
export interface WebSearchRequest {
    query: string;
    expandDocumentation?: true;
}

const leadIn = /^(?:(?:ciao|salve|hello|hi)[,!:.]\s*)?(?:(?:per favore|per piacere|please)[, ]+)?(?:(?:mi\s+)?(?:potresti|puoi|riesci a|can you|could you|would you)\s+)?(?:(?:per favore|per piacere|please)[, ]+)?(?:mi\s+)?/iu;
const lookupPrefix = /^(?:cerc(?:a|ami|are|hi)|trov(?:a|ami|are|i)|recuper(?:a|ami|are|i)|raccogli(?:mi|ere)?|verific(?:a|ami|are|hi)|controll(?:a|ami|are|i)|consult(?:a|are|i)|(?:fai|fare|fammi|esegui|eseguire)\s+(?:(?:una|qualche)\s+)?(?:ricerca|ricerche)|search(?: for)?|find|look up|check|verify|retrieve|gather|collect)\s+/iu;
const online = '(?:online|sul web|nel web|su web|via web|su interne[tr]|in interne[tr]|in rete|sulla rete|on the web|on the internet|the web|the internet|(?:su|on) (?:google|bing|duckduckgo))';
const onlinePrefix = new RegExp(`^${online}\\b[\\s:–—,-]*(?:(?:su|sul|sulla|sui|sulle|per|di|riguardo(?:\\s+(?:a|al|alla))?|about|for|on)\\s+)?`, 'iu');
const onlineSuffix = new RegExp(`\\s+${online}$`, 'iu');
const browserLead = new RegExp(`^(?:(?:vai|naviga|go)\\s+${online}\\s+(?:e(?: poi)?|and(?: then)?)|(?:usa|utilizza|use)\\s+(?:il web|internet|the web|the internet)\\s+(?:per|to))\\s+`, 'iu');
const explicitWebSearch = /^(?:(?:fai|fare|fammi|esegui|eseguire)\s+(?:(?:una|qualche)\s+)?(?:ricerca|ricerche)\s+web|(?:do\s+(?:a\s+)?)?web search)\b[\s:–—,-]*(?:(?:su|sul|sulla|sui|sulle|per|di|riguardo(?:\s+(?:a|al|alla))?|about|for|on)\s+)?/iu;
const trailingLookup = new RegExp(`[.!?;,:]\\s*(?:(?:e|poi|and|then)\\s+)?(?:cerc(?:a|alo|ala)|verific(?:a|alo|ala)|controll(?:a|alo|ala)|look (?:it )?up|check|verify)\\s+${online}[.!?]*$`, 'iu');
const documentation = '(?:docs?|documentazione|documentation|manuale|manual|reference)';
const browseDocs = new RegExp(
    `^(?:sfoglia(?:re)?|apri(?:re)?|leggi|leggere|consulta(?:re)?|esplora(?:re)?|approfondisci|approfondire|browse(?: through)?|open|read|explore|go through|dig into)\\s+(?:(?:la|le|il|sua|sue|loro|questa|queste|quella|quelle|the|its|their|these|those|official|technical)\\s+)*${documentation}\\b(?:\\s+(?:ufficial[ei]|tecni(?:c[oa]|che|ci)|online|in dettaglio|in detail)\\b)*`,
    'iu',
);
const browsePurpose = /(?:[,.!?;:]\s+|\s+(?:e(?:\s+poi)?|and(?:\s+then)?|to|in order to|so (?:that )?(?:I|we|you) can|per(?=\s+\p{L}+(?:are|ere|ire)\b))\s+)/iu;
const namedDocumentation = /^(?:di|del|della|per|for|of|on)\s+([\p{L}\p{N}][\p{L}\p{N}.+_-]*(?:\s+[\p{L}\p{N}][\p{L}\p{N}.+_-]*){0,5})$/iu;
const privateDocumentation = /\b(?:privat[aeio]?|intern[aeio]|internal|local[ei]?|nostr[oaie]|mi[oaie]|my|our|allegat[oaie]|incollat[oaie]|attached|pasted|password|token|secret|api[_ -]?key)\b/iu;
const documentationPrefix = new RegExp(`^(?:(?:la|le|il|the)\\s+)?(?:(?:ufficiale|official)\\s+)?${documentation}(?:\\s+(?:ufficiale|official|online))*\\s+(?:(?:di|del|della|per|for|of|on)\\s+)?`, 'iu');
const documentationSuffix = new RegExp(`\\s+(?:(?:ufficiale|official)\\s+)?${documentation}$`, 'iu');
const publicSources = /^(?:(?:il|i|la|le|the|an?|un(?:a)?)\s+)?(?:link ufficial[ei]|official links?|fonti pubbliche|public sources|fonti ufficiali|official sources)\b/iu;
const publicRepository = /^(?:(?:il|i|un|the|an?)\s+)?(?:(?:repo|repos|repository)\s+(?:ufficial[ei]|pubblic[oi])|(?:official|public)\s+(?:repos?|repositor(?:y|ies)))\b/iu;
const githubLookup = /^(?:(?:su|on)\s+GitHub\s+(?:(?:for|per)\s+)?|GitHub\s+for\s+)/iu;
const readRepository = /^(?:leggi|apri|consulta|analizza|ispeziona|read|open|inspect|review)\s+(?:(?:il|the)\s+)?(?:(?:repo(?:sitory)?|readme)\s+(?:(?:di|of|at)\s+)?)?/iu;
const githubAddress = /\bgithub\.com\b/iu;
const repositoryReference = /\bgithub\.com\b|\b(?:su|on|search|find)\s+github\b|\bgithub\s+for\b|\b(?:repo|repos|repository)\s+(?:pubblic[oi]|ufficial[ei])\b|\b(?:public|official)\s+(?:repos?|repositor(?:y|ies))\b/iu;
const privateRepositoryTopic = /(?:^|\s)(?:~?\/|\.\.?\/|[a-z]:[\\/])|[a-z][a-z\d+.-]*:\/\/|(?:api[_-]?key|token|password|secret|authorization)\s*[:=]/iu;

/** Match only a public repository root; the capture is safe to use on the fixed GitHub API origin. */
export function githubRepository(query: string): string | undefined {
    return /^https:\/\/github\.com\/([a-z0-9][a-z0-9-]{0,38}\/(?!\.{1,2}\/?$)[a-z0-9_.-]{1,100})\/?$/iu.exec(query)?.[1];
}

export function githubSearchTopic(query: string): string | undefined {
    return /^site:github\.com\s+([\s\S]+)$/u.exec(query)?.[1];
}
const documentationQuestionLead = /^(?:qual\s+[èe]\s+(?:(?:il\s+)?(?:sito|link|url)\s+(?:dell['’]|(?:della|del|per)\s+))?|(?:dov['’]è|dove\s+(?:trovo|posso\s+trovare)|where\s+(?:is|can i find))\s+)/iu;
const currentPublicTopic = /^(?:(?:le|la|il|i|the)\s+)?(?:(?:ultim[aei]|latest|recent)\s+(?:notizi[ae]|news|release|version[ei]?|annunci|announcements?)|(?:notizie|news|prezzi|prices|meteo|weather)\s+(?:su|di|per|a|del|delle|for|in|about|of))\b/iu;
const publicQuestion = /^(?:dove (?:si trova(?:no)?|si può comprare)|quando (?:esce|è uscito|si tiene)|where (?:is|are)|when (?:is|was|will))\s+/iu;
const localScope = /\b(?:(?:nel|nello|nella|nei|nelle)\s+(?:(?:mio|nostro|questa|questo)\s+)?(?:repo(?:sitory)?|workspace|progetto|cartell[ae]|file|codice)|(?:in|from|inside)\s+(?:(?:the|my|our|this)\s+)?(?:repo(?:sitory)?|workspace|project|folder|files|codebase)|(?:in questa|in this)\s+chat|localmente|locally)\b/iu;
const privateScope = /\b(?:mio|mia|nostr[oaie]|my|our)\s+(?:repo(?:sitory)?|workspace|progetto|project|cartell[ae]|folders?|director(?:y|ies)|file(?:s)?|codice|codebase|server|computer)\b/iu;
const continuation = /^(?:(?:e|and)(?:\s+(?:poi|then))?|ora|adesso|now)\s+/iu;
const purpose = /\s+(?:perch[eé]|since i|because|so (?:that )?i can)\s+/iu;
const noWeb = /\b(?:senza (?:usare )?(?:il web|internet|cercare online|ricerca web)|non (?:usare (?:il web|internet)|cercare (?:online|sul web|su github))|without (?:(?:using|searching) )?(?:the web|(?:the )?internet|online)|(?:do not|don['’]t) (?:use|search) (?:the web|(?:the )?internet|github|online))\b/iu;
const information = /^(?:(?:tutt[ei] |all )?(?:le|i|la|the) |all )?(?:info(?:rmazioni|rmation)?|dettagli(?: tecnici)?|(?:technical )?details|parametri(?: tecnici)?|(?:specifiche|specifications)|docs?|documentazione|documentation)\s+/iu;
const relatedSubject = /^(?:(?:del|della|delle|dei|sul|sulla|sulle|sui|su (?:quest[oaie]|quell[oaie]))|(?:about|for|of|on) (?:this|that|the))\s+([\p{L}\p{N}.-]+(?:\s+[\p{L}\p{N}.-]+)?)$/iu;
const pronoun = /^(?:su (?:quest[oa]|quell[oa])|(?:about|for|of|on) (?:this|that|it))$/iu;
const documentationBasis = new RegExp(
    `\\s+(?:usando|utilizzando|consultando|in base|basandoti|secondo|con|dalla|using|based on|according to|from)\\s+(?:(?:la|le|il|sua|sue|a|alla|alle|su|sulla|sulle|the|its|their)\\s+)*(?:(?:ufficiale|ufficiali|official)\\s+)?${documentation}(?:\\s+(?:ufficiale|ufficiali|official|online))?[.!?]*$`,
    'iu',
);
const documentationExplanation = /^(?:approfondisci|spieg(?:a|ami|hi)|descriv(?:i|imi)|illustr(?:a|ami)|analizz(?:a|ami)|dig into|go deeper into|explain|describe|tell me more about)\s+(?:(?:come funziona(?:no)?|how)\s+)?/iu;
const subjectWords = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const referenceWords = new Set(['il', 'lo', 'la', 'i', 'gli', 'le', 'questo', 'questa', 'quello', 'quella', 'the', 'this', 'that', 'it', 'works', 'operates']);

function namesLocalScope(text: string): boolean {
    return localScope.test(text) || privateScope.test(text);
}

function oneTypo(word: string, expected: string): boolean {
    let first = 0;
    while (first < expected.length && word[first] === expected[first]) first++;
    const tail = word.slice(first), correct = expected.slice(first);
    if (tail.length + 1 === correct.length) return tail === correct.slice(1);
    if (tail.length === correct.length + 1) return tail.slice(1) === correct;
    return tail.slice(1) === correct.slice(1) ||
        tail.length >= 2 && tail[0] === correct[1] && tail[1] === correct[0] && tail.slice(2) === correct.slice(2);
}

export function documentationTopic(query: string): string | undefined {
    const text = query.trim().replace(/[?!.]+$/u, '').replace(onlineSuffix, '');
    const topic = text.replace(documentationPrefix, '').replace(documentationSuffix, '');
    return topic && topic !== text ? topic.trim() : undefined;
}

export function publicResearchQuery(research: WebResearch): string | undefined {
    const prior = research.query?.trim().replace(leadIn, '').replace(continuation, '').replace(lookupPrefix, '').trim();
    return prior && !namesLocalScope(prior) ? prior : undefined;
}

function previousPublicQuery(words: string[], history: WebSearchHistory, browse = false): string | undefined {
    // Reuse a query already sent for a nearby turn. Conversation prose, model
    // output and source snippets never become part of the outgoing query.
    const intervening: string[] = [];
    for (const message of history.slice(-12).reverse()) {
        if (message.role === 'user') {
            intervening.push(message.text ?? '');
            if (intervening.length >= (words.length || browse ? 3 : 1)) return;
        }
        const research = message.webResearch;
        if (message.role !== 'assistant' || message.status && message.status !== 'complete' || !research?.query || !research.sources.length && !isNativeWebProvider(research.provider)) continue;
        const prior = publicResearchQuery(research);
        if (!prior) return;
        if (browse) {
            if (privateRepositoryTopic.test(prior)) return;
            const topic = documentationTopic(prior);
            if (!topic && research.provider !== 'Documentation' && !research.sources.some(source => {
                const url = publicWebUrl(source.url);
                return url && (/\b(?:docs?|documentation|documentazione|reference|manual)\b/iu.test(source.title) ||
                    /^(?:docs?|developer[s]?)\./iu.test(url.hostname) || /\/(?:docs?|documentation|reference|manual)(?:\/|\.|$)/iu.test(url.pathname));
            })) return;
            const identifiers = subjectWords(topic ?? prior).filter(word => word.length > 2 && !referenceWords.has(word));
            if (!intervening.every(text => continuesDocumentation(text, identifiers))) return;
        }
        if (words.length) {
            const vocabulary = new Set(subjectWords([prior, ...research.sources.map(source => source.title)].join(' ')));
            if (!words.every(word => vocabulary.has(word))) return;
        }
        return prior;
    }
}

// Intervening chat text can disambiguate a reference locally. Only the
// already-public query from the receipt is ever sent to the search provider.
function continuesDocumentation(text: string, identifiers: string[]): boolean {
    const request = text.trim().replace(leadIn, '').replace(continuation, '').replace(/[?!.]+$/u, '').trim();
    if (!request || namesLocalScope(request) || noWeb.test(request) ||
        /\b(?:cambi(?:a|amo) (?:tema|argomento)|passiamo a|invece|switch to|change (?:topic|subject)|instead)\b/iu.test(request)) return false;
    const browse = browseDocs.exec(request);
    if (browse && !request.slice(browse[0].length).split(browsePurpose, 1)[0]!.trim()) return true;
    if (/^(?:ok|continua|prosegui|approfondisci|puoi approfondire|più dettagli|continue|go on|tell me more)$/iu.test(request)) return true;
    const words = subjectWords(request);
    return identifiers.some(word => words.includes(word));
}

function browseDocumentation(request: string, action: string, history: WebSearchHistory): string | undefined {
    if (namesLocalScope(request)) return;
    const tail = request.slice(action.length).split(browsePurpose, 1)[0]!.trim().replace(/[.!?]+$/u, '');
    if (tail) {
        const topic = namedDocumentation.exec(tail)?.[1];
        if (!topic || privateDocumentation.test(topic) || /\b(?:this|that|quest[oaie]|quell[oaie])\b/iu.test(topic)) return;
        return `documentation for ${topic}`;
    }
    const prior = previousPublicQuery([], history, true);
    return prior && (documentationTopic(prior) ? prior : `documentation for ${prior}`);
}

function referencedWebQuery(query: string, history: WebSearchHistory): string | undefined {
    const request = query.split(purpose, 1)[0]!.replace(/[?!.]+$/u, '').trim();
    const reference = request.replace(information, '');
    if (reference === request || namesLocalScope(request)) return;
    const named = relatedSubject.exec(reference)?.[1];
    if (!named && !pronoun.test(reference)) return;
    const prior = previousPublicQuery(named ? subjectWords(named) : [], history);
    return prior && (documentationTopic(prior) || !documentationTopic(request) ? prior : `documentation for ${prior}`);
}

function documentationFollowup(request: string, history: WebSearchHistory): string | undefined {
    if (namesLocalScope(request)) return;
    const basis = documentationBasis.exec(request);
    if (!basis) return;
    const explanation = request.slice(0, basis.index);
    const subject = explanation.replace(documentationExplanation, '').trim();
    if (subject === explanation || !subject) return;
    const words = subjectWords(subject).filter(word => !referenceWords.has(word));
    const prior = previousPublicQuery(words, history);
    return prior && (documentationTopic(prior) ? prior : `documentation for ${prior}`);
}

function searchParagraphs(text: string): string[][] {
    const paragraphs: string[][] = [];
    let paragraph: string[] | undefined;
    let fence: string | undefined;
    let quoted = false;
    let closingQuote: string | undefined;
    for (const line of text.split(/\r\n?|\n/u)) {
        const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
        if (fence) {
            if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined;
            continue;
        }
        if (!line.trim()) {
            paragraph = undefined;
            quoted = false;
            continue;
        }
        // Markdown blockquotes can continue on a line without a `>` marker.
        if (/^\s*>/u.test(line)) quoted = true;
        if (quoted || marker || /^(?: {4}|\t)/u.test(line)) {
            if (!quoted) fence = marker?.[1];
            paragraph = undefined;
            continue;
        }
        const insideQuotation = !!closingQuote;
        // A quotation can span multiple paragraphs. Apostrophes within words
        // (l'app, don't) do not open a quotation.
        for (const match of line.matchAll(/[`"'“”«»‘’]/gu)) {
            const mark = match[0], index = match.index;
            if ((mark === "'" || mark === '’') && /\p{L}/u.test(line[index - 1] ?? '') && /\p{L}/u.test(line[index + 1] ?? '')) continue;
            if (closingQuote === mark) { closingQuote = undefined; continue; }
            if (closingQuote || index && !/[\s([{:=>]/u.test(line[index - 1]!)) continue;
            closingQuote = ({'“':'”', '«':'»', '‘':'’', '"':'"', "'":"'", '`':'`'} as Record<string,string>)[mark];
        }
        if (insideQuotation || closingQuote) {
            paragraph = undefined;
            continue;
        }
        if (!paragraph) paragraphs.push(paragraph = []);
        paragraph.push(line.trim().replace(/\s+/gu, ' '));
    }
    return paragraphs;
}

/** Search sends the current lookup or a resolved reference to an earlier public query. */
export function webSearchRequest(text: string, selected?: boolean, history: WebSearchHistory = []): WebSearchRequest | undefined {
    const normalized = text.normalize('NFKC');
    if (selected === false || selected === undefined && noWeb.test(normalized.replace(/\s+/gu, ' '))) return;
    // “Online” can describe the health of a private endpoint. It is not a request
    // to send its name to a public search engine.
    if (selected===undefined && /\brpc\b/iu.test(normalized) && /(?:\b(?:is|sia|e')|è)\s+online\b/iu.test(normalized) &&
        !/\b(?:web|internet|cerca|search|google|bing|duckduckgo|https?|documentazione|documentation)\b/iu.test(normalized)) return;
    const paragraphs = searchParagraphs(normalized).map(lines => lines.join('\n'));
    for (const paragraph of paragraphs) {
        const request = lookupRequest(paragraph, history);
        if (request) return request;
        // A public lookup may follow another instruction in the same paragraph.
        // Avoid interpreting quoted examples or inline code as instructions.
        if (!/[`"“”«»]|(?<![\p{L}\p{N}])'|'(?![\p{L}\p{N}])/u.test(paragraph)) {
            const secondary = [...splitRequestSteps(paragraph).slice(1),
                ...paragraph.split('\n').slice(1).filter(line => repositoryReference.test(line))];
            for (const step of secondary) {
                const lookup = lookupRequest(step, history);
                if (lookup) return lookup;
            }
        }
    }
    const selectedText = paragraphs.join('\n');
    // An unrecognized multiline repository instruction must never fall back to
    // sending the surrounding workspace prose as public search keywords.
    if (selectedText.includes('\n') && repositoryReference.test(selectedText)) return;
    if (selected) return lookupRequest(selectedText, history, true);
}

function lookupRequest(text: string, history: WebSearchHistory, selected = false): WebSearchRequest | undefined {
    const request = text.replace(/\s+/gu, ' ').replace(leadIn, '').replace(continuation, '');
    const browsing = browseDocs.exec(request);
    const docs = browsing ? browseDocumentation(request, browsing[0], history) : documentationFollowup(request, history);
    if (docs) return { query: [...docs].slice(0, webSearchQueryLimit).join('').trim(), expandDocumentation: true };
    // With no public referent, do not send the instructions following “the docs” as keywords.
    if (browsing) return;
    const query = requestQuery(text, history, selected);
    if (query) return { query };
}

export function webSearchQuery(text: string, selected?: boolean, history: WebSearchHistory = []): string | undefined {
    return webSearchRequest(text, selected, history)?.query;
}

function requestQuery(request: string, history: WebSearchHistory, selected = false): string | undefined {
    const userText = request.replace(leadIn, '').replace(continuation, '');
    const firstStep = splitRequestSteps(userText)[0]!.trim().replace(/[!?]$/u, '');
    const linkSubject = firstStep.replace(readRepository, '');
    if (githubAddress.test(linkSubject) && (linkSubject !== firstStep || selected && /^https?:\/\//iu.test(linkSubject))) {
        const link = linkSubject.split('\n', 1)[0]!.replace(/\.$/u, '').replace(/#readme$/iu, '');
        return githubRepository(link) ? link : undefined;
    }
    const body = userText.replace(browserLead, '');
    const direct = body.replace(explicitWebSearch, '');
    const question = body.replace(trailingLookup, '');
    const docs = body.replace(documentationQuestionLead, '');
    const asksForDocs = docs !== body && !!documentationTopic(docs) && !namesLocalScope(docs);
    let lookup = direct !== body ? direct : question !== body ? question : asksForDocs ? docs : body.replace(lookupPrefix, '');
    if (lookup === body) {
        const [word] = body.split(' ', 1);
        const tail = body.slice(word.length + 1);
        // Recover a mistyped verb only when the user explicitly names the web.
        if (onlinePrefix.test(tail) && ['cerca', 'cercami', 'cercare', 'trova', 'search'].some(verb => oneTypo(word.toLowerCase(), verb))) lookup = tail;
    }
    const isLookup = lookup !== body || body !== userText;
    const subject = splitRequestSteps(isLookup ? lookup : request)[0]!.replace(/[?!.]+$/u, '').trim();
    let query = subject.replace(onlinePrefix, '').replace(onlineSuffix, '').trim();
    if (githubLookup.test(query) || publicRepository.test(query) || githubSearchTopic(query)) {
        const scoped = githubSearchTopic(query) ?? query.replace(githubLookup, '');
        const topic = scoped.trimStart().split(/\n|[.!?;]\s+|\s+[—–]\s+/u, 1)[0]!.split(purpose, 1)[0]!.trim();
        if (namesLocalScope(topic) || /\b(?:current|local)\s+(?:repo(?:sitory)?|workspace|files?|folder|project)\b/iu.test(topic)) return;
        if (githubRepository(topic) && (selected || isLookup)) return topic;
        if (!topic || privateRepositoryTopic.test(topic) || githubAddress.test(topic)) return;
        if (isLookup && githubLookup.test(query))
            return ('site:github.com ' + topic).slice(0, webSearchQueryLimit).trim();
        if (githubSearchTopic(query)) return selected || isLookup ? ('site:github.com ' + topic).slice(0, webSearchQueryLimit).trim() : undefined;
        query = topic;
    }
    // A selected search still goes through a public index. Keep URL credentials
    // and query values out of keyword searches, including Markdown links.
    if (githubAddress.test(query) && /(?:@github\.com\b|[?&#][\w.-]+=[^\s]*)/iu.test(query)) return;
    const refersToWeb = query !== subject || body !== userText || direct !== body || question !== body;
    const currentTopic = currentPublicTopic.test(query);
    if (currentTopic) {
        query = query.split(/\n|[.!?;]\s+/u, 1)[0]!.split(purpose,1)[0]!.trim();
        if (namesLocalScope(subject) || privateRepositoryTopic.test(query)) return;
    }
    const publicLookup = !namesLocalScope(query) && (!!documentationTopic(query) || publicSources.test(query) || publicRepository.test(query) || publicQuestion.test(query) || currentTopic);
    const related = isLookup ? referencedWebQuery(query, history) : undefined;
    if (!related && !selected && (!isLookup || !refersToWeb && !publicLookup)) return;
    return [...(related ?? query).replace(/\s+/gu, ' ')].slice(0, webSearchQueryLimit).join('').trim() || undefined;
}
