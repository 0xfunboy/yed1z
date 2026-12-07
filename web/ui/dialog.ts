import { createIcon } from './icons.ts';

interface DialogOptions {
  title: string;
  description?: string;
  className?: string;
  closeLabel: string;
}

let sequence = 0;

/** One focus/announcement contract for every dialog in the shared application. */
export function openDialog(root: HTMLElement, options: DialogOptions): { dialog: HTMLDialogElement; body: HTMLElement } {
  const document = root.ownerDocument;
  const active = document.activeElement as HTMLElement | null;
  const dialog = document.createElement('dialog');
  dialog.className = `dialog ${options.className ?? ''}`;
  const header = document.createElement('header'); header.className = 'dialog-header';
  const copy = document.createElement('div');
  const title = document.createElement('h2'); title.id = `yed1z-dialog-${++sequence}`; title.textContent = options.title;
  dialog.setAttribute('aria-label', options.title);
  copy.append(title);
  if (options.description) {
    const description = document.createElement('p'); description.id = title.id + '-description'; description.textContent = options.description;
    copy.append(description); dialog.setAttribute('aria-describedby', description.id);
  }
  const close = document.createElement('button'); close.type = 'button'; close.className = 'icon-button';
  close.title = options.closeLabel; close.setAttribute('aria-label', options.closeLabel);
  close.append(createIcon(document, 'close'));
  close.addEventListener('click', () => dialog.close());
  header.append(copy, close);
  const body = document.createElement('div'); body.className = 'dialog-body';
  dialog.append(header, body); root.append(dialog);
  dialog.addEventListener('close', () => {
    // A native close event may arrive after another dialog or control took focus.
    const focused = document.activeElement;
    const restore = !focused || focused === document.body || focused === document.documentElement || dialog.contains(focused);
    dialog.remove();
    if (restore && active?.isConnected && !root.querySelector('dialog[open]')) active.focus();
  });
  if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
  return { dialog, body };
}
