export interface WebSource {
    title: string;
    url: string;
    excerpt: string;
}

export interface WebResearch {
    provider: 'Bing' | 'Brave' | 'Documentation';
    observedAt: string;
    query?: string;
    evidenceId?: string;
    sources: WebSource[];
}

const webRequest = /^(?:(?:ciao|hello|hi)[,!.]\s*)?(?:(?:per favore|please)[, ]+)?(?:(?:potresti|puoi|riesci a|can you|could you)\s+)?(?:cerc(?:a|ami|are)\s+(?:(?:sul|nel|su|in)\s+)?(?:web|internet|online|rete)|(?:fai|fare|fammi|esegui)\s+(?:una\s+)?(?:ricerca|ricerche)\s+(?:(?:sul|nel|su|in)\s+)?(?:web|internet|online|rete)|search\s+(?:(?:on|the)\s+)*(?:web|internet|online)|(?:look up|find)\s+(?:on the web|online))\b[\s:–—-]*(?:(?:su|sul|sulla|sulle|per|di|about|for|on)\s+)?/iu;
const documentation = '(?:docs?|documentazione|documentation|manuale|manual|reference)';
const documentationPrefix = new RegExp(`^(?:(?:la|le|il|the)\\s+)?(?:(?:ufficiale|official)\\s+)?${documentation}(?:\\s+(?:ufficiale|official))?\\s+(?:(?:di|del|della|per|for|of|on)\\s+)?`, 'iu');
const documentationSuffix = new RegExp(`\\s+(?:(?:ufficiale|official)\\s+)?${documentation}$`, 'iu');
const onlineSuffix = /\s+(?:online|sul web|su internet|in rete|on the web|on the internet)$/iu;
const lookupPrefix = /^(?:(?:puoi|potresti|riesci a|can you|could you)\s+)?(?:cerc(?:a|ami|are)|trov(?:a|ami|are)|search(?: for)?|find|look up)\s+/iu;

export function documentationTopic(query: string): string | undefined {
    const text = query.trim().replace(/[?!.]+$/u, '').replace(onlineSuffix, '');
    const topic = text.replace(documentationPrefix, '').replace(documentationSuffix, '');
    return topic && topic !== text ? topic.trim() : undefined;
}

/** A search engine receives only the current, explicitly selected query. */
export function webSearchQuery(text: string, selected?: boolean): string | undefined {
    if (selected === false) return;
    const request = text.normalize('NFKC').trim().replace(/\s+/gu, ' ');
    const explicit = request.replace(webRequest, '');
    const lookup = request.replace(lookupPrefix, '').replace(/[?!.]+$/u, '');
    const docsOnline = lookup !== request.replace(/[?!.]+$/u, '') && onlineSuffix.test(lookup) && !!documentationTopic(lookup);
    if (!selected && explicit === request && !docsOnline) return;
    const query = (explicit !== request ? explicit : docsOnline ? lookup.replace(onlineSuffix, '') : request).replace(/[?!.]+$/u, '').trim();
    return [...query].slice(0, 240).join('').trim() || undefined;
}
