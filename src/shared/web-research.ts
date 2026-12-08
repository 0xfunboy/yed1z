export interface WebSource {
    title: string;
    url: string;
    excerpt: string;
}

export interface WebResearch {
    provider: 'Bing' | 'Brave';
    observedAt: string;
    query?: string;
    evidenceId?: string;
    sources: WebSource[];
}

const webRequest = /^(?:(?:ciao|hello|hi)[,!.]\s*)?(?:(?:per favore|please)[, ]+)?(?:(?:potresti|puoi|riesci a|can you|could you)\s+)?(?:cerc(?:a|ami|are)\s+(?:(?:sul|nel|su|in)\s+)?(?:web|internet|online|rete)|(?:fai|fare|fammi|esegui)\s+(?:una\s+)?(?:ricerca|ricerche)\s+(?:(?:sul|nel|su|in)\s+)?(?:web|internet|online|rete)|search\s+(?:(?:on|the)\s+)*(?:web|internet|online)|(?:look up|find)\s+(?:on the web|online))\b[\s:–—-]*(?:(?:su|sul|sulla|sulle|per|di|about|for|on)\s+)?/iu;

/** A search engine receives only the current, explicitly selected query. */
export function webSearchQuery(text: string, selected?: boolean): string | undefined {
    if (selected === false) return;
    const request = text.normalize('NFKC').trim().replace(/\s+/gu, ' ');
    if (!selected && !webRequest.test(request)) return;
    const query = request.replace(webRequest, '').replace(/[?!.]+$/u, '').trim();
    return [...query].slice(0, 240).join('').trim() || undefined;
}
