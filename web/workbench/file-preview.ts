import { sourceView, type Position } from './source-view.ts';
import { explorerImageBytes, explorerImageMime } from '../../src/shared/explorer-image.ts';
import type { WorkspaceFile } from '../../src/workbench-types.ts';

type Translate = (it: string, en: string) => string;

/** Explorer, pre-chat previews and folder selection share the same renderer. */
export function filePreview(doc: Document, file: WorkspaceFile, t: Translate, ref?: Position): HTMLElement {
  const {imageMime, content} = file;
  if (!imageMime) {
    if (!file.bytes && explorerImageMime(file.path)) {
      const empty = doc.createElement('p');
      empty.className = 'wb-error';
      empty.textContent = t('Il file immagine è vuoto.','The image file is empty.');
      return empty;
    }
    return sourceView(doc,file,t,ref);
  }
  const figure = doc.createElement('figure');
  figure.className = 'wb-image-preview';
  const failed = () => {
    const error = doc.createElement('p');
    error.className = 'wb-error';
    error.setAttribute('role','alert');
    error.textContent = t('Impossibile aprire l’immagine. File danneggiato o formato non supportato.',
      'Cannot open this image. The file is damaged or its format is unsupported.');
    figure.replaceChildren(error);
  };
  if (explorerImageMime(file.path) !== imageMime || !file.bytes || explorerImageBytes(content,imageMime) !== file.bytes) {
    failed();
    return figure;
  }
  const stage = doc.createElement('div');
  stage.className = 'wb-image-stage';
  stage.tabIndex = 0;
  const image = doc.createElement('img');
  image.alt = file.path.split(/[\\/]/u).at(-1)!;
  image.decoding = 'async';
  const caption = doc.createElement('figcaption');
  const status = doc.createElement('span');
  status.setAttribute('role','status');
  status.textContent = t('Apertura immagine…','Opening image…');
  caption.append(status);
  const zoom = (mode: string) => {
    figure.dataset.zoom = mode;
    for (const control of caption.querySelectorAll<HTMLButtonElement>('button'))
      control.setAttribute('aria-pressed',String(control.dataset.imageZoom === mode));
  };
  for (const mode of ['fit','actual']) {
    const control = doc.createElement('button');
    control.type = 'button';
    control.className = 'wb-button';
    control.dataset.imageZoom = mode;
    control.textContent = mode === 'fit' ? t('Adatta','Fit') : '100%';
    control.title = mode === 'fit' ? t('Adatta alla finestra','Fit to window') : t('Dimensioni reali','Actual size');
    control.addEventListener('click',() => zoom(mode));
    caption.append(control);
  }
  zoom('fit');
  stage.append(image);
  figure.append(stage,caption);
  image.addEventListener('error',failed,{once:true});
  image.addEventListener('load',() => {
    const format = imageMime.slice(6).replace('x-icon','ico').toUpperCase();
    const size = file.bytes < 1024 ? file.bytes+' B' : Math.ceil(file.bytes / 1024)+' KiB';
    status.textContent = [format, image.naturalWidth+' × '+image.naturalHeight+' px', size].join(' · ');
  },{once:true});
  image.src = 'data:'+imageMime+';base64,'+content;
  return figure;
}
