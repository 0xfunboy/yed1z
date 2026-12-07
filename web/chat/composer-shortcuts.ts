export interface ComposerCommand {
  name: string;
  label: string;
  open: () => void;
}

interface PromptHistory {
  scope: string;
  requests: ReadonlyArray<{id: string; text: string}>;
}

/** Keyboard interactions stay in the composer and use the same controls as the toolbar. */
export class ComposerShortcuts {
  private selected = 0;
  private signature = '';
  private dismissed?: string;
  private recalled?: {scope: string; id: string};

  private readonly input: HTMLTextAreaElement;
  private readonly list: HTMLElement;
  private readonly commands: () => ComposerCommand[];
  private readonly history: () => PromptHistory;

  constructor(input: HTMLTextAreaElement, list: HTMLElement, commands: () => ComposerCommand[], history: () => PromptHistory) {
    this.input = input;
    this.list = list;
    this.commands = commands;
    this.history = history;
    input.addEventListener('focus', () => this.sync());
    input.addEventListener('blur', event => { if (event.relatedTarget !== input.form?.querySelector('#send')) this.hide(); });
    input.addEventListener('input', () => { this.dismissed = undefined; this.recalled = undefined; this.sync(); });
    list.addEventListener('pointerdown', event => event.preventDefault());
    list.addEventListener('click', event => {
      const row = (event.target as Element).closest<HTMLElement>('[data-command]');
      if (row && this.list.contains(row)) this.choose(row.dataset.command);
    });
  }

  private matches(): ComposerCommand[] {
    const value = this.input.value;
    const active = this.input.ownerDocument.activeElement;
    if (!/^\/[a-z]*$/i.test(value) || this.dismissed === value || (active !== this.input && active !== this.input.form?.querySelector('#send'))) return [];
    return this.commands().filter(command => command.name.startsWith(value.slice(1).toLowerCase()));
  }

  private hide(): void {
    this.signature = '';
    this.selected = 0;
    this.list.hidden = true;
    this.input.removeAttribute('aria-activedescendant');
    this.list.replaceChildren();
  }

  sync(): void {
    const options = this.matches();
    if (!options.length) { if (!this.list.hidden) this.hide(); return; }
    const signature = JSON.stringify(options.map(command => [command.name, command.label]));
    if (signature !== this.signature) {
      this.selected = 0;
      this.signature = signature;
      this.list.replaceChildren(...options.map(command => {
        const doc = this.input.ownerDocument;
        const row = doc.createElement('button');
        row.type = 'button'; row.tabIndex = -1;
        row.id = this.list.id + '-' + command.name;
        row.dataset.command = command.name;
        row.setAttribute('role', 'option');
        const name = doc.createElement('code');
        name.textContent = '/' + command.name;
        row.append(name, doc.createTextNode(command.label));
        return row;
      }));
    }
    this.list.hidden = false;
    this.list.querySelectorAll('button').forEach((row, i) => row.setAttribute('aria-selected', String(i === this.selected)));
    this.input.setAttribute('aria-activedescendant', this.list.children[this.selected]!.id);
  }

  private setText(value: string): void {
    this.input.value = value;
    this.input.setSelectionRange(value.length, value.length);
    this.input.dispatchEvent(new this.input.ownerDocument.defaultView!.Event('input', { bubbles: true }));
  }

  private recall(direction: number): boolean {
    if (this.input.selectionStart !== this.input.value.length || this.input.selectionEnd !== this.input.value.length) return false;
    const {scope, requests} = this.history();
    if (!requests.length) return false;
    const pos = this.recalled?.scope === scope ? requests.findIndex(request => request.id === this.recalled!.id && request.text === this.input.value) : -1;
    if (pos < 0 && (this.input.value !== '' || direction > 0)) return false;
    const next = pos < 0 ? requests.length - 1 : Math.max(0, pos + direction);
    const request = requests[next];
    this.setText(request?.text ?? '');
    this.recalled = request ? { scope, id: request.id } : undefined;
    // A previous prompt beginning with '/' must remain reusable as literal text.
    if (this.input.value.startsWith('/')) { this.dismissed = this.input.value; this.hide(); }
    return true;
  }

  choose(name?: string): boolean {
    if (this.list.hidden) return false;
    const options = this.matches();
    const command = name ? options.find(item => item.name === name) : options[this.selected];
    if (!command) return false;
    this.recalled = undefined;
    this.setText('');
    command.open();
    return true;
  }

  keydown(event: KeyboardEvent): boolean {
    if (event.isComposing || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false;
    if (!this.list.hidden) {
      if (event.key === 'Escape') { this.dismissed = this.input.value; this.hide(); return true; }
      if (event.key === 'Enter' || event.key === 'Tab') return this.choose();
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const length = this.list.children.length;
        this.selected = (this.selected + (event.key === 'ArrowDown' ? 1 : -1) + length) % length;
        this.sync();
        this.list.children[this.selected]?.scrollIntoView?.({block:'nearest'});
        return true;
      }
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return false;
    return this.recall(event.key === 'ArrowUp' ? -1 : 1);
  }
}
