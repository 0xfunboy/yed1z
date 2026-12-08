/** Render recorded unified diffs as inert text. Page the preview so a large
 * release patch cannot create tens of thousands of DOM nodes at once. */
export function diffView(document: Document, patch: string): HTMLElement {
    const en = document.documentElement.lang === 'en';
    const panel = document.createElement('section');
    panel.className = 'trace-diff';
    const viewport = document.createElement('div');
    viewport.className = 'trace-diff-scroll';
    viewport.tabIndex = 0; viewport.setAttribute('role', 'region');
    viewport.setAttribute('aria-label', en ? 'Unified diff, old and new line numbers' : 'Diff unificato, numeri di riga prima e dopo');
    const lines = patch.split('\n');
    if (lines.at(-1) === '') lines.pop();
    const more = document.createElement('button');
    more.type = 'button'; more.className = 'button small subtle';
    let index = 0, old = 0, next = 0, oldLeft = 0, newLeft = 0;
    function page(): void {
        const batch = document.createDocumentFragment(), end = Math.min(lines.length, index + 350);
        for (; index < end; index++) {
            const line = lines[index]!;
            const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
            let kind = 'meta', left = '', right = '';
            if (hunk) {
                old = Number(hunk[1]); next = Number(hunk[3]);
                oldLeft = Number(hunk[2] ?? 1); newLeft = Number(hunk[4] ?? 1); kind = 'hunk';
            } else if (oldLeft > 0 && line.startsWith('-')) {
                left = String(old++); oldLeft--; kind = 'remove';
            } else if (newLeft > 0 && line.startsWith('+')) {
                right = String(next++); newLeft--; kind = 'add';
            } else if (newLeft > 0 && oldLeft > 0 && line.startsWith(' ')) {
                left = String(old++); right = String(next++); oldLeft--; newLeft--; kind = 'context';
            }
            const row = document.createElement('div'); row.className = 'trace-line ' + kind;
            const a = document.createElement('span'), b = document.createElement('span'), code = document.createElement('code');
            a.textContent = left; b.textContent = right; code.textContent = line;
            row.append(a, b, code); batch.append(row);
        }
        viewport.append(batch);
        more.hidden = index === lines.length;
        more.textContent = en ? `Show more lines (${index}/${lines.length})` : `Altre righe (${index}/${lines.length})`;
    }
    more.addEventListener('click', page);
    panel.append(viewport, more); page(); return panel;
}
