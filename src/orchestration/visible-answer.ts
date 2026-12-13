/** Some chat-compatible models put an initial <think> block in their text channel.
 * Buffer only a possible tag, including when a delimiter crosses stream packets. */
export function visibleAnswerStream(deliver: (chunk: string) => void, onReasoningActivity?: () => void) {
    let state: 'prefix' | 'hidden' | 'visible' = 'prefix';
    let pending = '';
    function write(chunk: string): void {
        if (state === 'visible') { if (chunk) deliver(chunk); return; }
        pending += chunk;
        if (state === 'prefix') {
            const start = pending.trimStart();
            if (!start) { if (pending.length > 1024) pending = pending.slice(-1024); return; }
            if (start && '<think>'.startsWith(start) && start !== '<think>') return;
            if (!start.startsWith('<think>')) { state = 'visible'; deliver(pending); pending = ''; return; }
            pending = start.slice(7);
            state = 'hidden';
            onReasoningActivity?.();
        }
        const end = pending.indexOf('</think>');
        if (end < 0) { pending = pending.slice(-7); return; }
        const rest = pending.slice(end + 8);
        state = 'prefix'; pending = '';
        if (rest) write(rest);
    }
    function finish(): void {
        if (state === 'prefix' && pending) deliver(pending);
        pending = '';
    }
    return { write, finish };
}

export function visibleAnswer(text: string): string {
    let visible = '';
    const stream = visibleAnswerStream(chunk => { visible += chunk; });
    stream.write(text); stream.finish();
    return visible;
}
