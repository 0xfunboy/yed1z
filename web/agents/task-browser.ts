import type { AgentTask, Run } from '../../src/contracts.ts';
import type { AgentViewControls } from './team-view.ts';
import { statusTone, taskPaused } from './status.ts';

export const TASK_PAGE_SIZE = 24;
export type TaskFilter = 'all' | 'active' | 'queued' | 'attention' | 'complete';
export function taskState(task: AgentTask): string { return taskPaused(task) ? 'paused' : task.status; }
export function taskRoleLabel(task: AgentTask, labels: Record<string, string>): string {
  return task.roleDefinition?.name ?? labels[task.role] ?? task.role;
}
export function taskMatches(task: AgentTask, state: TaskFilter, role: string, query: string): boolean {
  const status = taskState(task);
  if (state === 'active' && status !== 'running') return false;
  if (state === 'queued' && status !== 'queued') return false;
  if (state === 'attention' && !['paused', 'blocked', 'failed', 'interrupted'].includes(status)) return false;
  if (state === 'complete' && !['succeeded', 'cancelled'].includes(status)) return false;
  if (role && (task.roleId ?? task.role) !== role) return false;
  return !query || [task.label, task.instruction, task.roleDefinition?.name, task.id].join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase());
}

/** Keep filter inputs mounted across SSE snapshots; only one bounded task page
 * is mounted. Logical task counts never imply simultaneous model capacity. */
class TaskBrowser {
  readonly root: HTMLElement;
  private readonly counts: HTMLElement;
  private readonly filters: HTMLElement;
  private readonly search: HTMLInputElement;
  private readonly status: HTMLSelectElement;
  private readonly roles: HTMLSelectElement;
  private readonly list: HTMLElement;
  private readonly pageLabel: HTMLElement;
  private readonly previous: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private readonly paging: HTMLElement;
  private run?: Run;
  private ui: AgentViewControls;
  private selected = '';
  private page = 0;
  private selectTask: (id: string) => void = () => {};
  private routeLabel: (id: string) => string | undefined = () => undefined;
  constructor(ui: AgentViewControls) {
    this.ui = ui;
    this.root = ui.el('section', 'task-browser');
    this.counts = ui.el('div', 'task-counts');
    this.filters = ui.el('div', 'task-filter-bar');
    this.search = ui.el('input'); this.search.type = 'search';
    // Explicit translations below keep the shared client independent of the
    // translation catalog version shipped by an older coordinator.
    const en = ui.document.documentElement.lang === 'en';
    this.root.setAttribute('aria-label', en ? 'Tasks' : 'Attività');
    this.search.placeholder = en ? 'Search tasks…' : 'Cerca attività…';
    this.search.setAttribute('aria-label', en ? 'Search tasks' : 'Cerca attività');
    this.status = ui.el('select'); this.status.setAttribute('aria-label', en ? 'Task status' : 'Stato delle attività');
    for (const [value, label] of [['all', en ? 'All states' : 'Tutti gli stati'], ['active', en ? 'Working' : 'Al lavoro'], ['queued', en ? 'Queued' : 'In coda'], ['attention', en ? 'Needs attention' : 'Da controllare'], ['complete', en ? 'Finished' : 'Concluse']]) {
      const option = ui.el('option', '', label); option.value = value; this.status.append(option);
    }
    this.roles = ui.el('select'); this.roles.setAttribute('aria-label', en ? 'Task role' : 'Ruolo delle attività');
    this.filters.append(this.search, this.status, this.roles);
    this.list = ui.el('div', 'task-list'); this.list.setAttribute('role', 'list');
    this.paging = ui.el('div', 'task-page-controls');
    this.previous = ui.button(en ? 'Previous' : 'Precedenti', () => { this.page--; this.render(); }, { className: 'button small subtle' });
    this.next = ui.button(en ? 'Next' : 'Successive', () => { this.page++; this.render(); }, { className: 'button small subtle' });
    this.pageLabel = ui.el('span'); this.pageLabel.setAttribute('role', 'status');
    this.paging.append(this.previous, this.pageLabel, this.next);
    this.root.append(this.counts, this.filters, this.list, this.paging);
    for (const input of [this.search, this.status, this.roles]) input.addEventListener(input === this.search ? 'input' : 'change', () => { this.page = 0; this.render(); });
  }
  update(run: Run, selected: string, ui: AgentViewControls, selectTask: (id: string) => void, routeLabel: (id: string) => string | undefined): void {
    const changed = this.run?.id !== run.id;
    if (changed) { this.page = 0; this.search.value = ''; this.status.value = 'all'; this.roles.value = ''; }
    this.run = run; this.ui = ui; this.selectTask = selectTask; this.routeLabel = routeLabel;
    const role = this.roles.value;
    const choices = new Map(run.tasks.map(task => [task.roleId ?? task.role, taskRoleLabel(task, ui.roleLabels)]));
    const signature = JSON.stringify([...choices]);
    if (this.roles.dataset.choices !== signature) {
      this.roles.replaceChildren();
      const all = ui.el('option', '', ui.document.documentElement.lang === 'en' ? 'All roles' : 'Tutti i ruoli'); all.value = ''; this.roles.append(all);
      for (const [id, name] of choices) { const option = ui.el('option', '', name); option.value = id; this.roles.append(option); }
      this.roles.value = choices.has(role) ? role : ''; this.roles.dataset.choices = signature;
    }
    if (selected && selected !== this.selected) {
      const task = run.tasks.find(t => t.id === selected);
      if (task && !taskMatches(task, this.status.value as TaskFilter, this.roles.value, this.search.value)) {
        this.status.value = 'all'; this.roles.value = ''; this.search.value = '';
      }
      const index = this.filtered().findIndex(task => task.id === selected);
      if (index >= 0) this.page = Math.floor(index / TASK_PAGE_SIZE);
    }
    this.selected = selected; this.render();
  }
  private filtered(): AgentTask[] { return this.run?.tasks.filter(task => taskMatches(task, this.status.value as TaskFilter, this.roles.value, this.search.value.trim())) ?? []; }
  private render(): void {
    const ui = this.ui, run = this.run; if (!run) return;
    const en = ui.document.documentElement.lang === 'en';
    const tasks = this.filtered(); this.page = Math.max(0, Math.min(this.page, Math.max(0, Math.ceil(tasks.length / TASK_PAGE_SIZE) - 1)));
    this.counts.hidden = run.tasks.length <= 5;
    this.filters.hidden = this.counts.hidden && !this.search.value && this.status.value === 'all' && !this.roles.value;
    this.paging.hidden = tasks.length <= TASK_PAGE_SIZE;
    this.counts.replaceChildren();
    for (const [value, name] of [[run.tasks.length, en ? 'planned' : 'pianificate'], [run.tasks.filter(t => taskState(t) === 'running').length, en ? 'active' : 'attive'], [run.tasks.filter(t => taskState(t) === 'queued').length, en ? 'queued' : 'in coda'], [run.tasks.filter(t => taskState(t) === 'succeeded').length, en ? 'done' : 'concluse']] as const) {
      const stat = ui.el('span'); stat.append(ui.el('strong', '', String(value)), ' ' + name); this.counts.append(stat);
    }
    const focused = this.list.contains(ui.document.activeElement) ? (ui.document.activeElement as HTMLElement).dataset.taskId : undefined;
    this.list.replaceChildren();
    const start = this.page * TASK_PAGE_SIZE, visible = tasks.slice(start, start + TASK_PAGE_SIZE);
    let previousRole = '';
    for (const task of visible) {
      const role = taskRoleLabel(task, ui.roleLabels), state = taskState(task);
      if (!this.counts.hidden && role !== previousRole) { this.list.append(ui.el('h4', 'task-group-label', role)); previousRole = role; }
      const item = ui.el('div'); item.setAttribute('role', 'listitem'); item.setAttribute('aria-posinset', String(tasks.indexOf(task) + 1)); item.setAttribute('aria-setsize', String(tasks.length));
      const button = ui.el('button', `task-card ${state}${task.id === this.selected ? ' selected' : ''}`); button.type = 'button'; button.dataset.taskId = task.id;
      button.setAttribute('aria-pressed', String(task.id === this.selected));
      const heading = ui.el('div', 'task-role'); heading.append(ui.el('i', `status-dot ${statusTone(state)}`), ui.el('span', 'task-title', task.label));
      const model = this.routeLabel(task.routeId) ?? (task.routeId === 'service' ? 'Coordinator' : task.routeId);
      const footer = ui.el('div', 'task-footer'); footer.append(ui.el('span', 'task-model', [this.counts.hidden && role !== task.label ? role : '', model].filter(Boolean).join(' · ')), ui.el('span', '', ui.labels[state] ?? state));
      button.append(heading, footer);
      if (task.dependencies.length) button.append(ui.el('p', 'task-deps', (en ? 'After: ' : 'Dopo: ') + task.dependencies.map(id => run.tasks.find(t => t.id === id)?.label ?? id).join(' · ')));
      button.addEventListener('click', () => this.selectTask(task.id)); item.append(button); this.list.append(item);
    }
    if (!tasks.length) this.list.append(ui.el('p', 'fine-print', en ? 'No tasks match these filters.' : 'Nessuna attività corrisponde ai filtri.'));
    this.pageLabel.textContent = tasks.length ? `${start + 1}–${start + visible.length} / ${tasks.length}` : '0';
    this.previous.disabled = this.page === 0; this.next.disabled = start + visible.length >= tasks.length;
    if (focused) [...this.list.querySelectorAll<HTMLButtonElement>('[data-task-id]')].find(b => b.dataset.taskId === focused)?.focus({ preventScroll: true });
  }
}
const browsers = new WeakMap<HTMLElement, TaskBrowser>();
export function taskBrowser(host: HTMLElement, run: Run, selected: string, ui: AgentViewControls, selectTask: (id: string) => void, routeLabel: (id: string) => string | undefined): HTMLElement {
  let browser = browsers.get(host);
  if (!browser || browser.root.lang !== ui.document.documentElement.lang) { browser = new TaskBrowser(ui); browser.root.lang = ui.document.documentElement.lang; browsers.set(host, browser); }
  browser.update(run, selected, ui, selectTask, routeLabel); return browser.root;
}
