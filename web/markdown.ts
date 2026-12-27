import { appendFileText, fileLink, fileReference, type ChatLinks } from './chat/file-links.ts';
import { restoreActivityFilter } from './chat/activity-filter.ts';
import { preserveStepOutputs } from './chat/action-preview.ts';
import { preserveMessageImages } from './chat/image-preview.ts';
import { publicWebUrl } from '../src/shared/web-source.ts';
import { Lexer, Tokenizer, type MarkedToken, type Token, type Tokens } from 'marked';

type InlineImage = (href: string, alt: string) => HTMLElement | undefined;
type RenderMode = {web: true} | {web: false; inlineImage?: InlineImage; links?: ChatLinks; inLink?: boolean};

export function renderMarkdown(document: Document, text: string, inlineImage?: InlineImage, links?: ChatLinks): DocumentFragment {
  return renderBlocks(document, text, {web:false, inlineImage, links});
}

/** Source text cannot attach images or turn a private destination into an active link. */
export function renderWebMarkdown(document: Document, text: string): DocumentFragment {
  return renderBlocks(document, text, {web:true});
}

/** Providers sometimes omit the space between prose and a citation, or
 * between consecutive citations. Work on rendered inline boundaries only,
 * leaving punctuation, URLs, code contents and the original Markdown intact. */
export function spaceWebLinks(content: DocumentFragment): DocumentFragment {
  const needsSpace = (link: HTMLAnchorElement, before: boolean) => {
    let edge: Node = link;
    while (!(before ? edge.previousSibling : edge.nextSibling) && edge.parentElement?.matches('strong,em,del')) {
      edge = edge.parentElement;
    }
    let neighbour = before ? edge.previousSibling : edge.nextSibling;
    while (neighbour && ['STRONG','EM','DEL'].includes(neighbour.nodeName)) {
      neighbour = before ? neighbour.lastChild : neighbour.firstChild;
    }
    if (neighbour?.nodeName === 'A') return true;
    if (neighbour?.nodeName !== '#text' && neighbour?.nodeName !== 'CODE') return false;
    return (before ? /[\p{L}\p{N}\p{M}.,;:!?]$/u : /^[\p{L}\p{N}\p{M}]/u).test(neighbour.textContent ?? '');
  };
  for (const link of content.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    const label = link.textContent ?? '';
    if (!/^\s/u.test(label) && needsSpace(link,true)) link.before(' ');
    if (!/\s$/u.test(label) && needsSpace(link,false)) link.after(' ');
  }
  return content;
}

const streamingBlocks = new WeakMap<HTMLElement, Array<{type: string; raw: string}>>();
const singleBlock = new Set(['paragraph', 'heading', 'blockquote', 'list', 'code', 'table', 'hr']);

/** Re-lex the complete answer so later tokens can finish an earlier table,
 * heading or link. Only rebuild the changed suffix of ordinary block markup.
 * Reference definitions can affect any preceding block, so they bypass reuse. */
export function updateStreamingMarkdown(body: HTMLElement, text: string, links?: ChatLinks): boolean {
  const document = body.ownerDocument;
  const content = document.createDocumentFragment();
  const previous = streamingBlocks.get(body);
  let current = body.firstChild;
  let blocks: {type: string; raw: string}[] | undefined;
  try {
    const parsed = Lexer.lex(text, { gfm: true, tokenizer: new ChatTokenizer() });
    const visible = parsed.filter(token => token.type !== 'space' && token.type !== 'def');
    let skip = 0;
    if (!Object.keys(parsed.links).length && visible.every(token => singleBlock.has(token.type))) {
      blocks = visible.map(({type,raw})=>({type,raw}));
      if (previous && previous.length === body.childNodes.length) {
        while (current && skip < blocks.length && previous[skip]?.type === blocks[skip].type && previous[skip].raw === blocks[skip].raw) {
          current = current.nextSibling;
          skip++;
        }
      }
    }
    appendTokens(document, content, visible.slice(skip), {web:false, links});
    spaceWebLinks(content);
    if (!skip && !content.childElementCount) return false;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
  while (current && content.firstChild?.isEqualNode(current)) {
    current = current.nextSibling;
    content.firstChild.remove();
  }
  // A changing table may hold focus or a horizontal reading position.
  // Delegate that transition to replaceMessagePreservingTables.
  for (let node = current; node; node = node.nextSibling) {
    if (node.nodeType !== 1) continue;
    const element = node as Element;
    if (element.classList.contains('message-table-scroll') || element.querySelector('.message-table-scroll')) return false;
  }
  if (blocks) streamingBlocks.set(body, blocks);
  else streamingBlocks.delete(body);
  while (current) {
    const next = current.nextSibling;
    current.remove();
    current = next;
  }
  if (content.firstChild) body.append(content);
  return true;
}

/** Use Marked only for tokenization. No provider or user text is parsed as HTML. */
function renderBlocks(document: Document, text: string, mode: RenderMode): DocumentFragment {
  const fragment = document.createDocumentFragment();
  try {
    const tokens = Lexer.lex(text, { gfm: true, tokenizer: new ChatTokenizer() });
    appendTokens(document, fragment, tokens, mode);
  } catch (error) {
    // Deeply nested markup must not stop the rest of the conversation from rendering.
    if (!(error instanceof RangeError)) throw error;
    const fallback = document.createElement('p');
    fallback.textContent = text;
    fragment.replaceChildren(fallback);
  }
  return fragment;
}

function externalLink(document: Document, url: URL): HTMLAnchorElement {
  const anchor = document.createElement('a');
  anchor.href = url.href;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  return anchor;
}

function appendTokens(document: Document, parent: HTMLElement | DocumentFragment, tokens: Token[], mode: RenderMode): void {
  for (let i=0;i<tokens.length;i++) {
    const token=tokens[i] as MarkedToken;
    switch (token.type) {
      case 'space':
      case 'def':
        break;
      case 'heading':
      case 'paragraph':
      case 'blockquote':
      case 'strong':
      case 'em':
      case 'del':
      case 'list_item': {
        const tag = token.type === 'heading' ? 'h' + Math.min(6, token.depth + 1)
          : token.type === 'paragraph' ? 'p' : token.type === 'list_item' ? 'li' : token.type;
        const element = document.createElement(tag);
        appendTokens(document, element, token.tokens, mode);
        parent.append(element);
        break;
      }
      case 'list': {
        const list = document.createElement(token.ordered ? 'ol' : 'ul');
        if (token.ordered && token.start !== 1) list.setAttribute('start', String(token.start));
        appendTokens(document, list, token.items, mode);
        parent.append(list);
        break;
      }
      case 'checkbox':
        parent.append(token.checked ? '☑ ' : '☐ ');
        break;
      case 'br':
      case 'hr':
        parent.append(document.createElement(token.type));
        break;
      case 'code': {
        const pre = document.createElement('pre');
        const code = document.createElement('code');
        if (token.lang && /^[a-z0-9#+.-]{1,25}$/i.test(token.lang)) code.dataset.language = token.lang;
        code.textContent = codeText(token);
        pre.append(code);
        parent.append(pre);
        break;
      }
      case 'codespan': {
        const code = document.createElement('code');
        code.textContent = token.text;
        if (!mode.web && !mode.inLink) {
          const url = /^https?:\/\/[^\s]+$/i.test(token.text) && URL.parse(token.text);
          const file = mode.links && fileReference(token.text,mode.links.root,'code');
          const link = url && !url.username && !url.password ? externalLink(document,url)
            : file && mode.links ? fileLink(document,mode.links,file) : undefined;
          if (link) {
            link.append(code);
            parent.append(link);
            break;
          }
        }
        parent.append(code);
        break;
      }
      case 'image': {
        if (mode.web) {
          parent.append(token.text);
          break;
        }
        const image = mode.inlineImage?.(token.href, token.text);
        const file = !image && mode.links && fileReference(token.href,mode.links.root,'link');
        if (file && mode.links) {
          const link = fileLink(document,mode.links,file);
          link.textContent = token.text || file.path;
          parent.append(link);
          break;
        }
        // Keep unknown URLs inert. Never dump a rejected binary payload into the transcript.
        parent.append(image ?? (/^data:/i.test(token.href) ? token.text || (document.documentElement.lang === 'en' ? 'Image unavailable' : 'Immagine non disponibile') : token.raw));
        break;
      }
      case 'link': {
        const url = mode.web ? publicWebUrl(token.href) : URL.parse(token.href);
        if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
          if (!mode.web && mode.links) {
            const file = fileReference(token.href,mode.links.root,'link');
            if (file) {
              const link = fileLink(document,mode.links,file);
              appendTokens(document,link,token.tokens,{web:false,inLink:true});
              if (!link.textContent) link.textContent = file.path;
              parent.append(link);
              break;
            }
          }
          parent.append(mode.web ? token.text : token.raw);
          break;
        }
        const anchor = externalLink(document,url);
        appendTokens(document, anchor, token.tokens, mode.web ? mode : {web:false,inLink:true});
        if (!anchor.textContent?.trim() && !anchor.childElementCount) anchor.textContent = url.hostname;
        parent.append(anchor);
        break;
      }
      case 'table':
        parent.append(renderTable(document, token, mode));
        break;
      case 'text':
      case 'escape':
        if (token.type === 'text' && token.tokens) appendTokens(document, parent, token.tokens, mode);
        else if (!mode.web && mode.links && (token.type === 'text' || token.raw === '\\\\')) {
          // Marked splits e.g. C:\Games\_assets and C:\Games\.gitignore at
          // an escaped punctuation mark. Rejoin only Windows path segments,
          // including a leading UNC marker so a rejected share stays inert.
          let text = token.type === 'escape' ? token.raw : token.text;
          if (token.type === 'escape' || /[a-z]:\\/i.test(text)) {
            while (i+1<tokens.length) {
              const next=tokens[i+1]!;
              if (next.type === 'text' && !next.tokens) text+=next.text;
              else if (next.type === 'escape' && /^\\[._\\-]/u.test(next.raw)) text+=next.raw;
              else break;
              i++;
            }
          }
          appendFileText(parent,text,mode.links);
        }
        else parent.append(token.text);
        break;
      default:
        // Includes raw HTML and unknown extensions, even inside links or tables.
        parent.append(token.raw);
    }
  }
}

/** Keep the exact body for display and clipboard, including blank lines while streaming.
 * The HTML-oriented lexer normalizes the final newline of a fenced block. */
function codeText(token: Tokens.Code): string {
  const opening = /^ {0,3}(`{3,}|~{3,})[^\n]*\n/.exec(token.raw);
  if (!opening || token.codeBlockStyle === 'indented') return token.text;
  const closing = /\n {0,3}(`{3,}|~{3,})[ \t]*\n?$/.exec(token.raw);
  const end = closing && closing[1].startsWith(opening[1]) ? closing.index : undefined;
  return token.raw.slice(opening[0].length, end);
}

function renderTable(document: Document, token: Tokens.Table, mode: RenderMode): HTMLElement {
  const table = document.createElement('table');
  const appendRow = (row: HTMLTableRowElement, values: Tokens.TableCell[]) => {
    for (const value of values) {
      const cell = document.createElement(value.header ? 'th' : 'td');
      if (value.header) cell.scope = 'col';
      if (value.align) cell.dataset.align = value.align;
      appendTokens(document, cell, value.tokens, mode);
      row.append(cell);
    }
  };
  appendRow(table.createTHead().insertRow(), token.header);
  const tbody = table.createTBody();
  for (const values of token.rows) appendRow(tbody.insertRow(), values);
  const scroll = document.createElement('div');
  scroll.className = 'message-table-scroll';
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'group');
  scroll.setAttribute('aria-label', document.documentElement.lang === 'en' ? 'Table' : 'Tabella');
  scroll.append(table);
  return scroll;
}

class ChatTokenizer extends Tokenizer {
  // Assistants often emit a separator against the preceding paragraph.
  override lheading(source: string): Tokens.Heading | undefined {
    const underline = this.rules.block.lheading.exec(source)?.[2];
    if (underline && !underline.startsWith('---')) return super.lheading(source);
  }

  // Chat tables accept literal pipes inside code and stop at the first line of prose.
  override table(source: string): Tokens.Table | undefined {
    const first = source.indexOf('\n');
    if (first < 0 || !source.slice(0, first).includes('|')) return;
    let end = source.indexOf('\n', first + 1);
    if (end < 0) end = source.length;
    const separator = source.slice(first + 1, end);
    if (!/^[\s:|-]+$/.test(separator)) return;
    const marks = splitRow(separator);
    if (!marks.length || marks.length > 64 || !marks.every(mark => /^:?-+:?$/.test(mark))) return;
    const headers = splitRow(source.slice(0, first));
    if (headers.length !== marks.length) return;
    const align: Tokens.Table['align'] = marks.map(mark => mark.endsWith(':')
      ? mark.startsWith(':') ? 'center' : 'right' : mark.startsWith(':') ? 'left' : null);
    const cells = (values: string[], header: boolean) => align.map((position, index) => {
      const text = values[index] ?? '';
      return {text, tokens: this.lexer.inline(text), header, align: position};
    });
    const header = cells(headers, true);
    const rows: Tokens.TableCell[][] = [];
    while (end < source.length) {
      const next = source.indexOf('\n', end + 1);
      const line = source.slice(end + 1, next < 0 ? undefined : next);
      if (!line.includes('|') || /^ {0,3}(?:```|~~~|#{1,6}\s|>\s|[-*+]\s|\d+[.)]\s)/.test(line)) break;
      rows.push(cells(splitRow(line), false));
      end += line.length + 1;
    }
    return { type: 'table', header, align, rows, raw: source.slice(0, end) };
  }
}

function splitRow(line: string): string[] {
  const cells: string[] = [];
  let value = '', codeFence = 0, delimiterAtEnd = false;
  const row = line.trim();
  for (let i = row.startsWith('|') ? 1 : 0; i < row.length; i++) {
    const char = row[i]!;
    if (char === '\\' && row[i + 1] === '|') {
      value += '|'; i++;
    } else if (char === '\\' && !codeFence && row[i + 1] === '`') {
      value += '\\`'; i++;
    } else if (char === '`') {
      const start = i;
      while (row[i + 1] === '`') i++;
      const size = i - start + 1;
      if (!codeFence) codeFence = size;
      else if (size === codeFence) codeFence = 0;
      value += row.slice(start, i + 1);
    } else if (char === '|' && !codeFence) {
      cells.push(value.trim()); value = '';
      delimiterAtEnd = i === row.length - 1;
    } else {
      value += char;
    }
  }
  if (!delimiterAtEnd) cells.push(value.trim());
  return cells;
}

// Loading an earlier search can insert tables before the one being read.
// Scope ordinals to the search receipt so identically headed tables stay distinct.
function messageTables(root: HTMLElement) {
  const counts = new Map<string,number>();
  const tables = new Map<string,HTMLElement>();
  for (const table of root.querySelectorAll<HTMLElement>('.message-table-scroll')) {
    const group = table.closest<HTMLElement>('.message-web-sources')?.dataset.traceKey ?? '';
    const index = counts.get(group) ?? 0;
    tables.set(group + ':' + index,table);
    counts.set(group,index + 1);
  }
  return tables;
}

/** Keep focus and reading positions across streamed replies and activity updates. */
export function replaceMessagePreservingTables(current: HTMLElement, replacement: HTMLElement, sameWorkspace = true): void {
  const positions: { viewport: HTMLElement; left: number; focus?: HTMLElement }[] = [];
  const nextTables = messageTables(replacement);
  const active = current.ownerDocument.activeElement;
  const completed = current.hasAttribute('data-turn-pending') && !replacement.hasAttribute('data-turn-pending');
  for (const [index, previous] of messageTables(current)) {
    if (completed && previous.closest('details[data-trace-key]')) continue;
    const focused = previous.contains(active);
    if (!previous.scrollLeft && !focused) continue;
    const viewport = nextTables.get(index);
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
  const outputs: { element: HTMLElement; top: number; left: number }[] = [];
  let traceFocus: HTMLElement | null = sameWorkspace ? preserveMessageImages(current, replacement) ?? null : null;
  for (const panel of replacement.querySelectorAll<HTMLDetailsElement>('details[data-trace-key]')) {
    const key = panel.dataset.traceKey;
    const live = panel.hasAttribute('data-live-progress');
    let previous = previousTrace.get(key);
    if (!previous && sameWorkspace && (key === 'summary-' || key === 'processing')) {
      // The first public summary replaces the generic progress indicator in place.
      const alternate = previousTrace.get(key === 'summary-' ? 'processing' : 'summary-');
      if (alternate?.hasAttribute('data-live-progress')) previous = alternate;
    }
    // Only the transition closes all disclosures. A reader can reopen them
    // immediately and subsequent refreshes preserve that choice as usual.
    if (completed || (previous?.hasAttribute('data-live-progress') && !live && current.hasAttribute('data-activity-run-id'))) {
      panel.open = false;
      if (!traceFocus && previous?.contains(active)) traceFocus = panel.querySelector('summary');
      continue;
    }
    const viewport = panel.querySelector<HTMLElement>(':scope > .trace-summary');
    const old = viewport && sameWorkspace && previous?.open ? previous.querySelector<HTMLElement>(':scope > .trace-summary') : null;
    // The conversation owns vertical scrolling. Only individual command
    // outputs can have a separate reading position.
    if (old) for (const element of old.querySelectorAll<HTMLElement>('.trace-output,.trace-shell')) {
      if (element.scrollTop || element.scrollLeft) outputs.push({element,top:element.scrollTop,left:element.scrollLeft});
    }
    if (viewport && sameWorkspace && previous) traceFocus = preserveStepOutputs(previous,viewport) ?? traceFocus;
    if (previous?.hasAttribute('data-live-progress')) {
      if (sameWorkspace && !panel.contains(traceFocus)) panel.open = previous.open;
    } else if (previous?.open) {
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
      if (sameWorkspace && panel.classList.contains('message-web-sources') && active?.tagName === 'A' && previous.contains(active)) {
        const index = Array.from(previous.querySelectorAll('a')).findIndex(link => link === active);
        const link = panel.querySelectorAll('a')[index];
        traceFocus = link?.getAttribute('href') === active.getAttribute('href') ? link : panel.querySelector('summary');
      }
    }
    if (previous?.firstElementChild === active) traceFocus = panel.querySelector('summary');
    if (sameWorkspace && panel.open && active && active.parentElement === previous && active.classList.contains('turn-collapse'))
      traceFocus = panel.querySelector(':scope > .turn-collapse');
  }
  if (sameWorkspace && !completed) traceFocus = restoreActivityFilter(current,replacement) ?? traceFocus;
  const previousMeasures = current.querySelector('.message-measure-toggle');
  const nextMeasures = replacement.querySelector<HTMLButtonElement>('.message-measure-toggle');
  const measuresPanel = replacement.querySelector<HTMLElement>('.measure-details');
  if (nextMeasures && measuresPanel && previousMeasures) {
    if (previousMeasures.getAttribute('aria-expanded') === 'true') {
      nextMeasures.setAttribute('aria-expanded', 'true');
      measuresPanel.hidden = false;
    }
    if (active === previousMeasures) traceFocus = nextMeasures;
    if (!measuresPanel.hidden && active?.matches('.measure-details > .turn-collapse') && current.contains(active))
      traceFocus = measuresPanel.querySelector('.turn-collapse');
  }
  current.replaceWith(replacement);
  traceFocus?.focus({preventScroll:true});
  for (const {element,top,left} of outputs) {
    element.scrollTop = top;
    element.scrollLeft = left;
  }
  for (const { viewport, left, focus } of positions) {
    focus?.focus({ preventScroll: true });
    viewport.scrollLeft = left;
  }
}
