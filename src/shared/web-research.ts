export interface WebSource {
    title: string;
    url: string;
    excerpt: string;
}

export interface WebResearch {
    provider: 'Bing' | 'Brave' | 'DuckDuckGo' | 'Documentation';
    observedAt: string;
    query?: string;
    evidenceId?: string;
    sources: WebSource[];
}

export const webSearchQueryLimit = 240;

const leadIn = /^(?:(?:ciao|salve|hello|hi)[,!:.]\s*)?(?:(?:per favore|per piacere|please)[, ]+)?(?:(?:mi\s+)?(?:potresti|puoi|riesci a|can you|could you|would you)\s+)?(?:(?:per favore|per piacere|please)[, ]+)?(?:mi\s+)?/iu;
const lookupPrefix = /^(?:cerc(?:a|ami|are|hi)|trov(?:a|ami|are|i)|verific(?:a|ami|are|hi)|controll(?:a|ami|are|i)|consult(?:a|are|i)|(?:fai|fare|fammi|esegui|eseguire)\s+(?:(?:una|qualche)\s+)?(?:ricerca|ricerche)|search(?: for)?|find|look up|check|verify)\s+/iu;
const online = '(?:online|sul web|nel web|su web|via web|su interne[tr]|in interne[tr]|in rete|sulla rete|on the web|on the internet|the web|the internet|(?:su|on) (?:google|bing|duckduckgo))';
const onlinePrefix = new RegExp(`^${online}\\b[\\s:–—,-]*(?:(?:su|sul|sulla|sui|sulle|per|di|riguardo(?:\\s+(?:a|al|alla))?|about|for|on)\\s+)?`, 'iu');
const onlineSuffix = new RegExp(`\\s+${online}$`, 'iu');
const browserLead = new RegExp(`^(?:(?:vai|naviga|go)\\s+${online}\\s+(?:e(?: poi)?|and(?: then)?)|(?:usa|utilizza|use)\\s+(?:il web|internet|the web|the internet)\\s+(?:per|to))\\s+`, 'iu');
const explicitWebSearch = /^(?:(?:fai|fare|fammi|esegui|eseguire)\s+(?:(?:una|qualche)\s+)?(?:ricerca|ricerche)\s+web|(?:do\s+(?:a\s+)?)?web search)\b[\s:–—,-]*(?:(?:su|sul|sulla|sui|sulle|per|di|riguardo(?:\s+(?:a|al|alla))?|about|for|on)\s+)?/iu;
const trailingLookup = new RegExp(`[.!?;,:]\\s*(?:(?:e|poi|and|then)\\s+)?(?:cerc(?:a|alo|ala)|verific(?:a|alo|ala)|controll(?:a|alo|ala)|look (?:it )?up|check|verify)\\s+${online}[.!?]*$`, 'iu');
const documentation = '(?:docs?|documentazione|documentation|manuale|manual|reference)';
const documentationPrefix = new RegExp(`^(?:(?:la|le|il|the)\\s+)?(?:(?:ufficiale|official)\\s+)?${documentation}(?:\\s+(?:ufficiale|official|online))*\\s+(?:(?:di|del|della|per|for|of|on)\\s+)?`, 'iu');
const documentationSuffix = new RegExp(`\\s+(?:(?:ufficiale|official)\\s+)?${documentation}$`, 'iu');
const publicSources = /^(?:(?:il|i|la|le|the|an?|un(?:a)?)\s+)?(?:link ufficial[ei]|official links?|fonti pubbliche|public sources|fonti ufficiali|official sources)\b/iu;
const documentationQuestionLead = /^(?:qual\s+[èe]\s+(?:(?:il\s+)?(?:sito|link|url)\s+(?:dell['’]|(?:della|del|per)\s+))?|(?:dov['’]è|dove\s+(?:trovo|posso\s+trovare)|where\s+(?:is|can i find))\s+)/iu;
const publicQuestion = /^(?:dove (?:si trova(?:no)?|si può comprare)|quando (?:esce|è uscito|si tiene)|where (?:is|are)|when (?:is|was|will))\s+/iu;
const localScope = /\b(?:(?:nel|nello|nella|nei|nelle)\s+(?:(?:mio|nostro|questa|questo)\s+)?(?:repo(?:sitory)?|workspace|progetto|cartell[ae]|file|codice)|(?:in|from|inside)\s+(?:(?:the|my|our|this)\s+)?(?:repo(?:sitory)?|workspace|project|folder|files|codebase)|(?:in questa|in this)\s+chat|localmente|locally)\b/iu;
const privateScope = /\b(?:mio|mia|nostr[oaie]|my|our)\s+(?:repo(?:sitory)?|workspace|progetto|project|cartell[ae]|folders?|director(?:y|ies)|file(?:s)?|codice|codebase|server|computer)\b/iu;
const nextInstruction = /(?:[.!?;]\s+|\s+(?:e(?:\s+poi)?|poi|quindi|and(?:\s+then)?|then)\s+)(?:dimmi|spiegami|riassumi|confronta|scrivi|salva|crea|aggiorna|modifica|esegui|lancia|avvia|testa|tell me|explain|summarize|compare|write|save|create|update|edit|run|execute|test)\b/iu;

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

/** A search engine receives only the current, explicitly selected query. */
export function webSearchQuery(text: string, selected?: boolean): string | undefined {
    if (selected === false) return;
    const request = text.normalize('NFKC').trim().replace(/\s+/gu, ' ');
    const userText = request.replace(leadIn, '');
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
    const subject = (isLookup ? lookup : request).split(nextInstruction, 1)[0]!.replace(/[?!.]+$/u, '').trim();
    const query = subject.replace(onlinePrefix, '').replace(onlineSuffix, '').trim();
    const refersToWeb = query !== subject || body !== userText || direct !== body || question !== body;
    const publicLookup = !namesLocalScope(query) && (!!documentationTopic(query) || publicSources.test(query) || publicQuestion.test(query));
    if (!selected && (!isLookup || !refersToWeb && !publicLookup)) return;
    return [...query].slice(0, webSearchQueryLimit).join('').trim() || undefined;
}
