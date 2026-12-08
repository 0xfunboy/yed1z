const opening = '<tool_call>';
const closing = '</tool_call>';
const maxBlockCharacters = 64_000;
const maxBlocks = 8;

/** Separate bare tool envelopes from visible prose, preserving Markdown code.
 * The caller still has to validate the extracted protocol and its authority. */
export function localToolAnswerStream(deliver: (chunk: string) => void) {
    let mode: 'prefix' | 'line' | 'fence' | 'tool' = 'prefix';
    let prefix = '', fence = '', fenceLine = '';
    let tail = '', block = '';
    let inline = 0, backticks = 0, escaped = false;
    let truncated = false;
    const blocks: string[] = [];

    function prose(part: string): void {
        for (const character of part) {
            if (character === '`' && !escaped) {
                backticks++;
                continue;
            }
            if (backticks) {
                if (!inline || inline === backticks) inline = inline ? 0 : backticks;
                backticks = 0;
            }
            escaped = !inline && character === '\\' && !escaped;
        }
        deliver(part);
    }

    function write(chunk: string): void {
        while (chunk) {
            if (mode === 'tool') {
                const preceding = tail.length;
                const end = (tail + chunk).indexOf(closing);
                const used = end < 0 ? chunk.length : end + closing.length - preceding;
                const part = chunk.slice(0, used);
                tail = (tail + part).slice(1 - closing.length);
                if (!truncated && block.length + part.length <= maxBlockCharacters) block += part;
                else truncated = true;
                chunk = chunk.slice(used);
                if (end < 0) continue;
                if (!truncated && blocks.length < maxBlocks) blocks.push(block.slice(0, -closing.length));
                else truncated = true;
                tail = block = '';
                mode = 'prefix';
                continue;
            }
            if (mode === 'line' || mode === 'fence') {
                const end = chunk.indexOf('\n');
                const used = end < 0 ? chunk.length : end + 1;
                const part = chunk.slice(0, used);
                if (fence || mode === 'fence') deliver(part);
                else prose(part);
                chunk = chunk.slice(used);
                if (mode === 'fence') {
                    if (fenceLine.length <= 512) fenceLine += part.slice(0, 513);
                    if (end < 0) continue;
                    const match = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)/u.exec(fenceLine);
                    if (!fence && match) fence = match[1]!;
                    else if (match && match[1]![0] === fence[0] && match[1]!.length >= fence.length && !match[2]!.trim() && fenceLine.length <= 512) fence = '';
                    fenceLine = '';
                }
                if (end >= 0) mode = 'prefix';
                continue;
            }

            const first = chunk[0]!;
            chunk = chunk.slice(1);
            prefix += first;
            if (first === '\n') {
                if (fence) deliver(prefix);
                else prose(prefix);
                prefix = '';
                continue;
            }
            const head = prefix.replace(/^ {0,3}/u, '');
            if (!head) continue;
            if (/^(?:`{1,2}|~{1,2})$/u.test(head)) continue;
            if (head === '```' || head === '~~~') {
                inline = backticks = 0;
                escaped = false;
                fenceLine = prefix;
                deliver(prefix);
                prefix = '';
                mode = 'fence';
                continue;
            }
            if (!fence && !inline && opening.startsWith(head)) {
                if (head === opening) { prefix = ''; mode = 'tool'; }
                continue;
            }
            if (fence) deliver(prefix);
            else prose(prefix);
            prefix = '';
            mode = 'line';
        }
    }

    function finish() {
        if (mode === 'tool' || (!fence && !inline && prefix.trimStart().startsWith('<tool') && opening.startsWith(prefix.trimStart()))) truncated = true;
        else if (prefix) deliver(prefix);
        prefix = '';
        return { blocks, truncated };
    }
    return { write, finish };
}

export function localToolAnswer(value: string) {
    let text = '';
    const stream = localToolAnswerStream(chunk => { text += chunk; });
    stream.write(value);
    const protocol = stream.finish();
    return { text, ...protocol };
}
