import { shortConversationTitle } from '../src/shared/conversation-title.ts';
import type { Conversation } from '../src/contracts.ts';
import { createIcon } from './ui/icons.ts';

interface Row {
  row: HTMLElement;
  open: HTMLButtonElement;
  title: HTMLElement;
  info: HTMLButtonElement;
  machine?: HTMLElement;
}

/** Keep focus and scroll position as live events refresh the sidebar. Buttons
 * resolve the current record by ID, including titles edited in another window. */
export class ConversationHistory {
  private readonly rows = new Map<string, Row>();
  private readonly empty: HTMLElement;
  private readonly list: HTMLElement;
  private readonly activate: (id: string) => void;
  private readonly inspect: (id: string) => void;
  constructor(list: HTMLElement, activate: (id: string) => void, inspect: (id: string) => void) {
    this.list = list; this.activate = activate; this.inspect = inspect;
    const doc = list.ownerDocument;
    this.empty = doc.createElement('p');
    this.empty.className = 'empty';
  }

  private create(id: string): Row {
    const doc = this.list.ownerDocument;
    const row = doc.createElement('div'); row.className = 'history-row record-row';
    const open = doc.createElement('button'); open.type = 'button'; open.className = 'history-item'; open.dataset.conversationId = id;
    const title = doc.createElement('strong');
    open.append(title);
    open.addEventListener('click', () => this.activate(id));

    const info = doc.createElement('button'); info.type = 'button'; info.className = 'record-info-button';
    info.setAttribute('aria-haspopup', 'dialog');
    info.append(createIcon(doc, 'info'));
    info.addEventListener('click', () => this.inspect(id));
    row.append(open, info);
    return { row, open, title, info };
  }

  update(conversations: Conversation[], selectedId: string, emptyMessage: string, infoLabel: string, machineName?: (chat: Conversation) => string): void {
    const visible = new Set(conversations.map(c => c.id));
    for (const [id, item] of this.rows) if (!visible.has(id)) {
      item.row.remove(); this.rows.delete(id);
    }
    if (!conversations.length) {
      this.empty.textContent = emptyMessage;
      if (!this.empty.isConnected) this.list.append(this.empty);
      return;
    }
    this.empty.remove();
    let cursor = this.list.firstElementChild;
    for (const c of conversations) {
      const item = this.rows.get(c.id) ?? this.create(c.id);
      this.rows.set(c.id, item);
      const title = shortConversationTitle(c.title);
      if (item.title.textContent !== title) item.title.textContent = title;
      const machine = machineName?.(c);
      if (machine) {
        if (!item.machine) {
          item.machine = this.list.ownerDocument.createElement('small');
          item.machine.className = 'history-machine';
          item.machine.append(createIcon(this.list.ownerDocument, 'server'), this.list.ownerDocument.createElement('span'));
          item.open.append(item.machine);
        }
        const text = item.machine.lastElementChild!;
        if (text.textContent !== machine) text.textContent = machine;
      } else if (item.machine) {
        item.machine.remove();
        item.machine = undefined;
      }
      const label = [infoLabel, title, machine].filter(Boolean).join(' · ');
      if (item.info.getAttribute('aria-label') !== label) item.info.setAttribute('aria-label', label);
      item.open.classList.toggle('active', c.id === selectedId);
      if (c.id === selectedId) item.open.setAttribute('aria-current', 'true');
      else item.open.removeAttribute('aria-current');
      if (cursor !== item.row) {
        const focused = item.row.contains(this.list.ownerDocument.activeElement) ? this.list.ownerDocument.activeElement as HTMLElement : null;
        this.list.insertBefore(item.row, cursor);
        focused?.focus({preventScroll: true});
      }
      cursor = item.row.nextElementSibling;
    }
  }

  clear(): void { this.rows.clear(); this.list.replaceChildren(); }
}
