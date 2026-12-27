import { MAX_EXPLORER_UPLOAD_BYTES } from '../../src/shared/explorer-upload.ts';
import { validFolderName } from '../../src/shared/folder-name.ts';
import { ApiError, type ExplorerUploadReceipt } from '../api.ts';
import { createIcon } from '../ui/icons.ts';
import { droppedFiles, hasDraggedFiles } from './file-drop.ts';

const limit = MAX_EXPLORER_UPLOAD_BYTES / (1024 * 1024) + ' MiB';
type Translate = (it: string, en: string) => string;

interface UploadView {
  current(): boolean;
  write(parent: string, name: string, content: string): Promise<ExplorerUploadReceipt>;
  refresh(parent: string): void;
}

function readFile(doc: Document, file: File, progress: (percent: number) => void) {
  return new Promise<string>((resolve, reject) => {
    const reader = new doc.defaultView!.FileReader();
    reader.onprogress = event => {
      if (event.lengthComputable && event.total) progress(Math.floor(100 * event.loaded / event.total));
    };
    reader.onerror = reader.onabort = () => reject(new Error());
    reader.onload = () => {
      const content = String(reader.result).split(',')[1];
      if (content?.length !== 4 * Math.ceil(file.size / 3)) reject(new Error());
      else resolve(content);
    };
    reader.readAsDataURL(file.slice());
  });
}

function uploadProgress(doc: Document, t: Translate) {
  const box = doc.createElement('div');
  box.className = 'wb-upload-progress';
  box.setAttribute('role','status');
  box.setAttribute('aria-atomic','true');
  const phase = doc.createElement('span');
  const count = doc.createElement('span');
  const filename = doc.createElement('bdi');
  const destination = doc.createElement('bdi');
  const bar = doc.createElement('progress');
  box.append(phase,count,bar,filename,destination);

  return {
    box,
    start(file: File, path: string, index: number, total: number, confirmed: number) {
      count.textContent = 'File ' + (index + 1) + '/' + total;
      filename.textContent = filename.title = file.name;
      destination.textContent = destination.title = '→ ' + path;
      phase.textContent = t('Lettura file','Reading file');
      bar.setAttribute('aria-label',t('Caricamento file','File upload'));
      // Fetch and the editor bridge provide receipts, not wire byte counts.
      // Keep a single file indeterminate and count only verified writes in batches.
      bar.max = total;
      if (total > 1) {
        bar.value = confirmed;
        const label = t('Confermati','Confirmed') + ' ' + confirmed + '/' + total;
        bar.setAttribute('aria-valuetext',label);
        bar.title = label;
      } else {
        bar.removeAttribute('value');
        bar.removeAttribute('aria-valuetext');
        bar.removeAttribute('title');
      }
    },
    reading(percent: number) { phase.textContent = t('Lettura file','Reading file') + ' ' + percent + '%'; },
    sending() { phase.textContent = t('Invio · in attesa di conferma','Uploading · awaiting confirmation'); },
  };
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
  let highlight: HTMLElement | undefined, busy = false, revision = 0;
  const hint = doc.createElement('div');
  hint.className = 'wb-drop-hint';
  const progress = uploadProgress(doc,t);
  const label = () => t('Carica file','Upload file');
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'wb-button wb-upload';
  const text = doc.createElement('span');
  button.append(createIcon(doc,'upload'),text);
  const input = doc.createElement('input');
  input.type = 'file';
  input.hidden = true;
  let selection: { view: UploadView; path: string } | undefined;

  const current = (view: UploadView) => active === view && view.current();
  const upload = async (view: UploadView, path: string, files: File[], sidebar = false) => {
    if (busy || !current(view) || !files.length) return;
    busy = button.disabled = true;
    const origin = revision;
    const valid = () => current(view) && origin === revision;
    let done = 0, problem = '';
    try {
      // Read one file at a time. Never replay a write after an uncertain result.
      for (const [index,file] of files.entries()) {
        if (!valid()) break;
        const invalid = file.size > MAX_EXPLORER_UPLOAD_BYTES ? 'UPLOAD_SIZE' : !validFolderName(file.name) ? 'UPLOAD_NAME' : '';
        if (invalid) {
          problem ||= file.name + ' · ' + uploadProblem(invalid,t);
          continue;
        }
        progress.start(file,path,index,files.length,done);
        if (!progress.box.isConnected) {
          const listing = sidebar && panel.querySelector('.wb-explorer-list');
          if (listing) listing.prepend(progress.box);
          else if (button.closest('[hidden]')) page.prepend(progress.box);
          else (button.closest('.wb-folder-header') ?? button).after(progress.box);
        }
        let content: string;
        try { content = await readFile(doc,file,progress.reading); }
        catch { problem ||= file.name + ' · ' + t('Lettura del file non riuscita.', 'Could not read the file.'); continue; }
        if (!valid()) break;
        try {
          progress.sending();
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
      progress.box.remove();
    }
    if (!current(view)) return;
    const summary = files.length > 1 ? t('File caricati','Files uploaded') + ' ' + done + '/' + files.length :
      done ? t('File caricato','File uploaded') + ' · ' + files[0].name : '';
    if (summary || problem) notify([summary,problem].filter(Boolean).join(' · '),!!problem || done !== files.length);
    if (done) view.refresh(path);
  };

  button.addEventListener('click', () => {
    if (busy || !active || !parent || !current(active)) return;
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
    hint.remove();
  }
  function drag(event: DragEvent) {
    const surface = event.currentTarget as HTMLElement;
    if (event.type === 'dragleave') {
      if (event.relatedTarget instanceof doc.defaultView!.Node && surface.contains(event.relatedTarget)) return;
      if (hint.parentElement === surface) clearHighlight();
      return;
    }
    const transfer = event.dataTransfer;
    if (!transfer || !hasDraggedFiles(transfer)) return;
    event.preventDefault();
    event.stopPropagation();
    const view = active;
    const target = event.target instanceof doc.defaultView!.Element ? event.target : surface;
    const entry = target.closest<HTMLElement>('.wb-folder-tile,.wb-tree-row');
    const folder = entry?.dataset.kind === 'directory' ? entry : undefined;
    const branch = target.closest<HTMLElement>('.wb-tree-group,.wb-file-tree');
    const path = folder ? folder.dataset.path : branch && (entry || branch.matches('.wb-tree-group'))
      ? branch.dataset.uploadParent : parent;
    if (busy || !view || !current(view) || !parent || !path || entry?.hasAttribute('data-read-only') ||
        branch?.dataset.uploadParent === '') {
      clearHighlight();
      transfer.dropEffect = 'none';
      if (event.type === 'drop') notify(busy ? t('Caricamento in corso. Attendi il completamento.',
        'An upload is in progress. Wait for it to finish.') : uploadProblem('FORBIDDEN',t),true);
      return;
    }
    transfer.dropEffect = 'copy';
    if (event.type !== 'drop') {
      const next = entry ?? branch ?? surface;
      if (highlight !== next) {
        clearHighlight();
        highlight = next;
        highlight.classList.add('wb-drop-target');
        hint.textContent = t('Rilascia in ','Drop into ') + path;
        surface.append(hint);
      }
      return;
    }
    clearHighlight();
    const files = droppedFiles(transfer);
    if (!files) {
      notify(t('Trascina solo file leggibili, senza cartelle.', 'Drop readable files only. Folders are not supported.'),true);
      return;
    }
    void upload(view,path,files,surface === panel);
  }
  const controller = new doc.defaultView!.AbortController();
  for (const surface of [page,panel]) {
    for (const type of ['dragenter','dragover','dragleave','drop'] as const) {
      surface.addEventListener(type,drag,{capture:true,signal:controller.signal});
    }
  }
  function destination(path?: string) {
    if (path && path === parent) return;
    revision++;
    progress.box.remove();
    parent = path;
    selection = undefined;
    button.hidden = !path;
    button.title = path ? label() + ' · ' + path + ' · ' + limit : '';
    clearHighlight();
  }
  return {
    button, input,
    dispose: () => {
      controller.abort();
      active = undefined;
      destination();
    },
    bind(view?: UploadView) {
      active = view;
      button.setAttribute('aria-label', label());
      text.textContent = label();
      destination();
      return destination;
    },
  };
}
