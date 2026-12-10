import { publicWebUrl } from '../shared/web-source.ts';
import type { WebResearch, WebSource } from '../shared/web-research.ts';

export function providerWebSource(link: unknown, title?: unknown, excerpt?: unknown): WebSource | undefined {
    const url = typeof link === 'string' && publicWebUrl(link);
    if (!url) return;
    return { url:url.href, title:typeof title === 'string' && title.trim() ? title.trim().slice(0,200) : url.hostname,
        excerpt:typeof excerpt === 'string' ? excerpt.trim().slice(0,450) : '' };
}

/** Source fields must come from the provider's structured tool protocol. The
 * assistant's final answer can supply a separately attributed summary only. */
export function providerWebReceipt(provider: WebResearch['provider'], sources: Iterable<WebSource>, answer: string): WebResearch {
    const summary = answer.trim().slice(0,2400);
    return { provider, observedAt:new Date().toISOString(), sources:[...sources], ...(summary && {summary}) };
}
