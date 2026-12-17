import { renderWebMarkdown } from '../markdown.ts';
import { createIcon, type IconName } from '../ui/icons.ts';
import type { WorkspaceFile } from '../../src/workbench-types.ts';

type Translate = (it: string, en: string) => string;
export type Position = {line?:number; column?:number};

const languages: Record<string, string> = {
  ts:'TypeScript',tsx:'TypeScript',mts:'TypeScript',js:'JavaScript',jsx:'JavaScript',mjs:'JavaScript',cjs:'JavaScript',
  json:'JSON',jsonc:'JSON',py:'Python',gd:'GDScript',cs:'C#',cpp:'C++',c:'C',rs:'Rust',go:'Go',java:'Java',
  sh:'Shell',ps1:'PowerShell',bash:'Shell',yml:'YAML',yaml:'YAML',css:'CSS',md:'Markdown',markdown:'Markdown',
};
const keywords = new Set(('abstract as async await break case catch class const continue def default do elif else enum export extends false finally for from func function if implements import in interface is let match namespace new None null of pass private public raise readonly return signal static struct super switch this throw true try type typeof undefined using var void while yield').split(' '));

// Colour only plain tokens. The input stays text, including HTML, SVG and untrusted code.
// Limit DOM work for generated files and long minified lines.
function paint(target: HTMLElement, value: string, hashComments: boolean, remaining: {tokens:number}) {
  if (value.length > 2000 || remaining.tokens <= 0) { target.textContent = value; return; }
  const tokens = /\/\/|#|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|\b(?:0x[\da-fA-F]+|\d+(?:\.\d+)?)\b|[A-Za-z_$][\w$]*/g;
  let start = 0;
  for (const match of value.matchAll(tokens)) {
    const word = match[0], at = match.index;
    const comment = hashComments ? word === '#' : word === '//';
    const kind = comment ? 'comment' : /^["'`]/.test(word) ? 'string' : /^\d/.test(word) ? 'number'
      : keywords.has(word) ? 'keyword' : value[at+word.length] === '(' ? 'call' : '';
    if (!kind) continue;
    if (start < at) target.append(value.slice(start,at));
    const token = target.ownerDocument.createElement('span');
    token.className = 'wb-token-'+kind;
    start = comment ? value.length : at+word.length;
    token.textContent = value.slice(at,start);
    target.append(token);
    if (--remaining.tokens === 0 || comment) break;
  }
  if (start < value.length) target.append(value.slice(start));
}

export function sourceView(doc: Document, file: WorkspaceFile, t: Translate, ref?: Position) {
  const view = doc.createElement('section');
  view.className = 'wb-reader';
  const actions = doc.createElement('div');
  actions.className = 'wb-reader-controls';
  const text = doc.createElement('pre');
  text.className = 'wb-code';
  text.tabIndex = 0;
  text.setAttribute('aria-label', t('Contenuto del file','File content'));
  const lines = doc.createElement('span');
  lines.className = 'wb-reader-lines';
  text.append(lines);
  // Grid layout adds line breaks to the browser's plain-text clipboard output.
  // A DOM range keeps exactly the original characters, without the gutter.
  text.addEventListener('copy', event=>{
    const selection = doc.getSelection();
    if (!event.clipboardData || !selection?.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    if (!text.contains(range.commonAncestorContainer)) return;
    event.clipboardData.setData('text/plain',range.toString());
    event.preventDefault();
  });
  const input = file.content;
  const extension = file.path.split(/[\\/]/).at(-1)?.split('.').at(-1)?.toLowerCase() ?? '';
  const language = Object.hasOwn(languages,extension) ? languages[extension] : undefined;
  const markdown = language === 'Markdown';
  const offsets = [0];
  for (let at = input.indexOf('\n'); at >= 0; at = input.indexOf('\n',at+1)) offsets.push(at+1);
  const count = offsets.length;
  const meta = doc.createElement('span');
  meta.className = 'wb-reader-info';
  const size = file.bytes < 1024 ? file.bytes+' B' : Math.ceil(file.bytes / 1024)+' KiB';
  meta.textContent = [language ?? t('Testo','Text'), count+' '+(count===1?t('riga','line'):t('righe','lines')), size].join(' · ');
  actions.append(meta);
  const control = (label:string, icon:IconName, action:()=>void) => {
    const button = doc.createElement('button');
    button.type = 'button';
    button.title = label;
    button.className = 'wb-button';
    button.append(createIcon(doc,icon),label);
    button.addEventListener('click',action);
    actions.append(button);
    return button;
  };
  const pageSize = count > 4000 ? 1000 : count;
  const go = doc.createElement('input');
  go.type='number'; go.min='1'; go.max=String(count); go.inputMode='numeric';
  go.setAttribute('aria-label',t('Vai alla riga','Go to line'));
  go.title = t('Vai alla riga con Invio','Press Enter to go to line');
  const label = doc.createElement('label');
  label.append(t('Riga','Line'),go);
  actions.append(label);
  const prev = count > pageSize ? control(t('Indietro','Previous'),'up',()=>render(first)) : undefined;
  const next = count > pageSize ? control(t('Avanti','Next'),'down',()=>render(first+pageSize+1)) : undefined;
  let first = 0;
  function render(line?:number, column?:number) {
    const row = Math.min(count,Math.max(1,line ?? 1));
    go.value = String(row);
    first = Math.floor((row-1)/pageSize)*pageSize;
    if (prev && next) {
      prev.disabled = first === 0;
      next.disabled = first+pageSize >= count;
    }
    const fragment = doc.createDocumentFragment();
    const remaining = {tokens:10000};
    const hashComments = /^(?:py|gd|yml|yaml|sh|bash|ps1)$/.test(extension);
    const highlight = !!language && !markdown;
    let marker: HTMLElement | undefined;
    for (let n=first; n<Math.min(count,first+pageSize); n++) {
      const raw = input.slice(offsets[n],offsets[n+1]);
      const value = raw.replace(/\r?\n$/,'');
      const span = doc.createElement('span');
      span.className = 'wb-source-line';
      span.dataset.line = String(n+1);
      const body = doc.createElement('span');
      if (line && n+1===row) {
        span.classList.add('is-target');
        marker = doc.createElement('mark');
        const offset = column ? Math.max(0,Math.min(value.length-1,column-1)) : 0;
        const from = column && offset && /[\uDC00-\uDFFF]/u.test(value.charAt(offset)) ? offset-1 : offset;
        const end = column ? from + ((value.codePointAt(from) ?? 0) > 0xffff ? 2 : 1) : value.length;
        marker.textContent = value.slice(from,end);
        if (column) marker.className = 'wb-column';
        body.append(value.slice(0,from),marker,value.slice(end));
      } else if (highlight) paint(body,value,hashComments,remaining);
      else body.textContent = value;
      if (raw.length > value.length) body.append(raw.slice(value.length));
      span.append(body);
      fragment.append(span);
    }
    lines.replaceChildren(fragment);
    if (marker) doc.defaultView?.requestAnimationFrame?.(()=>{
      if (!marker.isConnected || text.hidden) return;
      const rect = marker.getBoundingClientRect(), box = text.getBoundingClientRect();
      text.scrollTop += rect.top - box.top - text.clientHeight/2 + rect.height/2;
      text.scrollLeft = column ? text.scrollLeft + rect.left - box.left - text.clientWidth/2 : 0;
    });
  }
  go.addEventListener('keydown',event=>{
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (!go.value || !go.reportValidity()) return;
    render(go.valueAsNumber);
    text.focus({preventScroll:true});
  });
  const wrap = control(t('A capo','Wrap'),'code',()=>{
    wrap.setAttribute('aria-pressed',String(text.classList.toggle('is-wrapped')));
  });
  const compact = (doc.defaultView?.innerWidth ?? 1024) <= 540;
  text.classList.toggle('is-wrapped',compact || !language || markdown);
  wrap.setAttribute('aria-pressed', String(text.classList.contains('is-wrapped')));
  view.append(actions,text);
  render(ref?.line,ref?.column);
  if (!input) {
    const empty = doc.createElement('p');
    empty.className = 'wb-help';
    empty.textContent = t('Il file è vuoto.','This file is empty.');
    text.hidden = true;
    label.hidden = wrap.hidden = true;
    view.append(empty);
  } else if (markdown && input.length <= 120000 && count <= 4000) {
    const article = doc.createElement('article');
    article.className = 'wb-reader-markdown web-result-text';
    article.tabIndex = 0;
    try { article.append(renderWebMarkdown(doc,input)); }
    catch { return view; }
    view.append(article);
    const toggle = control(t('Anteprima','Preview'),'eye',()=>select(!text.hidden));
    function select(preview:boolean) {
      label.hidden = wrap.hidden = text.hidden = preview;
      article.hidden = !preview;
      toggle.title = preview ? t('Mostra sorgente','Show source') : t('Mostra anteprima','Show preview');
      toggle.lastChild!.textContent = preview ? t('Sorgente','Source') : t('Anteprima','Preview');
      toggle.firstElementChild!.replaceWith(createIcon(doc,preview ? 'code' : 'eye'));
    }
    select(!ref?.line);
  }
  return view;
}
