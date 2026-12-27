import { MAX_EXPLORER_UPLOAD_BYTES } from '../../src/shared/explorer-upload.ts';
import { validFolderName } from '../../src/shared/folder-name.ts';
import { ApiError, type ExplorerUploadReceipt } from '../api.ts';
import { createIcon } from '../ui/icons.ts';

const limit = MAX_EXPLORER_UPLOAD_BYTES / (1024 * 1024) + ' MiB';
type Translate = (it: string, en: string) => string;

interface UploadView {
  current(): boolean;
  write(parent: string, name: string, content: string): Promise<ExplorerUploadReceipt>;
  refresh(parent: string): void;
}

function readFile(doc: Document, file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new doc.defaultView!.FileReader();
    reader.onerror = reader.onabort = () => reject(new Error());
    reader.onload = () => {
      const content = String(reader.result).split(',')[1];
      if (content?.length !== 4 * Math.ceil(file.size / 3)) reject(new Error());
      else resolve(content);
    };
    reader.readAsDataURL(file.slice());
  });
}

function uploadProblem(code: string, t: Translate) {
  switch (code) {
    case 'FILE_EXISTS': return t('Il file esiste già. Scegli un altro nome.', 'The file already exists. Choose a different name.');
    case 'UPLOAD_NAME': return t('Nome file non valido.', 'Invalid file name.');
    case 'UPLOAD_SIZE': return t('Il file supera il limite di ', 'File exceeds the limit of ') + limit + '.';
    case 'UPLOAD_FAILED': return t('Salvataggio non riuscito. Controlla la cartella e i permessi.',
      'Could not save this file. Check the folder and permissions.');
    case 'FORBIDDEN': case 'SERVER_USE': case 'PROTECTED_PATH':
      return t('Non puoi caricare file in questa cartella.', 'You cannot upload files to this folder.');
    case 'RUNNER_UPLOAD_REQUIRED': return t('Aggiorna il runner del server.', 'Update the server runner.');
    case 'WORKSPACE_CHANGED': case 'SERVER_CHANGED':
      return t('La destinazione è cambiata. Riapri la cartella.', 'The destination changed. Reopen the folder.');
    default: return t('Caricamento non confermato. Controlla la cartella prima di riprovare.',
      'Upload not confirmed. Check the folder before trying again.');
  }
}

/** Attach to the two stable Explorer surfaces. Bind each picker and batch to
 * the listing that was visible at the time of the user's gesture. */
export function explorerUploads(page: HTMLElement, panel: HTMLElement, t: Translate,
    notify: (message: string, failed: boolean) => void) {
  const doc = page.ownerDocument;
  let active: UploadView | undefined, parent: string | undefined;
  let highlight: HTMLElement | undefined, busy = false;
  const label = () => t('Carica file','Upload file');
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'wb-button wb-upload';
  const text = doc.createElement('span');
  text.setAttribute('aria-live','polite');
  button.append(createIcon(doc,'upload'),text);
  const input = doc.createElement('input');
  input.type = 'file';
  input.hidden = true;
  let selection: { view: UploadView; path: string } | undefined;

  const current = (view: UploadView) => active === view && view.current();
  const upload = async (view: UploadView, path: string, files: File[]) => {
    if (busy || !current(view) || !files.length) return;
    busy = button.disabled = true;
    const origin = parent;
    let done = 0, problem = '';
    try {
      // Read one file at a time. Never replay a write after an uncertain result.
      for (const [index,file] of files.entries()) {
        if (!current(view) || origin !== parent) break;
        text.textContent = t('Caricamento','Uploading') + ' ' + (index+1) + '/' + files.length;
        const invalid = file.size > MAX_EXPLORER_UPLOAD_BYTES ? 'UPLOAD_SIZE' : !validFolderName(file.name) ? 'UPLOAD_NAME' : '';
        if (invalid) {
          problem ||= file.name + ' · ' + uploadProblem(invalid,t);
          continue;
        }
        let content: string;
        try { content = await readFile(doc,file); }
        catch { problem ||= file.name + ' · ' + t('Lettura del file non riuscita.', 'Could not read the file.'); continue; }
        if (!current(view) || origin !== parent) break;
        try {
          const result = await view.write(path,file.name,content);
          const separator = /^[a-z]:\\/iu.test(path) ? '\\' : '/';
          const expected = path + (path.endsWith(separator) ? '' : separator) + file.name;
          if (result?.path !== expected || result.bytes !== file.size || !/^[0-9a-f]{64}$/iu.test(result.sha256)) throw new Error();
          done++;
        } catch (reason) {
          const code = reason instanceof ApiError ? reason.code : '';
          problem = file.name + ' · ' + uploadProblem(code,t);
          if (!['FILE_EXISTS','UPLOAD_NAME','UPLOAD_SIZE'].includes(code)) break;
        }
      }
    } finally {
      busy = button.disabled = false;
      text.textContent = label();
    }
    if (!current(view)) return;
    const summary = files.length > 1 ? t('File caricati','Files uploaded') + ' ' + done + '/' + files.length :
      done ? t('File caricato','File uploaded') + ' · ' + files[0].name : '';
    if (summary || problem) notify([summary,problem].filter(Boolean).join(' · '),!!problem || done !== files.length);
    if (done) view.refresh(path);
  };

  button.addEventListener('click', () => {
    if (!active || !parent || !current(active)) return;
    selection = {view:active,path:parent};
    input.value = '';
    input.click();
  });
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (selection && file && selection.path === parent) void upload(selection.view,selection.path,[file]);
    selection = undefined;
    input.value = '';
  });

  function clearHighlight() {
    highlight?.classList.remove('wb-drop-target');
    highlight = undefined;
  }
  function drag(event: DragEvent) {
    const transfer = event.dataTransfer;
    if (!transfer || !Array.from(transfer.types).includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    clearHighlight();
    if (event.type === 'dragleave') return;
    const view = active;
    const entry = (event.target as Element).closest<HTMLElement>('[data-kind][data-path]');
    const folder = entry?.dataset.kind === 'directory' ? entry : undefined;
    const path = view && current(view) && parent && !entry?.hasAttribute('data-read-only') ?
      (folder ? folder.dataset.path : parent) : undefined;
    if (busy || !view || !path) {
      transfer.dropEffect = 'none';
      return;
    }
    transfer.dropEffect = 'copy';
    if (event.type !== 'drop') {
      highlight = folder ?? event.currentTarget as HTMLElement;
      highlight.classList.add('wb-drop-target');
      return;
    }
    const files = Array.from(transfer.files);
    if (!files.length || files.some(file=>file.webkitRelativePath) ||
        Array.from(transfer.items ?? []).some(item=>item.webkitGetAsEntry?.()?.isDirectory)) {
      notify(t('Trascina solo file, senza cartelle.', 'Drop files only. Folders are not supported.'),true);
      return;
    }
    void upload(view,path,files);
  }
  const controller = new doc.defaultView!.AbortController();
  for (const surface of [page,panel]) {
    surface.addEventListener('dragover',drag,{signal:controller.signal});
    surface.addEventListener('dragleave',drag,{signal:controller.signal});
    surface.addEventListener('drop',drag,{signal:controller.signal});
  }
  function destination(path?: string) {
    if (path && path === parent) return;
    parent = path;
    selection = undefined;
    button.hidden = !path;
    button.title = path ? label() + ' · ' + path + ' · ' + limit : '';
    clearHighlight();
  }
  return {
    button, input,
    dispose: () => controller.abort(),
    bind(view?: UploadView) {
      active = view;
      button.setAttribute('aria-label', label());
      if (!busy) text.textContent = label();
      destination();
      return destination;
    },
  };
}
