import type { Artifact } from '../../src/contracts.ts';
import { attachmentImageSource, isAttachmentImage, sameAttachment } from './image-preview.ts';
import { binaryAttachmentMime } from '../../src/shared/attachment-formats.ts';
import { renderMarkdown } from '../markdown.ts';
import type { ViewControls } from '../ui/controls.ts';
import { openDialog } from '../ui/dialog.ts';

type Controls = Pick<ViewControls,'document'|'el'|'button'|'icon'|'formatNumber'>;

export function attachmentButton(file: Artifact, ui: Pick<Controls,'document'|'el'|'icon'>,
  open: (file:Artifact)=>void, iconOnly = false): HTMLButtonElement {
  const button = ui.el('button','attachment-open');
  button.type = 'button';
  button.title = (ui.document.documentElement.lang === 'en' ? 'Open ' : 'Apri ') + file.name;
  button.setAttribute('aria-label',button.title);
  button.setAttribute('aria-haspopup','dialog');
  if (iconOnly) {
    button.classList.add('icon-button');
    button.append(ui.icon('eye'));
  } else button.append(ui.icon(isAttachmentImage(file) ? 'image' : 'file'),ui.el('bdi','truncate',file.name));
  button.addEventListener('click',()=>open(file));
  return button;
}

export function previewAttachment(root: HTMLElement, ui: Controls, file: Artifact, access: {
  current(): boolean;
  read(extracted:boolean): Promise<Artifact & {content:string; representation?:string}>;
  download(): Promise<void>;
}): void {
  if (!access.current()) return;
  const en = ui.document.documentElement.lang === 'en';
  const picture = isAttachmentImage(file);
  const extracted = file.encoding === 'base64' && file.textAvailability === 'extracted' &&
    binaryAttachmentMime(file.name) === file.mime && /\.(pdf|docx)$/i.test(file.name);
  const {dialog,body} = openDialog(root,{title:file.name,closeLabel:en ? 'Close' : 'Chiudi',
    className:'attachment-preview-dialog' + (picture ? ' message-image-dialog' : '')});
  const current = () => dialog.open && dialog.isConnected && access.current();
  const watch = new ui.document.defaultView!.MutationObserver(()=>{
    if (!current()) { watch.disconnect(); if (dialog.open) dialog.close(); }
  });
  watch.observe(root,{childList:true,subtree:true});
  dialog.addEventListener('close',()=>watch.disconnect(),{once:true});
  const content = ui.el('div','attachment-preview-content');
  const footer = ui.el('footer','dialog-footer attachment-preview-footer');
  const info = ui.el('span','fine-print');
  const bytes = file.bytes;
  const size = bytes < 1024 ? bytes+' B' : bytes < 1024**2 ? ui.formatNumber(bytes/1024,1)+' KiB' : ui.formatNumber(bytes/1024**2,1)+' MiB';
  info.textContent = extracted ? (en ? 'Extracted text' : 'Testo estratto')+' · '+size : size;
  const save = ui.button(en ? 'Download' : 'Scarica',async()=>{ if (current()) await access.download(); },
    {className:'button small subtle attachment-download',icon:'download'});
  if (picture) {
    save.classList.add('message-image-download');
    dialog.querySelector('.dialog-header > button:last-child')?.classList.add('message-image-close');
  }
  footer.append(info,save);
  body.append(content);
  dialog.append(footer);

  function status(text:string) {
    const label = ui.el('p','fine-print',text);
    label.setAttribute('role','status');
    content.replaceChildren(label);
  }
  function failed() {
    if (!current()) return;
    status(en ? 'Preview unavailable. Check your access or download the original.' :
      'Anteprima non disponibile. Verifica l’accesso o scarica il file originale.');
    content.append(ui.button(en ? 'Retry' : 'Riprova',load,{className:'button small subtle',icon:'refresh'}));
  }
  async function load() {
    if (!current()) return;
    if (file.encoding && !picture && !extracted) {
      status(en ? 'This file has no readable preview. Download the original to open it.' :
        'Questo file non dispone di un’anteprima leggibile. Scarica l’originale per aprirlo.');
      return;
    }
    status(en ? 'Loading preview…' : 'Caricamento anteprima…');
    try {
      const result = await access.read(extracted);
      if (!current()) return;
      // Older coordinators returned the original base64 at unknown subpaths.
      if (!sameAttachment(file,result) || typeof result.content !== 'string' ||
          (extracted && result.representation !== 'extracted')) return failed();
      if (picture) {
        const src = attachmentImageSource(file,result);
        if (!src) return failed();
        const image = ui.el('img');
        image.alt = file.name;
        image.decoding = 'async';
        image.addEventListener('error',failed,{once:true});
        image.addEventListener('load',()=>{
          if (current()) info.textContent = image.naturalWidth+' × '+image.naturalHeight+' px · '+size;
        },{once:true});
        image.src = src;
        content.replaceChildren(image);
      } else if (!result.content) status(en ? 'Empty file' : 'File vuoto');
      else if (!extracted && (/\.(md|markdown)$/i.test(file.name) || /^text\/markdown\b/i.test(file.mime))) {
        const markdown = ui.el('div','message-body');
        markdown.append(renderMarkdown(ui.document,result.content));
        content.replaceChildren(markdown);
      } else content.replaceChildren(ui.el('pre','',result.content));
    } catch { failed(); }
  }
  void load();
}
