export interface FileReference { path: string; line?: number; column?: number }
export interface ChatLinks {
  root: string;
  open(file: FileReference): void;
}

// A filename on its own is ambiguous (domains, versions, methods). Paths with
// a directory, explicit Markdown destinations and inline code give more context.
const filename = /^(?:dockerfile|makefile|readme|license|changelog|gemfile|procfile|[\p{L}\p{N}_.+-]*\.(?:gitignore|gitattributes|editorconfig|[cm]?[jt]sx?|pyi?|go|rs|rb|sh|ps1|bat|cmd|c|h|[ch]pp|cs|java|kt|php|swift|dart|gd|tscn|tres|godot|lua|vue|svelte|sql|mdx?|txt|rst|log|html?|css|sass|scss|less|xml|json[lc]?|ya?ml|toml|ini|cfg|conf|lock|csv|pdf|docx?|xlsx?|pptx?|svg|png|jpe?g|gif|ico|webp|avif|bmp|mp[34]|mov|webm|wav|ogg|glb|gltf|obj|fbx|zip|vsix))$/iu;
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
  path = path.replaceAll('\\','/');
  const base = root.replaceAll('\\','/').replace(/\/+$/,'') + '/';
  if (/^\/[a-z]:\//i.test(path)) path = path.slice(1);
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
    if (!filename.test(path.split('/').at(-1)!) && ((kind === 'text' && !/[\\/]/.test(raw)) ||
        !/\.[a-z0-9][\w-]{0,15}$/i.test(path))) return;
  }
  return {path, ...(line ? {line} : {}), ...(column && (position?.[2] || position?.[4]) ? {column} : {})};
}

export function fileLink(doc: Document, links: ChatLinks, file: FileReference): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'chat-file-link';
  button.title = (doc.documentElement.lang === 'en' ? 'Open file · ' : 'Apri file · ') +
    file.path + (file.line ? ':'+file.line : '') + (file.column ? ':'+file.column : '');
  button.addEventListener('click', () => links.open(file));
  return button;
}

export function appendFileText(parent: HTMLElement | DocumentFragment, text: string, links: ChatLinks): void {
  let start = 0;
  // Keep punctuation, labels and the original text intact for copy/paste.
  for (const match of text.matchAll(/[^\s<>"'«»“”‘’()[\]{},;]+/gu)) {
    if (match[0].length > 4096) continue;
    const raw = match[0].replace(/[.!?:]+$/u,'');
    if (!raw.includes('.') && !/^file:/i.test(raw)) continue;
    const file = fileReference(raw,links.root);
    if (!file) continue;
    const link = fileLink(parent.ownerDocument,links,file);
    link.textContent = raw;
    parent.append(text.slice(start,match.index),link);
    start = match.index + raw.length;
  }
  parent.append(text.slice(start));
}
