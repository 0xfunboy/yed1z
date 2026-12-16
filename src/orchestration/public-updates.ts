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

/** A native tool round may carry ordinary public assistant content before
 * the labelled notes. Group the introduction with the first call only when
 * the association is unambiguous. Never infer a call from the prose. */
export function nativePreamble(text:string, calls:readonly ToolCall[]) {
    if (!calls.length || calls.length>32 || text.length>(publicUpdateLimit+32)*calls.length ||
        new Set(calls.map(c=>c.id)).size!==calls.length) return;
    const lines=text.trim().split(/\r?\n/u);
    const start=lines.findIndex(line=>label.test(line.trim()));
    if (start===0) return;
    const introduction=publicActionUpdate((start<0 ? lines : lines.slice(0,start)).join('\n'));
    const first=calls[0].id;
    if (start<0) return introduction ? new Map([[first,introduction]]) : undefined;
    const notes=nativeUpdates(lines.slice(start).join('\n'),calls);
    const initial=notes?.get(first);
    if (notes && initial && introduction) {
        const joined=publicActionUpdate(introduction+'\n'+initial);
        if (joined) notes.set(first,joined);
    }
    return notes;
}

const tags = ['progress:', 'aggiornamento:'];

/** Speculative first-round prose is owner-only until confirmed or interrupted.
 * Suppress structured output and progress prefixes across packet boundaries.
 * The first words go straight through. Coalesce only subsequent bursts. */
export function chatPreview(send: (delta: string, offset: number, discard?: boolean) => void) {
    let sent = '', pending = '', tail = '', stopped = false;
    const filter = localToolAnswerStream(part => { pending += part; });
    let timer: ReturnType<typeof setTimeout> | undefined;
    function flush() {
        timer = undefined;
        if (!pending || stopped) return;
        const text = pending;
        pending = '';
        send(text, sent.length);
        sent += text;
    }
    function stop(discard = false) {
        if (timer) clearTimeout(timer);
        pending = '';
        stopped = true;
        if (discard && sent) {
            send('', 0, true);
            sent = '';
        }
    }
    return {
        write(text: string) {
            if (stopped || !text) return;
            // A native preamble may introduce explicit progress later in
            // the same packet, or split the marker across network chunks.
            const packet = tail+text;
            if (/\n[ \t]*(?:progress|aggiornamento):/iu.test(packet)) return stop(true);
            tail = packet.slice(-32);
            // The filter may emit the first character separately from the
            // remainder of a packet. Present them in one frame.
            filter.write(text);
            if (!pending) return;
            if (!sent) {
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
        // Preserve a genuine interrupted answer only if it was already
        // visible and no tool or structured protocol followed it.
        interrupted() {
            if (stopped || !sent) return '';
            const { blocks, truncated } = filter.finish();
            return blocks.length || truncated ? '' : sent+pending;
        },
        stop,
    };
}
