import { createIcon } from './icons.ts';

interface DialogOptions {
  title: string;
  description?: string;
  className?: string;
  closeLabel: string;
}

let sequence = 0;

/** One focus/announcement contract for every dialog in the shared application. */
export function openDialog(root: HTMLElement, options: DialogOptions): { dialog: HTMLDialogElement; body: HTMLElement; back: HTMLButtonElement } {
  const document = root.ownerDocument;
  const active = document.activeElement as HTMLElement | null;
  const dialog = document.createElement('dialog');
  dialog.className = `dialog ${options.className ?? ''}`;
  const header = document.createElement('header'); header.className = 'dialog-header';
  const title = document.createElement('h2'); title.id = `yed1z-dialog-${++sequence}`; title.textContent = options.title;
  dialog.setAttribute('aria-label', options.title);
  const close = document.createElement('button'); close.type = 'button'; close.className = 'icon-button';
  close.title = options.closeLabel; close.setAttribute('aria-label', options.closeLabel);
  close.append(createIcon(document, 'close'));
  close.addEventListener('click', () => dialog.close());
  const back = document.createElement('button');
  back.type = 'button'; back.className = 'icon-button dialog-back';
  back.hidden = !root.querySelector('dialog[open]');
  back.title = document.documentElement.lang === 'en' ? 'Back' : 'Indietro';
  back.setAttribute('aria-label', back.title);
  back.append(createIcon(document, 'back'));
  back.addEventListener('click', () => {
    const event = new document.defaultView!.Event('omnirein-back', { cancelable: true });
    if (dialog.dispatchEvent(event)) dialog.close();
  });
  header.append(back, title, close);
  if (options.description) {
    const description = document.createElement('p'); description.id = title.id + '-description'; description.textContent = options.description;
    header.append(description); dialog.setAttribute('aria-describedby', description.id);
  }
  const body = document.createElement('div'); body.className = 'dialog-body';
  dialog.append(header, body); root.append(dialog);
  dialog.addEventListener('close', () => {
    // A native close event may arrive after another dialog or control took focus.
    const focused = document.activeElement;
    const restore = !focused || focused === document.body || focused === document.documentElement || dialog.contains(focused);
    dialog.remove();
    const top = Array.from(root.querySelectorAll('dialog[open]')).at(-1);
    const invoker = active?.isConnected ? active : active?.id ? document.getElementById(active.id) : null;
    if (restore && invoker && root.contains(invoker) && (!top || top.contains(invoker))) invoker.focus();
  });
  if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
  return { dialog, body, back };
}
