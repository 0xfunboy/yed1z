import { redactSensitiveText } from './turn-trace.ts';

/** Same limits in the coordinator, the browser and the VS Code webview. */
export const MAX_TITLE_WORDS = 5;
export const MAX_TITLE_LENGTH = 64;

const singleLine = (text: string) => text.replace(/\s+/gu, ' ').trim();
export function titleWordCount(text: string): number {
    return text.match(/\S+/gu)?.length ?? 0;
}

export function validConversationTitle(title: string): boolean {
    return title.length <= MAX_TITLE_LENGTH && !!title.trim() && titleWordCount(title) <= MAX_TITLE_WORDS
        && !/[\uD800-\uDFFF]/u.test(title);
}

const courtesy = /^(?:ciao|buongiorno|buonasera|salve|grazie|ehi|come stai|hi|hello|hey|thanks|please|per favore|per piacere|gentilmente|potresti|puoi|vorrei(?: che tu)?|mi serve|ho bisogno di|mi puoi|mi potresti|ti chiedo di|aiuta(?:mi|re|rmi)(?: a)?|come (?:posso|faccio a)|can you|could you|would you|i need(?: to)?|i want to|i'd like to|help me(?: to)?|how (?:can|do) i)(?:[\s,.!?:;]+|$)/iu;
const connector = /^(?:il|la|lo|i|gli|le|un|una|uno|di|del|della|delle|dei|degli|da|in|nel|nella|nei|nelle|per|a|al|alla|su|sul|sulla|con|che|come|e|o|se|non|quando|dopo|prima|the|an|of|to|for|and|or|on|with|from|as|if|when|before|after|not|[-–—·])$/iu;
const article = /^(?:il|la|lo|i|gli|le|un|una|uno|the|a|an)$/iu;

function subject(text: string): string {
    while (courtesy.test(text)) text = text.replace(courtesy, '');
    // Keep an actionable request, but remove framing like "explain to me"
    // when it would crowd out the actual subject.
    text = text.replace(/^(?:spiegami|spiegarmi|mostrami|mostrarmi|parlami di|explain(?: to me)?|tell me about|show me)\s+(?:(?:il|la|lo|i|gli|le|the)\s+)?(?=\S)/iu, '');
    text = text.split(/[.!?;]\s+/u, 1)[0];
    // For a conditional report, prefer the observed symptom to the setup.
    if (/^(?:se|quando|dopo|mentre|if|when|after|while)\s/iu.test(text) && titleWordCount(text) > MAX_TITLE_WORDS) {
        const symptom = /\b(?:non|errore|error|impossibile|cannot|can't|doesn't|does not|unable to)\s/iu.exec(text);
        const consequence = /[,;:]\s+(.+)/u.exec(text);
        if (consequence && (!symptom || consequence.index < symptom.index) && titleWordCount(consequence[1]) >= 3) text = consequence[1];
        else if (symptom) {
            const detail = text.slice(symptom.index).split(/,\s|\s+(?:come|like)\s/iu,1)[0];
            // In "the menu does not open" retain the subject before the negation.
            text = titleWordCount(detail) > 3 ? detail : text.slice(0, symptom.index).trim().split(' ').slice(-2).join(' ') + ' ' + detail;
        }
    }
    return text;
}

/** A greeting alone need not become the permanent label of a long chat. */
export function provisionalTitle(title: string): boolean {
    return !subject(title);
}

// Keep identifiers and diacritics intact. Only a single oversized token
// needs slicing; use complete graphemes even at the UTF-16 input boundary.
function fit(text: string, count: number, length: number): string {
    let words = singleLine(text).split(' ');
    if (words.length > count) words = words.filter(word => !article.test(word));
    // Prefer a complete name ("VS Code") over a dangling preposition.
    if (words.length > count && /^[A-Z]{2,}$/u.test(words[count - 1]) && /^[A-Z]/u.test(words[count]) && connector.test(words[count - 2])) {
        words.splice(count - 2, 1);
    }
    words = words.slice(0, count);
    while (words.length > 1 && (words.join(' ').length > length || connector.test(words.at(-1)!))) words.pop();
    const label = words.join(' ').replace(/[,.!?;:]+$/u, '');
    if (label.length <= length) return label;
    let prefix = '';
    for (const {segment} of new Intl.Segmenter().segment(label)) {
        if (prefix.length + segment.length >= length) break;
        prefix += segment;
    }
    return prefix + '…';
}

/** Extract a subject locally. A first message is never sent to another route for naming. */
export function requestTitle(text: string): string {
    const sample = redactSensitiveText(text.slice(0, 4096).replace(/[\uD800-\uDFFF]/gu,''));
    const prose = sample.replace(/```[\s\S]*?(?:```|$)/gu, '\n');
    let fallback = '';
    for (const line of prose.split(/\r?\n/u)) {
        const plain = line.trim().replace(/^(?:[-*#>\s]+|\d+[.)]\s+)/u, '')
            .replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1')
            .replace(/https?:\/\/\S+/giu, link => { try { return new URL(link).hostname; } catch { return ''; } })
            .replace(/[`*]/gu, '')
            .replace(/(?:^|\s)(?:[A-Za-z]:|\.{1,2}|~)?[/\\](?:[^\s/\\]*[/\\])*([^\s/\\]+)/gu, ' $1').trim();
        if (!plain) continue;
        fallback ||= plain;
        const label = fit(subject(singleLine(plain)), MAX_TITLE_WORDS, MAX_TITLE_LENGTH);
        if (label) {
            const capitalized = label.replace(/^\p{Ll}(?=\p{Ll}+(?:\s|$))/u, c => c.toUpperCase());
            return capitalized.length <= MAX_TITLE_LENGTH ? capitalized : label;
        }
    }
    const symbol = /\b(?:function|class|def|interface|const|let|fn)\s+([\p{L}_$][\p{L}\p{N}_$]*)/u.exec(sample)?.[1];
    return fit(symbol ? 'Snippet ' + symbol : fallback || 'Snippet', MAX_TITLE_WORDS, MAX_TITLE_LENGTH) || 'Chat';
}

/** Compact old long labels for presentation without rewriting the stored title. */
export function shortConversationTitle(title: string): string {
    const line = singleLine(title);
    return !line || validConversationTitle(line) ? line : requestTitle(line);
}

export function branchTitle(title: string, prefix: 'Ramo' | 'Branch' = 'Ramo'): string {
    const start = prefix + ' · ';
    const source = shortConversationTitle(title.replace(/^(?:(?:Ramo|Branch) · )+/u, ''));
    return start + (fit(source, MAX_TITLE_WORDS - titleWordCount(start), MAX_TITLE_LENGTH - start.length) || 'Chat');
}
