interface Change { oldStart:number; oldEnd:number; newStart:number; newEnd:number }

/** Match unique lines in order (patience diff anchors). Exact common edges
 * inside each gap also match repeated lines. Work stays bounded on generated files. */
function changedRanges(old: string[], next: string[]): Change[] {
    const positions = (lines: string[]) => {
        const unique = new Map<string, number>();
        for (let i = 0; i < lines.length; i++) unique.set(lines[i]!, unique.has(lines[i]!) ? -1 : i);
        return unique;
    };
    const previous = positions(old), current = positions(next);
    const anchors: Array<{from:number; to:number; parent:number}> = [], tails: number[] = [];
    for (const [line, from] of previous) {
        const to = current.get(line);
        if (from < 0 || to === undefined || to < 0) continue;
        let low = 0, high = tails.length;
        while (low < high) {
            const middle = Math.floor((low + high) / 2);
            if (anchors[tails[middle]!]!.to < to) low = middle + 1;
            else high = middle;
        }
        anchors.push({from, to, parent:tails[low - 1] ?? -1});
        tails[low] = anchors.length - 1;
    }
    const ordered = [];
    for (let index = tails.at(-1) ?? -1; index >= 0; index = anchors[index]!.parent) ordered.push(anchors[index]!);
    ordered.reverse();
    const changes: Change[] = [];
    let left = 0, right = 0;
    for (const {from, to} of [...ordered, {from:old.length, to:next.length}]) {
        let oldEnd = from, newEnd = to;
        while (left < oldEnd && right < newEnd && old[left] === next[right]) { left++; right++; }
        while (left < oldEnd && right < newEnd && old[oldEnd-1] === next[newEnd-1]) { oldEnd--; newEnd--; }
        if (left < oldEnd || right < newEnd) changes.push({oldStart:left, oldEnd, newStart:right, newEnd});
        left = from + 1;
        right = to + 1;
    }
    return changes;
}

export function writePatch(path: string, before: string | undefined, after: string | undefined) {
    const lines = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    const old = lines(before ?? ''), next = lines(after ?? ''), changes = changedRanges(old, next);
    const name = (prefix: string) => /[\s"\\]/.test(path) ? JSON.stringify(prefix + path) : prefix + path;
    let patch = `--- ${before === undefined ? '/dev/null' : name('a/')}\n+++ ${after === undefined ? '/dev/null' : name('b/')}\n`;
    let truncated = false;
    const append = (value: string) => {
        if (patch.length + value.length > 16_384) truncated = true;
        else patch += value;
    };
    const add = (prefix: string, rows: string[], start: number, end: number) => {
        for (let i = start; i < end && !truncated; i++) {
            const line = rows[i]!;
            append(prefix + line + (line.endsWith('\n') ? '' : '\n\\ No newline at end of file\n'));
        }
    };
    const range = (start:number, end:number) => `${start === end ? start : start + 1},${end - start}`;
    for (let i = 0; i < changes.length && !truncated;) {
        const first = changes[i]!;
        let stop = i + 1;
        while (stop < changes.length && changes[stop]!.oldStart - changes[stop-1]!.oldEnd <= 6) stop++;
        const last = changes[stop-1]!;
        const oldStart = Math.max(0, first.oldStart - 3), newStart = Math.max(0, first.newStart - 3);
        const oldEnd = Math.min(old.length, last.oldEnd + 3), newEnd = Math.min(next.length, last.newEnd + 3);
        append(`@@ -${range(oldStart,oldEnd)} +${range(newStart,newEnd)} @@\n`);
        let cursor = oldStart;
        for (; i < stop; i++) {
            const change = changes[i]!;
            add(' ', old, cursor, change.oldStart);
            add('-', old, change.oldStart, change.oldEnd);
            add('+', next, change.newStart, change.newEnd);
            cursor = change.oldEnd;
        }
        add(' ', old, cursor, oldEnd);
    }
    return {text: patch, truncated, path};
}
