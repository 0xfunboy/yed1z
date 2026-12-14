import type { ToolCall } from '../adapters/types.ts';
import { localToolAnswerStream } from '../shared/local-tool-answer.ts';
import { publicActionUpdate, publicUpdateLimit } from '../shared/turn-trace.ts';

export const publicUpdateGuidance = 'Give the user a concrete progress update in their language. Explain what you will check or change and why it matters. When relevant, connect the next step to a specific result already observed. Use a few plain sentences, without repeating earlier updates. Exclude private reasoning, secrets, code, raw output and predictions of success. Keep updates out of tool arguments and the final answer.';

const label = /^(?:Progress|Aggiornamento):[ \t]+(.+)$/iu;

/** Match only explicitly public lines. A lone update belongs to the first
 * call for older providers. Never shift notes across calls after filtering,
 * or attribute a model's note to a lookup substituted by the coordinator. */
export function nativeUpdates(text: string, calls: readonly ToolCall[]) {
    if (!calls.length || !/^(?:Progress|Aggiornamento):[ \t]/iu.test(text.trimStart())) return;
    const updates = new Map<string,string>();
    if (calls.length > 32 || text.length > (publicUpdateLimit + 32) * calls.length || new Set(calls.map(c => c.id)).size !== calls.length) return updates;
    const lines = text.trim().split(/\r?\n/u).filter(line => line.trim());
    if (calls.length > 1 && lines.length !== 1 && lines.length !== calls.length) return updates;
    const marked = lines.map(line => label.exec(line.trim())?.[1]);
    if (marked.some(line => !line)) return updates;
    const notes = calls.length === 1 ? [marked.join('\n')] : marked;
    for (const [index,line] of notes.entries()) {
        const note = publicActionUpdate(line);
        if (note) updates.set(calls[index].id,note);
    }
    return updates;
}

const tags = ['progress:', 'aggiornamento:'];

/** Speculative first-round prose is owner-only and never a checkpoint. Suppress
 * structured output and progress prefixes even if a packet splits the label.
 * The first words go straight through. Coalesce only subsequent bursts. */
export function chatPreview(send: (delta: string, offset: number, discard?: boolean) => void) {
    let offset = 0, pending = '', stopped = false;
    const filter = localToolAnswerStream(part => { pending += part; });
    let timer: ReturnType<typeof setTimeout> | undefined;
    function flush() {
        timer = undefined;
        if (!pending || stopped) return;
        const text = pending;
        pending = '';
        send(text, offset);
        offset += text.length;
    }
    function stop(discard = false) {
        if (timer) clearTimeout(timer);
        pending = '';
        stopped = true;
        if (discard && offset) {
            send('', 0, true);
            offset = 0;
        }
    }
    return {
        write(text: string) {
            if (stopped || !text) return;
            // The filter may emit the first character separately from the
            // remainder of a packet. Present them in one frame.
            filter.write(text);
            if (!pending) return;
            if (offset === 0) {
                const start = pending.trimStart();
                if (start.length === 0 && pending.length < 1024) return;
                const prefix = start.slice(0, 15).toLowerCase();
                if (!start || /^[{\[<`~]/u.test(start) || tags.some(tag => prefix.startsWith(tag))) return stop();
                if (tags.some(tag => tag.startsWith(prefix))) return;
                flush();
            } else if (!timer) {
                timer = setTimeout(flush, 40);
            }
        },
        stop,
    };
}
/** For chats that stream plain answers immediately, defer explicitly
 * labelled text until the provider confirms whether a tool call follows. */
export function progressAwareStream(deliver: (chunk:string)=>void) {
    let prefix = '', pending = '', decided = false, annotated = false;
    return {
        write(chunk:string) {
            if (decided) return deliver(chunk);
            pending += chunk;
            if (annotated) return;
            prefix += (prefix ? chunk : chunk.trimStart()).slice(0,15).toLowerCase();
            annotated = tags.some(tag => prefix.startsWith(tag));
            if (annotated || tags.some(tag => tag.startsWith(prefix))) return;
            decided = true;
            deliver(pending);
            pending = '';
        },
        finish(hasCalls:boolean) {
            if (pending && !hasCalls) deliver(pending);
        },
    };
}
