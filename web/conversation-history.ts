import { createIcon } from './ui/icons.ts';
import type { Conversation } from '../src/contracts.ts';

interface Row {
  row: HTMLElement;
  open: HTMLButtonElement;
  title: HTMLElement;
  detail: HTMLElement;
  options: HTMLButtonElement;
}

/** Keep focus and scroll position as live events refresh the sidebar. Buttons
 * resolve the current record by ID, including titles edited in another window. */
export class ConversationHistory {
  private readonly rows = new Map<string, Row>();
  private readonly empty: HTMLElement;
  private readonly list: HTMLElement;
  private readonly activate: (id: string) => void;
  private readonly manage: (id: string) => void;
  constructor(list: HTMLElement, activate: (id: string) => void, manage: (id: string) => void) {
    this.list = list; this.activate = activate; this.manage = manage;
    const doc = list.ownerDocument;
    this.empty = doc.createElement('p');
    this.empty.className = 'empty';
  }

  private create(id: string): Row {
    const doc = this.list.ownerDocument;
    const row = doc.createElement('div'); row.className = 'history-row';
    const open = doc.createElement('button'); open.type = 'button'; open.className = 'history-item'; open.dataset.conversationId = id;
    const title = doc.createElement('strong'); title.className = 'truncate';
    const detail = doc.createElement('small'); open.append(title, detail);
    const options = doc.createElement('button'); options.type = 'button'; options.className = 'history-options';
    options.dataset.conversationOptions = id; options.append(createIcon(doc, 'more')); options.setAttribute('aria-haspopup', 'dialog');
    open.addEventListener('click', () => this.activate(id));
    options.addEventListener('click', () => this.manage(id));
    row.append(open, options);
    return { row, open, title, detail, options };
  }

  update(conversations: Conversation[], selectedId: string, emptyMessage: string, detail: (c: Conversation) => string, optionsLabel: (title: string) => string): void {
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
      if (item.title.textContent !== c.title) item.title.textContent = c.title;
      const meta = detail(c);
      if (item.detail.textContent !== meta) {
        item.detail.textContent = meta;
      }
      item.options.setAttribute('aria-label', optionsLabel(c.title));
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

  focus(id: string, options = false): boolean {
    const item = this.rows.get(id);
    if (!item?.row.isConnected) return false;
    (options ? item.options : item.open).focus();
    return true;
  }

  clear(): void { this.rows.clear(); this.list.replaceChildren(); }
}
