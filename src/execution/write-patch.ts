/** Compact one contiguous replacement, retaining three lines of surrounding
 * context. Candidate Git snapshots provide the full multi-hunk comparison. */
export function writePatch(path: string, before: string | undefined, after: string) {
    const lines = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    const old = lines(before ?? ''), next = lines(after);
    let common = 0, tail = 0;
    while (common < old.length && common < next.length && old[common] === next[common]) common++;
    while (tail < old.length - common && tail < next.length - common && old[old.length - tail - 1] === next[next.length - tail - 1]) tail++;
    const start = Math.max(0, common - 3);
    const oldEnd = old.length - tail, newEnd = next.length - tail, context = Math.min(3, tail);
    const range = (count: number) => `${count ? start + 1 : start},${count}`;
    const name = (prefix: string) => /[\s"\\]/.test(path) ? JSON.stringify(prefix + path) : prefix + path;
    let patch = `--- ${before === undefined ? '/dev/null' : name('a/')}\n+++ ${name('b/')}\n@@ -${range(oldEnd + context - start)} +${range(newEnd + context - start)} @@\n`;
    let truncated = false;
    const add = (prefix: string, rows: string[], from: number, to: number) => {
        for (let i = from; i < to; i++) {
            const line = rows[i]!;
            const entry = prefix + line + (line.endsWith('\n') ? '' : '\n\\ No newline at end of file\n');
            if (patch.length + entry.length > 16_384) { truncated = true; break; }
            patch += entry;
        }
    };
    add(' ', old, start, common);
    if (!truncated) add('-', old, common, oldEnd);
    if (!truncated) add('+', next, common, newEnd);
    if (!truncated) add(' ', next, newEnd, newEnd + context);
    return {text: patch, truncated, path};
}
