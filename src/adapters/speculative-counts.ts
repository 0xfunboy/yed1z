/** A counter with extra labels represents another scope. Reject duplicate,
 * fractional or inconsistent counters instead of combining series. */
export function speculativeCounts(text: string) {
    const samples = new Map<string, number>();
    for (const line of text.split(/\r?\n/)) {
        const match = /^llamacpp:spec_decode_num_(accepted_tokens|draft_tokens)_total\s+(\S+)(?:\s+\d+)?\s*$/.exec(line);
        if (!match) continue;
        const n = Number(match[2]);
        if (samples.has(match[1]) || !/^(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/.test(match[2]) || !Number.isSafeInteger(n) || n < 0) return;
        samples.set(match[1], n);
    }
    const accepted = samples.get('accepted_tokens'), drafted = samples.get('draft_tokens');
    if (accepted === undefined || drafted === undefined || drafted === 0 || accepted > drafted) return;
    return { accepted, drafted, percent: 100 * accepted / drafted };
}
