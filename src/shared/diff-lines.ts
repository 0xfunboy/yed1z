export interface DiffLine {
    text: string;
    kind: 'meta' | 'hunk' | 'remove' | 'add' | 'context';
    old?: number;
    next?: number;
}

export type DiffSelection = {first:number;last:number} & (
    {evidenceId:string;path:string} | {artifactId:string}
);

export function diffLines(patch: string): DiffLine[] {
    const lines = patch.split('\n');
    if (lines.at(-1) === '') lines.pop();
    return [...parseDiffLines(lines)];
}

export function* parseDiffLines(lines:readonly string[]): Generator<DiffLine> {
    let old = 0, next = 0, oldLeft = 0, newLeft = 0;
    for (const text of lines) {
        const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(text);
        if (hunk) {
            old = Number(hunk[1]); next = Number(hunk[3]);
            oldLeft = Number(hunk[2] ?? 1); newLeft = Number(hunk[4] ?? 1);
            yield {text, kind:'hunk'}; continue;
        }
        if (oldLeft && text.startsWith('-')) { oldLeft--; yield {text,kind:'remove',old:old++}; continue; }
        if (newLeft && text.startsWith('+')) { newLeft--; yield {text,kind:'add',next:next++}; continue; }
        if (newLeft && oldLeft && text.startsWith(' ')) {
            oldLeft--; newLeft--; yield {text,kind:'context',old:old++,next:next++}; continue;
        }
        yield {text,kind:'meta'};
    }
}
