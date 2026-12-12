/** Deliberately small Markdown renderer. HTML, images and executable links are never interpreted. */
export function renderMarkdown(document: Document, text: string): DocumentFragment {
  const fragment = document.createDocumentFragment();
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!;
    if (line.startsWith('```')) {
      const language = line.slice(3).trim(); const body: string[] = []; index++;
      while (index < lines.length && !lines[index]!.startsWith('```')) body.push(lines[index++]!);
      if (index < lines.length) index++;
      const pre = document.createElement('pre'); const code = document.createElement('code');
      if (/^[a-z0-9+-]{1,25}$/i.test(language)) code.dataset.language = language;
      code.textContent = body.join('\n'); pre.append(code); fragment.append(pre); continue;
    }
    if (!line.trim()) { index++; continue; }
    const heading = /^(#{1,4})\s+(.+)$/.exec(line);
    if (heading) {
      const element = document.createElement(`h${Math.min(4, heading[1]!.length + 1)}`);
      inline(document, element, heading[2]!); fragment.append(element); index++; continue;
    }
    const list = /^(?:[-*+]\s+|\d+[.)]\s+)(.+)$/.exec(line);
    if (list) {
      const ordered = /^\d/.test(line); const element = document.createElement(ordered ? 'ol' : 'ul');
      while (index < lines.length) {
        const match = /^(?:[-*+]\s+|\d+[.)]\s+)(.+)$/.exec(lines[index]!); if (!match) break;
        const item = document.createElement('li'); inline(document, item, match[1]!); element.append(item); index++;
      }
      fragment.append(element); continue;
    }
    if (line.startsWith('> ')) {
      const quote = document.createElement('blockquote'); inline(document, quote, line.slice(2)); fragment.append(quote); index++; continue;
    }
    const columns = tableColumns(line, lines[index + 1]);
    if (columns) {
      const table = document.createElement('table');
      const headers = splitRow(line);
      const appendCells = (row: HTMLTableRowElement, values: string[], header = false) => {
        for (const [position, align] of columns.entries()) {
          const cell = document.createElement(header ? 'th' : 'td');
          if (header) cell.scope = 'col';
          if (align) cell.dataset.align = align;
          inline(document, cell, values[position] ?? '');
          row.append(cell);
        }
      };
      appendCells(table.createTHead().insertRow(), headers, true);
      const tbody = table.createTBody();
      index += 2;
      while (index < lines.length && lines[index]!.includes('|') && !blockStart.test(lines[index]!)) {
        appendCells(tbody.insertRow(), splitRow(lines[index++]!));
      }
      const scroll = document.createElement('div');
      scroll.className = 'message-table-scroll';
      scroll.tabIndex = 0;
      scroll.setAttribute('role', 'group');
      scroll.setAttribute('aria-label', document.documentElement.lang === 'en' ? 'Table' : 'Tabella');
      scroll.append(table);
      fragment.append(scroll);
      continue;
    }
    const paragraph = document.createElement('p'); const body: string[] = [line]; index++;
    while (index < lines.length && lines[index]!.trim() && !blockStart.test(lines[index]!) && !tableColumns(lines[index]!, lines[index + 1])) body.push(lines[index++]!);
    inline(document, paragraph, body.join('\n')); fragment.append(paragraph);
  }
  return fragment;
}

/** Repainting a streamed reply replaces its tables. Keep the reader at the same column. */
export function replaceMessagePreservingTables(current: HTMLElement, replacement: HTMLElement, sameWorkspace = true): void {
  const positions: { viewport: HTMLElement; left: number; focus?: HTMLElement }[] = [];
  const nextTables = replacement.querySelectorAll<HTMLElement>('.message-table-scroll');
  const active = current.ownerDocument.activeElement;
  for (const [index, previous] of current.querySelectorAll<HTMLElement>('.message-table-scroll').entries()) {
    const focused = previous.contains(active);
    if (!previous.scrollLeft && !focused) continue;
    const viewport = nextTables[index];
    if (!viewport || !previous.querySelector('thead')?.isEqualNode(viewport.querySelector('thead'))) continue;
    let focus = focused ? viewport : undefined;
    if (focused && active?.tagName === 'A') {
      const links = Array.from(previous.querySelectorAll('a'));
      const target = viewport.querySelectorAll('a')[links.findIndex(link => link === active)];
      if (target?.getAttribute('href') === active.getAttribute('href')) focus = target;
    }
    positions.push({ viewport, left: previous.scrollLeft, focus });
  }
  const previousTrace = new Map(Array.from(current.querySelectorAll<HTMLDetailsElement>('details[data-trace-key]')).map(panel => [panel.dataset.traceKey, panel]));
  let traceFocus: HTMLElement | null = null;
  for (const panel of replacement.querySelectorAll<HTMLDetailsElement>('details[data-trace-key]')) {
    const previous = previousTrace.get(panel.dataset.traceKey);
    if (previous?.open) {
      // The authorized run still references this immutable receipt. Preserve its
      // paged diff and scrolling when an unrelated tool update rerenders the turn.
      const source = previous.querySelector<HTMLElement>(':scope > .trace-receipt[data-loaded]');
      const target = panel.querySelector<HTMLElement>(':scope > .trace-receipt');
      if (sameWorkspace && source && target && source.lang === target.lang && source.dataset.receiptId === target.dataset.receiptId) {
        if (source.contains(active)) traceFocus = active as HTMLElement;
        target.replaceChildren(...Array.from(source.childNodes));
        target.dataset.loaded = 'true';
      }
      panel.open = true;
    }
    if (previous?.firstElementChild === active) traceFocus = panel.querySelector('summary');
  }
  const previousMeasures = current.querySelector('.message-measure-toggle');
  const nextMeasures = replacement.querySelector<HTMLButtonElement>('.message-measure-toggle');
  const measuresPanel = replacement.querySelector<HTMLElement>('.measure-details');
  if (nextMeasures && measuresPanel && previousMeasures) {
    if (previousMeasures.getAttribute('aria-expanded') === 'true') {
      nextMeasures.setAttribute('aria-expanded', 'true');
      measuresPanel.hidden = false;
    }
    if (active === previousMeasures) traceFocus = nextMeasures;
  }
  current.replaceWith(replacement);
  traceFocus?.focus({preventScroll:true});
  for (const { viewport, left, focus } of positions) {
    focus?.focus({ preventScroll: true });
    viewport.scrollLeft = left;
  }
}

const blockStart = /^(?:```|#{1,4}\s|>\s|[-*+]\s|\d+[.)]\s)/;

function splitRow(line: string): string[] {
  const cells: string[] = [];
  let value = '', code = false, delimiterAtEnd = false;
  const row = line.trim();
  for (let i = row.startsWith('|') ? 1 : 0; i < row.length; i++) {
    const char = row[i]!;
    if (char === '\\' && row[i + 1] === '|') {
      value += '|'; i++;
    } else if (char === '|' && !code) {
      cells.push(value.trim()); value = '';
      delimiterAtEnd = i === row.length - 1;
    } else {
      if (char === '`') code = !code;
      value += char;
    }
  }
  if (!delimiterAtEnd) cells.push(value.trim());
  return cells;
}

function tableColumns(header: string, separator?: string): string[] | undefined {
  if (!header.includes('|') || !separator || !/^[\s:|-]+$/.test(separator)) return;
  const marks = splitRow(separator);
  if (!marks.length || marks.length > 64 || !marks.every(mark => /^:?-+:?$/.test(mark)) || marks.length !== splitRow(header).length) return;
  return marks.map(mark => mark.endsWith(':') ? mark.startsWith(':') ? 'center' : 'right' : mark.startsWith(':') ? 'left' : '');
}

function inline(document: Document, parent: HTMLElement, text: string): void {
  const expression = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^\s)]+\))/g;
  let previous = 0; let match: RegExpExecArray | null;
  while ((match = expression.exec(text))) {
    parent.append(document.createTextNode(text.slice(previous, match.index)));
    const token = match[0];
    if (token.startsWith('`')) { const code = document.createElement('code'); code.textContent = token.slice(1, -1); parent.append(code); }
    else if (token.startsWith('**')) { const strong = document.createElement('strong'); strong.textContent = token.slice(2, -2); parent.append(strong); }
    else {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)!;
      try {
        const url = new URL(link[2]!);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Unsafe URL');
        const anchor = document.createElement('a'); anchor.textContent = link[1]!; anchor.href = url.href;
        anchor.target = '_blank'; anchor.rel = 'noopener noreferrer'; parent.append(anchor);
      } catch { parent.append(document.createTextNode(token)); }
    }
    previous = expression.lastIndex;
  }
  parent.append(document.createTextNode(text.slice(previous)));
}
