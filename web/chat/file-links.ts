export interface FileReference {
  path: string;
  line?: number;
  column?: number;
  directory?: boolean;
  /** Absolute, explicitly rooted and recorded paths must not be relocated. */
  exact?: boolean;
  /** A qualified spelling in the same message, checked only on a user click. */
  suggestedPath?: string;
  /** Inferred spelling to check only when the direct path is missing. */
  fallbackPath?: string;
}
export interface ChatLinks {
  root: string;
  open(file: FileReference, origin: HTMLButtonElement): void;
}

// A filename on its own is ambiguous (domains, versions, methods). Paths with
// a directory, explicit Markdown destinations and inline code give more context.
const filename = /^(?:dockerfile|makefile|readme|license|changelog|gemfile|procfile|[\p{L}\p{N}_.+-]*\.(?:gitignore|gitattributes|editorconfig|[cm]?[jt]sx?|pyi?|go|rs|rb|sh|ps1|bat|cmd|c|h|[ch]pp|cs|java|kt|php|swift|dart|gd|tscn|tres|godot|lua|vue|svelte|sql|mdx?|txt|rst|log|html?|css|sass|scss|less|xml|json[lc]?|ya?ml|toml|ini|cfg|conf|lock|csv|pdf|docx?|xlsx?|pptx?|svg|png|jpe?g|gif|ico|webp|avif|bmp|mp[34]|mov|webm|wav|ogg|glb|gltf|obj|fbx|zip|vsix|exe|msi|dmg|bin|pck|7z|tar|gz|apk|rar|wasm))$/iu;
const drive = /^[a-z]:\//i;

/** Resolve display text only. Neither a URL nor the message can select the
 * device, server or directory used to authorize the subsequent read. */
export function fileReference(raw: string, root: string, kind: 'text'|'code'|'link'|'record' = 'text'): FileReference | undefined {
  if (!raw || !root || raw.length > 4096) return;
  const uri = /^file:/i.test(raw);
  if (uri && !/^file:\/\/\/(?!\/)/i.test(raw)) return;
  let path = uri ? raw.slice(7) : raw;
  const position = kind === 'record' ? null : /(?::(\d{1,8})(?::(\d{1,8}))?|#L(\d{1,8})(?:C(\d{1,8})|-L?\d{1,8})?)$/i.exec(path);
  const line = position && Number(position[1] ?? position[3]);
  const column = position && Number(position[2] ?? position[4] ?? 1);
  if (position) {
    if (!line || !column) return;
    path = path.slice(0,position.index);
  }
  if (uri || kind === 'link') {
    try { path = decodeURIComponent(path); } catch { return; }
  }
  if (/[\p{Cc}\p{Cf}<>|?*"\x23]/u.test(path) || path.trim() !== path) return;
  // Some providers print Windows paths with JSON-escaped separators.
  // Keep UNC, device paths and mixed separators outside this normalization.
  if (!uri && /^[a-z]:[\\/]/i.test(root) && /^[^\\/]+(?:\\\\[^\\/]+)+([\\]{2})?$/u.test(path))
    path = path.replaceAll('\\\\','\\');
  path = path.replaceAll('\\','/');
  const base = root.replaceAll('\\','/').replace(/\/+$/,'') + '/';
  if (/^\/[a-z]:\//i.test(path)) path = path.slice(1);
  const directory = path.endsWith('/');
  if (directory) {
    if (position || kind === 'record') return;
    path = path.slice(0,-1);
  }
  const exact = kind === 'record' || path.startsWith('./') || path.startsWith('/') || drive.test(path);
  if (path.startsWith('/') || drive.test(path)) {
    if (path.startsWith('//') || (drive.test(base)
      ? path.slice(0,base.length).toLowerCase() !== base.toLowerCase()
      : !path.startsWith(base))) return;
    path = path.slice(base.length);
  } else if (uri) return;
  if (path.startsWith('./')) path = path.slice(2);
  if (!path || path.includes(':') || path.startsWith('~') ||
      path.split('/').some(part => !part || part === '.' || part === '..' || /[. ]$/.test(part))) return;
  if (!uri && kind !== 'link' && kind !== 'record') {
    if (kind === 'code' && /^(?:\S+\s+-|(?:git|npm|node|python3?|cd|cat|code|ls|cp|mv|rm|mkdir|run|curl|bash|sh)\s)/i.test(path)) return;
    if (!directory && !filename.test(path.split('/').at(-1)!) && ((kind === 'text' && !/[\\/]/.test(raw)) ||
        !/\.[a-z0-9][\w-]{0,15}$/i.test(path))) return;
  }
  return {path, ...(exact ? {exact:true} : {}), ...(directory ? {directory:true} : {}), ...(line ? {line} : {}), ...(column && (position?.[2] || position?.[4]) ? {column} : {})};
}

// Keep structured references separate from the displayed labels. This also
// covers Markdown labels, streamed blocks and the turn's Changed files rows.
const destinations = new WeakMap<Element,FileReference>();

function withContext(button: HTMLButtonElement, ref: FileReference, root: string): FileReference {
  const section = button.closest('.message-body,.trace-summary');
  if (ref.exact || !section) return ref;
  const windows = drive.test(root.replaceAll('\\','/'));
  const key = (value:string) => windows ? value.toLowerCase() : value;
  const relative = key(ref.path);
  const links = new Map<string,string>();
  const records = new Map<string,string>();
  const siblings = new Map<string,string>();
  const localFiles = new Set<string>();
  const prose = 'p,h1,h2,h3,h4,h5,h6';
  const blockSelector = prose+',li,th,td';
  const block = button.closest(blockSelector);
  const intro = button.closest('ul,ol')?.previousElementSibling;
  const listHeading = intro?.matches(prose) ? intro : undefined;
  let before = true, folder: FileReference | undefined;
  for (const other of section.querySelectorAll('.chat-file-link')) {
    if (other === button) { before = false; continue; }
    const item = destinations.get(other);
    if (!item) continue;
    const sameBlock = block?.contains(other) && other.closest(blockSelector) === block;
    // A folder introducing a list applies to its entries. A folder in an
    // unrelated paragraph or a different table cell must never leak across.
    if (before && item.directory && (sameBlock || listHeading?.contains(other))) folder = item;
    if (!item.path.includes('/')) continue;
    links.set(key(item.path),item.path);
    if (sameBlock && !item.directory) {
      localFiles.add(item.path);
      const parent = item.path.slice(0,item.path.lastIndexOf('/'));
      siblings.set(key(parent),parent);
    }
  }
  for (const other of section.closest('article.message')?.querySelectorAll('.turn-files .chat-file-link') ?? []) {
    const item = destinations.get(other);
    if (item?.exact) records.set(key(item.path),item.path);
  }

  const hint = (path:string, fallback = false) => {
    if (key(path) === relative || fileReference(path,root,'record')?.path !== path) return ref;
    return fallback ? {...ref,fallbackPath:path} : {...ref,suggestedPath:path};
  };
  // Only actual file changes in this turn can qualify a multi-part path
  // directly. Never redirect an explicit target or choose between receipts.
  const bare = !ref.directory && !ref.path.includes('/');
  const scoped = bare && folder ? folder.path+'/'+ref.path : ref.path;
  if (bare && folder?.exact) return hint(scoped);
  const sibling = bare && !folder && siblings.size === 1 && siblings.values().next().value;
  const contextualPath = sibling ? sibling+'/'+ref.path : scoped;
  const suffix = key(scoped);
  const matches = ref.directory ? [] : [...records].filter(([name])=>name === suffix || name.endsWith('/'+suffix));
  if (matches.length > 1) return ref;
  const [receiptKey,receipt] = matches[0] ?? [];
  if (receipt && (!sibling || receiptKey === key(contextualPath) || receiptKey.endsWith('/'+key(contextualPath)))) return hint(receipt);
  // A file in another row can have the same name as a sibling in this
  // cell. Name-only matches must stay local to the text block.
  const suggestion = suggestedPath(ref,bare && !folder ? localFiles : links.values(),folder,key);
  if (suggestion && (!bare || suggestion !== scoped)) return hint(suggestion);
  if (bare && !folder && siblings.size > 1) return ref;

  // Match a qualified receipt against another multi-part link in this
  // answer to infer a project root. Other files (e.g. generated screenshots)
  // can share it, but only try this spelling after a direct lookup misses.
  const prefixes = new Map<string,string>();
  for (const path of records.values()) {
    for (let i=path.indexOf('/');i>0;i=path.indexOf('/',i+1)) {
      if (!links.has(key(path.slice(i+1)))) continue;
      const prefix = path.slice(0,i);
      prefixes.set(key(prefix),prefix);
    }
  }
  const prefix = prefixes.size === 1 && prefixes.values().next().value;
  // A receipt with the same basename in a different folder must belong
  // to the same project as a confirmed file from this block.
  if (receipt) {
    const sameProject = prefix && receiptKey.startsWith(key(prefix)+'/') &&
      [...localFiles].some(file=>records.has(key(prefix+'/'+file)));
    return sameProject ? hint(receipt) : hint(contextualPath,true);
  }
  const qualified = prefix && !key(contextualPath).startsWith(key(prefix)+'/') ? prefix+'/'+contextualPath : contextualPath;
  // A file listed under a named folder inherits the same project fallback
  // as the folder, even when its own name is absent from the receipts.
  if (suggestion) return qualified === suggestion ? hint(suggestion) : {...hint(suggestion),...hint(qualified,true)};
  return hint(qualified,true);
}

/** A sibling build link can supply the missing project prefix of a folder
 * above a list of screenshots. Never pick an arbitrary project on a tie. */
export function suggestedPath(ref: FileReference, paths: Iterable<string>, folder?: FileReference, key = (s:string)=>s): string | undefined {
  if (ref.exact) return;
  const named = ref.directory ? ref : folder;
  const bare = !ref.directory && !ref.path.includes('/');
  const candidates = new Map<string,string>();
  if (named && (ref.directory || bare || key(ref.path).startsWith(key(named.path)+'/'))) {
    const first = key(named.path.split('/')[0]!);
    const scoped = bare ? named.path+'/'+ref.path : ref.path;
    if (named.exact) return scoped;
    for (const path of paths) {
      const parts = path.split('/');
      for (let i=1;i<parts.length-1;i++) {
        if (key(parts[i]!) !== first) continue;
        const candidate = parts.slice(0,i).join('/')+'/'+scoped;
        candidates.set(key(candidate),candidate);
        if (candidates.size > 1) return;
      }
    }
    return candidates.values().next().value ?? (bare ? scoped : undefined);
  }
  if (bare) for (const path of paths) if (key(path).endsWith('/'+key(ref.path))) candidates.set(key(path),path);
  return candidates.size === 1 ? candidates.values().next().value : undefined;
}

export function fileLink(doc: Document, links: ChatLinks, file: FileReference): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'chat-file-link';
  const en = doc.documentElement.lang === 'en';
  button.title = (file.directory ? en ? 'Open folder · ' : 'Apri cartella · ' : en ? 'Open file · ' : 'Apri file · ') +
    file.path + (file.directory ? '/' : '') + (file.line ? ':'+file.line : '') + (file.column ? ':'+file.column : '');
  destinations.set(button,file);
  button.addEventListener('click', () => links.open(withContext(button,file,links.root),button));
  return button;
}

// Consume a whole path before trying individual words. A suffix such as
// "Marea/image.png" is never a substitute for an invalid absolute path.
// Stop at the first filename or trailing folder separator before prose.
// Opening brackets after separators can start a directory such as [id].
const pathStart = /(?:file:\/\/\/(?:[a-z]:\/)?|\/?[a-z]:[\\/]|[\\/]|[\p{L}\p{N}_.+-]+[\\/])(?!\s)/iu;
const pathEnd = /(?:\.[a-z0-9][\w-]{0,15}(?::\d+(?::\d+)?|#L\d+(?:C\d+|-L?\d+)?)?|[\\/](?![([{]))(?=[.!?:]*(?:$|[\s<>"'«»“”‘’()[\]{},;]))/iu;
const wholePath = new RegExp(pathStart.source + /[^\r\n<>"«»“”‘’,;!?|:]{0,4096}?/.source + pathEnd.source,'iu');
const quotedPath = /"([^"\r\n]{1,4096})"|(?<![\p{L}\p{N}])'([^'\r\n]{1,4096})'|«([^»\r\n]{1,4096})»|“([^”\r\n]{1,4096})”|‘([^’\r\n]{1,4096})’/u;
const word = /[^\s<>"'«»“”‘’()[\]{},;]+/u;
const candidates = new RegExp([quotedPath,wholePath,word].map(r=>r.source).join('|'),'giu');

export function appendFileText(parent: HTMLElement | DocumentFragment, text: string, links: ChatLinks): void {
  let start = 0;
  // Keep punctuation, labels and the original text intact for copy/paste.
  for (const match of text.matchAll(candidates)) {
    const quoted = match.slice(1).find(Boolean);
    const raw = quoted ?? match[0].replace(/[.!?:]+$/u,'');
    if (raw.length > 4096 || !raw.includes('.') && !/[\\/]$/.test(raw) && !filename.test(raw)) continue;
    const file = fileReference(raw,links.root,quoted ? 'code' : 'text');
    if (!file) continue;
    const link = fileLink(parent.ownerDocument,links,file);
    link.textContent = raw;
    const at = match.index + (quoted ? 1 : 0);
    parent.append(text.slice(start,at),link);
    start = at + raw.length;
  }
  parent.append(text.slice(start));
}
