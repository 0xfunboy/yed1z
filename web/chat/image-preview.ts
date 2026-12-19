import type { Artifact, ChatMessage } from '../../src/contracts.ts';
import { binaryAttachmentMime, rasterBytes } from '../../src/shared/attachment-formats.ts';
import { explorerImageBytes } from '../../src/shared/explorer-image.ts';
import { openDialog } from '../ui/dialog.ts';
import type { MessageViewContext } from './message-view.ts';

type ImageControls = Pick<MessageViewContext, 'document' | 'el' | 'button' | 'formatNumber' | 'artifacts' |
  'readArtifact' | 'downloadArtifact' | 'saveInlineImage'> & { removeAttachment?(file: Artifact): HTMLButtonElement };
type PreviewControls = Pick<ImageControls,'document'|'el'|'button'|'formatNumber'>;
type Picture = { name: string; bytes: number } & ({ file: Artifact } | { data: string; mime: string } |
  { read(): Promise<string>; download?: () => Promise<void>; mime: string });

export function isAttachmentImage(file: Artifact): boolean {
  return file.encoding === 'base64' && file.mime.startsWith('image/') && binaryAttachmentMime(file.name) === file.mime;
}

export function sameAttachment(file: Artifact, result: Artifact): boolean {
  return result.id === file.id && result.projectId === file.projectId && result.ownerId === file.ownerId &&
    result.sha256 === file.sha256 && result.mime === file.mime && result.bytes === file.bytes && result.encoding === file.encoding;
}

/** Never navigate to an attachment URL. Only a checked raster may become an image source. */
export function attachmentImageSource(file: Artifact, result: Artifact & {content:string}): string | undefined {
  if (!isAttachmentImage(file) || !sameAttachment(file,result) ||
      rasterBytes(result.content,file.mime,8 * 1024 * 1024) !== file.bytes) return;
  return 'data:' + file.mime + ';base64,' + result.content;
}

/** Recorded images share the same lazy loading, zoom and dismissal as attachments. */
export function mediaThumbnail(name: string, bytes: number, read: () => Promise<string>, download: (() => Promise<void>) | undefined, ui: PreviewControls, mime = 'image/png') {
  return thumbnail({ name, bytes, read, download, mime }, '', ui);
}

/** Resolve only within the message's recorded attachments. A Markdown destination
 * never becomes a request path or an image source. */
export function messageImages(message: ChatMessage, ui: ImageControls) {
  const files = new Map<string, Artifact>();
  if (ui.readArtifact) for (const id of message.attachmentIds ?? []) {
    const file = ui.artifacts.find(item => item.id === id);
    if (file && isAttachmentImage(file))
      files.set(id, file);
  }
  const placed = new Set<string>();
  let inlineCount = 0;
  return {
    has: (id: string) => files.has(id),
    inline(href: string, alt: string): HTMLElement | undefined {
      const prefix = /^data:(image\/(?:png|jpeg|webp|gif));base64,/i.exec(href);
      if (prefix && message.role === 'assistant' && inlineCount < 8) {
        const mime = prefix[1].toLowerCase(), data = href.slice(prefix[0].length);
        const bytes = rasterBytes(data, mime);
        if (!bytes) return;
        const name = 'image-' + (++inlineCount) + '.' + mime.slice(6);
        return thumbnail({ name, data, mime, bytes }, alt, ui);
      }
      if (!files.size) return;
      const reference = /^(?:artifact:([\w-]+)|\/api\/artifacts\/([\w-]+)(?:\/download)?)$/.exec(href);
      let file: Artifact | undefined;
      if (reference) file = files.get(reference[1] ?? reference[2]);
      else {
        let path: string;
        try { path = decodeURIComponent(href).replace(/^\.\//, ''); } catch { return; }
        if (/^(?:\/|[a-z][\w+.-]*:)|[\\\x00-\x1f]|(?:^|\/)\.\.(?:\/|$)/i.test(path)) return;
        const matches = [...files.values()].filter(item => item.path === path || item.name === path);
        if (matches.length === 1) file = matches[0];
      }
      if (!file || placed.has(file.id)) return;
      placed.add(file.id);
      return thumbnail({ name: file.name, bytes: file.bytes, file }, alt, ui);
    },
    gallery(): HTMLElement | undefined {
      if (placed.size === files.size) return;
      const gallery = ui.el('div', 'message-image-gallery');
      for (const file of files.values()) {
        if (!placed.has(file.id)) gallery.append(thumbnail({ name: file.name, bytes: file.bytes, file }, '', ui));
      }
      return gallery;
    },
  };
}

function thumbnail(picture: Picture, alt: string, ui: PreviewControls & Partial<ImageControls>): HTMLElement {
  const en = ui.document.documentElement.lang === 'en';
  const {name, bytes} = picture;
  const card = ui.el('span', 'message-image-preview');
  card.lang = ui.document.documentElement.lang;
  if ('file' in picture) card.dataset.imageKey = JSON.stringify([picture.file.id, picture.file.sha256, alt]);
  const image = ui.el('img');
  image.alt = alt.trim() || name;
  image.decoding = 'async';
  const open = ui.el('button', 'message-image-open');
  open.type = 'button';
  open.setAttribute('aria-haspopup', 'dialog');
  const status = ui.el('span', 'message-image-status');
  status.setAttribute('role', 'status');
  open.append(image, status);
  const caption = ui.el('span', 'message-image-caption');
  const title = ui.el('bdi', '', name);
  title.title = name;
  const save = () => {
    if ('read' in picture) return picture.download?.();
    if ('file' in picture) return ui.downloadArtifact!(picture.file);
    if (ui.saveInlineImage) return ui.saveInlineImage(name, picture.data, picture.mime);
    const link = ui.el('a');
    link.download = name;
    link.href = image.src;
    link.click();
  };
  const download = ui.button('', save, { className: 'icon-button message-image-download', icon: 'download',
    title: (en ? 'Download ' : 'Scarica ') + name });
  const canDownload = !('read' in picture) || !!picture.download;
  const show = ui.el('button','message-image-name');
  show.type = 'button';
  show.setAttribute('aria-haspopup','dialog');
  show.append(title);
  show.addEventListener('click',()=>open.click());
  caption.append(show);
  if (canDownload) caption.append(download);
  if ('file' in picture && ui.removeAttachment) caption.append(ui.removeAttachment(picture.file));
  card.append(open, caption);
  function state(value: 'loading' | 'ready' | 'error') {
    card.dataset.state = value;
    open.disabled = value === 'loading' || (value === 'error' && 'data' in picture);
    download.disabled = 'data' in picture && value !== 'ready';
    status.textContent = value === 'loading' ? (en ? 'Loading image…' : 'Caricamento immagine…')
      : value === 'ready' ? '' : open.disabled ? (en ? 'Preview unavailable' : 'Anteprima non disponibile')
      : (en ? 'Preview unavailable · Retry' : 'Anteprima non disponibile · Riprova');
    open.title = (status.textContent || (en ? 'Enlarge image' : 'Ingrandisci immagine')) + ' · ' + image.alt;
    open.setAttribute('aria-label', open.title);
    show.disabled = open.disabled;
    show.setAttribute('aria-label',value === 'ready' ? (en ? 'Open ' : 'Apri ')+name : open.title);
  }
  async function load() {
    if (!card.isConnected) return;
    if ('data' in picture) {
      image.src = 'data:' + picture.mime + ';base64,' + picture.data;
      return;
    }
    try {
      if ('read' in picture) {
        const content = await picture.read();
        if (!card.isConnected) return;
        if (!bytes || explorerImageBytes(content, picture.mime) !== bytes) { state('error'); return; }
        image.src = 'data:' + picture.mime + ';base64,' + content;
        return;
      }
      const {file} = picture;
      const result = await ui.readArtifact!(file.id);
      if (!card.isConnected) return;
      const src = attachmentImageSource(file,result);
      if (!src) { state('error'); return; }
      image.src = src;
    } catch { state('error'); }
  }
  image.addEventListener('load', () => state('ready'));
  image.addEventListener('error', () => state('error'));
  open.addEventListener('click', () => {
    if (card.dataset.state === 'error') { state('loading'); void load(); return; }
    const root = card.closest('.control-room-shell')?.parentElement ?? ui.document.body;
    const {dialog, body} = openDialog(root, { title: name, closeLabel: en ? 'Close' : 'Chiudi', className: 'message-image-dialog' });
    dialog.querySelector('.dialog-header > button:last-child')?.classList.add('message-image-close');
    const expanded = ui.el('img');
    expanded.alt = image.alt;
    expanded.src = image.src;
    const size = bytes < 1024 ? bytes + ' B' : bytes < 1024 ** 2 ? ui.formatNumber(bytes / 1024, 1) + ' KiB'
      : ui.formatNumber(bytes / 1024 ** 2, 1) + ' MiB';
    const footer = ui.el('div', 'message-image-caption');
    footer.append(ui.el('span', '', image.naturalWidth + ' × ' + image.naturalHeight + ' px · ' + size));
    if (canDownload) footer.append(ui.button(en ? 'Download' : 'Scarica', save, { className: 'button small message-image-download', icon: 'download' }));
    body.append(expanded, footer);
    // Removing access or changing threads also removes the full-size copy.
    const watch = new ui.document.defaultView!.MutationObserver(() => { if (!card.isConnected) dialog.close(); });
    watch.observe(root, {childList:true, subtree:true});
    dialog.addEventListener('close', () => watch.disconnect(), {once:true});
  });
  state('loading');
  onPreviewVisible(card,load);
  return card;
}

/** Do not fetch media for offscreen results or for a card that was replaced
 * during the same render. The callback runs at most once per observation. */
export function onPreviewVisible(card: HTMLElement, load: () => Promise<void>) {
  queueMicrotask(() => {
    if (!card.isConnected) return;
    const Observer = card.ownerDocument.defaultView?.IntersectionObserver;
    if (!Observer) { void load(); return; }
    const observer = new Observer(entries => {
      if (card.isConnected && !entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      if (card.isConnected) void load();
    }, { rootMargin: '200px' });
    observer.observe(card);
  });
}

/** Preserve loaded bytes, pending reads and keyboard focus while the turn streams. */
export function preserveMessageImages(current: HTMLElement, replacement: HTMLElement): HTMLElement | null {
  const active = current.ownerDocument.activeElement as HTMLElement | null;
  let focus: HTMLElement | null = null;
  const previous = new Map(Array.from(current.querySelectorAll<HTMLElement>('[data-image-key]'), card => [card.dataset.imageKey, card]));
  for (const next of replacement.querySelectorAll<HTMLElement>('[data-image-key]')) {
    const card = previous.get(next.dataset.imageKey);
    if (!card || card.lang !== next.lang) continue;
    if (card.contains(active)) focus = active;
    next.replaceWith(card);
  }
  return focus;
}
