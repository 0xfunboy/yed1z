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
  private readonly hint: HTMLElement;
  private anchor?: HTMLButtonElement;
  private hideTimer?: ReturnType<typeof setTimeout>;
  private empty: HTMLElement;
  private readonly stop: AbortController;

  private readonly list: HTMLElement;
  private readonly activate: (id: string) => void;
  private readonly manage: (id: string) => void;
  constructor(list: HTMLElement, activate: (id: string) => void, manage: (id: string) => void) {
    this.list = list; this.activate = activate; this.manage = manage;
    const doc = list.ownerDocument;
    this.stop = new doc.defaultView!.AbortController();
    this.empty = doc.createElement('p');
    this.empty.className = 'empty';
    this.hint = doc.createElement('div');
    this.hint.id = 'history-title-tooltip';
    this.hint.className = 'history-title-tooltip';
    this.hint.setAttribute('role', 'tooltip');
    this.hint.hidden = true;
    list.closest('#shell')!.append(this.hint);
    doc.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this.anchor) {
        this.hide(); event.preventDefault(); event.stopPropagation();
      }
    }, { capture: true, signal: this.stop.signal });
    doc.addEventListener('scroll', () => this.hide(), {capture: true, passive: true, signal: this.stop.signal});
    doc.defaultView!.addEventListener('resize', () => this.hide(), {signal: this.stop.signal});
  }

  private hide(): void {
    clearTimeout(this.hideTimer);
    this.anchor?.removeAttribute('aria-describedby');
    this.anchor = undefined;
    this.hint.hidden = true;
    this.hint.textContent = '';
  }

  private leave(): void {
    clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => {
      if (this.list.ownerDocument.activeElement !== this.anchor) this.hide();
    }, 140);
  }

  private show(button: HTMLButtonElement): void {
    this.hide();
    this.anchor = button;
    this.hint.textContent = button.querySelector('strong')?.textContent ?? '';
    button.setAttribute('aria-describedby', this.hint.id);
    this.hint.hidden = false;
    // Anchor outside the complete row, including its options control. A tooltip
    // is descriptive, never an interactive overlay above the next action.
    const rect = (button.closest('.history-row') ?? button).getBoundingClientRect();
    const box = this.hint.getBoundingClientRect(), view = this.list.ownerDocument.defaultView!;
    const beside = rect.right + box.width + 12 <= view.innerWidth;
    const left = beside ? rect.right + 8 : Math.max(6, Math.min(rect.left, view.innerWidth - box.width - 6));
    const top = beside ? rect.top : rect.bottom + box.height + 8 < view.innerHeight ? rect.bottom + 4 : rect.top - box.height - 4;
    this.hint.style.left = left + 'px';
    this.hint.style.top = Math.max(6, Math.min(top, view.innerHeight - box.height - 6)) + 'px';
  }

  private create(id: string): Row {
    const doc = this.list.ownerDocument;
    const row = doc.createElement('div'); row.className = 'history-row';
    const open = doc.createElement('button'); open.type = 'button'; open.className = 'history-item'; open.dataset.conversationId = id;
    const title = doc.createElement('strong'); title.className = 'truncate';
    const detail = doc.createElement('small'); open.append(title, detail);
    const options = doc.createElement('button'); options.type = 'button'; options.className = 'history-options';
    options.dataset.conversationOptions = id; options.append(createIcon(doc, 'more')); options.setAttribute('aria-haspopup', 'dialog');
    open.addEventListener('click', () => { this.hide(); this.activate(id); });
    open.addEventListener('pointerenter', event => { if (event.pointerType !== 'touch') this.show(open); });
    open.addEventListener('pointerleave', () => this.leave());
    open.addEventListener('focus', () => this.show(open)); open.addEventListener('blur', () => this.hide());
    options.addEventListener('click', () => { this.hide(); this.manage(id); });
    options.addEventListener('pointerenter', () => this.hide());
    options.addEventListener('focus', () => this.hide());
    row.append(open, options);
    return { row, open, title, detail, options };
  }

  update(conversations: Conversation[], selectedId: string, emptyMessage: string, detail: (c: Conversation) => string, optionsLabel: (title: string) => string): void {
    const visible = new Set(conversations.map(c => c.id));
    for (const [id, item] of this.rows) if (!visible.has(id)) {
      if (this.anchor === item.open) this.hide();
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
      if (item.title.textContent !== c.title) {
        item.title.textContent = c.title;
        if (this.anchor === item.open) this.show(item.open);
      }
      const meta = detail(c);
      if (item.detail.textContent !== meta) {
        item.detail.textContent = meta;
      }
      const label = optionsLabel(c.title);
      item.options.setAttribute('aria-label', label); item.options.title = label;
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

  clear(): void { this.hide(); this.rows.clear(); this.list.replaceChildren(); }
  dispose(): void { this.clear(); this.stop.abort(); this.hint.remove(); }
}
