import type { Account, AgentTask, Bootstrap, ContextReport, ModelRoute, Project, Run, RunEvent } from '../../src/contracts.ts';
import type { ViewControls } from '../ui/controls.ts';
import { renderMarkdown } from '../markdown.ts';
import { activeRunStatuses, closedRunStatuses, statusTone, taskPaused } from './status.ts';

export interface AgentViewControls extends ViewControls {
  labels: Record<string, string>;
  roleLabels: Record<string, string>;
}
interface GraphOptions {
  selectedTaskId: string;
  width: number;
  journey?: boolean;
  selectTask(id: string): void;
}
interface PanelOptions extends GraphOptions {
  run?: Run;
  approvals: HTMLElement[];
  canWrite: boolean;
  routeLabel(id: string): string | undefined;
  runAction(run: Run, action: 'pause' | 'resume' | 'cancel'): Promise<void>;
  steerDialog(run: Run): void;
  openReleases(): void;
  renderRunOperations(parent: HTMLElement, run: Run, uncertainOnly: boolean): void;
}
interface DetailOptions {
  selectedTaskId: string;
  tab: 'output' | 'events' | 'context';
  historical: boolean;
  run?: Run;
  project?: Project;
  data?: Pick<Bootstrap, 'targets' | 'nodes' | 'evidence'>;
  operator: boolean;
  route(id?: string): ModelRoute | undefined;
  account(id?: string): Account | undefined;
  progress?: { text: string; incomplete: boolean };
  events: RunEvent[];
  journeyEventId?: number;
  close(): void;
  selectTab(tab: 'output' | 'events' | 'context'): void;
  contextElement(report: ContextReport): HTMLElement;
  modelDialog(task: AgentTask): void;
  taskAction(task: AgentTask, action: 'pause' | 'resume' | 'cancel'): Promise<void>;
  taskSteerDialog(task: AgentTask): void;
  textDialog(title: string, text: string): void;
}

/** A presentation boundary: snapshots and callbacks in, rendered agent state out.
 * Execution permissions remain enforced by the coordinator. */
export function renderTeamPanel(body: HTMLElement, ui: AgentViewControls, options: PanelOptions): { left: string; right: string } {
  const scrollTop = body.scrollTop;
  const focusedTask = body.contains(ui.document.activeElement) ? ui.document.activeElement?.closest('[data-graph-task], [data-task-id]') : undefined;
  const focusKey = focusedTask?.getAttribute('data-graph-task') ?? focusedTask?.getAttribute('data-task-id');
  const run = options.run; body.replaceChildren(...options.approvals);
  if (!run) {
    const empty = ui.el('div', 'team-empty'); empty.append(ui.icon('people'), ui.el('strong', '', ui.t('Dai una direzione alla squadra.')), ui.el('p', '', ui.t('Quando avvii una missione, qui vedi chi lavora, con quale modello, da cosa dipende ogni attività e cosa ha prodotto.')));
    body.append(empty); return { left: ui.t('Nessuna attività in corso'), right: '' };
  }
  const card = ui.el('div', 'run-card'); const header = ui.el('div', 'row spread'); header.append(ui.el('span', 'eyebrow', run.mode === 'mission' ? ui.t('MISSIONE') : ui.t('CONVERSAZIONE')), ui.pill(run.status)); card.append(header, ui.el('h3', '', run.goal));
  const complete = run.tasks.filter(item => item.status === 'succeeded').length;
  if (run.tasks.length) { const meter = ui.progress(complete / run.tasks.length * 100); meter.classList.add('progress-line'); const copy = ui.el('div', 'progress-copy'); copy.append(ui.el('span', '', ui.t`${complete}/${run.tasks.length} attività`), ui.el('span', '', ui.t`Iterazione ${run.iteration}/${run.maxIterations}`)); card.append(meter, copy); }
  const controls = ui.el('div', 'run-controls');
  if (run.mode === 'chat') {
    if (!closedRunStatuses.has(run.status)) controls.append(ui.button(ui.t('Interrompi risposta'), () => options.runAction(run, 'cancel'), { className: 'button small danger', icon: 'stop', disabled: !options.canWrite }));
  } else if (activeRunStatuses.has(run.status)) controls.append(ui.button(ui.t('Pausa'), () => options.runAction(run, 'pause'), { className: 'button small subtle', icon: 'pause', disabled: !options.canWrite }), ui.button(ui.t('Guida'), () => options.steerDialog(run), { className: 'button small subtle', icon: 'edit', disabled: !options.canWrite }), ui.button('Stop', () => options.runAction(run, 'cancel'), { className: 'button small danger', icon: 'stop', disabled: !options.canWrite }));
  else if (['paused', 'interrupted'].includes(run.status)) controls.append(ui.button(ui.t('Riprendi'), () => options.runAction(run, 'resume'), { className: 'button small primary', icon: 'play', disabled: !options.canWrite || !!run.operations?.some(operation => operation.state === 'uncertain') }), ui.button(ui.t('Annulla'), () => options.runAction(run, 'cancel'), { className: 'button small danger', disabled: !options.canWrite }));
  else if (run.status === 'awaiting_release') controls.append(ui.button(ui.t('Esamina la consegna'), options.openReleases, { className: 'button small primary', icon: 'rocket' }), ui.button(ui.t('Annulla'), () => options.runAction(run, 'cancel'), { className: 'button small subtle', disabled: !options.canWrite }));
  else if (!closedRunStatuses.has(run.status)) controls.append(ui.button(ui.t('Metti in pausa'), () => options.runAction(run, 'pause'), { className: 'button small', icon: 'pause', disabled: !options.canWrite }), ui.button(ui.t('Annulla'), () => options.runAction(run, 'cancel'), { className: 'button small danger', disabled: !options.canWrite }));
  if (run.phase && run.phase !== run.status) card.append(ui.el('p', 'run-phase', run.phase));
  if (run.error) card.append(ui.el('p', 'fine-print', run.error)); if (controls.childElementCount) card.append(controls); body.append(card);
  options.renderRunOperations(body, run, true);
  const heading = ui.el('div', 'section-heading'); heading.append(ui.el('span', 'eyebrow', ui.t('AGENTI E DIPENDENZE')), ui.el('span', 'fine-print', ui.t`max ${run.maxParallel} in parallelo`)); body.append(heading);
  if (run.tasks.length > 1) body.append(renderTaskGraph(run, ui, { selectedTaskId: options.selectedTaskId, width: options.width, selectTask: options.selectTask }));
  const list = ui.el('div', 'task-list');
  for (const [index, task] of run.tasks.entries()) {
    const visibleStatus = taskPaused(task) ? 'paused' : task.status;
    const button = ui.el('button', `task-card ${visibleStatus} ${task.id === options.selectedTaskId ? 'selected' : ''}`); button.type = 'button'; button.dataset.taskId = task.id;
    const role = ui.el('div', 'task-role'); role.append(ui.el('i', `status-dot ${statusTone(visibleStatus)}`), ui.document.createTextNode(ui.roleLabels[task.role] ?? task.role), ui.el('span', 'task-number', String(index + 1).padStart(2, '0')));
    const footer = ui.el('div', 'task-footer'); footer.append(ui.el('span', 'task-model', task.role === 'tester' ? ui.t('Verifiche eseguibili') : task.role === 'release' ? ui.t('Ricetta di rilascio') : task.routeId === 'service' ? 'Coordinator' : options.routeLabel(task.routeId) ?? task.routeId), ui.el('span', '', ui.labels[visibleStatus] ?? visibleStatus));
    button.append(role, ui.el('p', 'task-title', task.label), footer);
    if (task.dependencies.length) button.append(ui.el('p', 'task-deps', ui.t`Dopo: ${task.dependencies.map(id => run.tasks.find(item => item.id === id)?.label ?? id).join(' · ')}`));
    button.addEventListener('click', () => options.selectTask(task.id)); list.append(button);
  }
  if (!run.tasks.length) list.append(ui.el('p', 'empty', run.mode === 'chat' ? closedRunStatuses.has(run.status) ? ui.t('Risposta diretta. Nessuna squadra avviata.') : ui.t('Risposta diretta, senza pianificazione della squadra.') : ui.t('L’orchestratore sta preparando il piano di lavoro.')));
  body.append(list);
  const left = ui.t`${run.budget.callsUsed}/${run.budget.maxModelCalls} chiamate`;
  const right = ui.t`${ui.formatNumber(run.budget.outputTokensUsed)} token output`;
  body.scrollTop = scrollTop;
  if (focusKey) Array.from(body.querySelectorAll<HTMLElement>('[data-graph-task], [data-task-id]')).find(element => (focusedTask?.hasAttribute('data-graph-task') ? element.getAttribute('data-graph-task') : element.getAttribute('data-task-id')) === focusKey)?.focus({ preventScroll: true });
  return { left, right };
}

export function renderAgentDetail(target: HTMLElement, ui: AgentViewControls, options: DetailOptions): void {
  const { run, historical } = options;
  const sameTask = target.dataset.detailTask === options.selectedTaskId;
  const focusTab = sameTask && target.contains(ui.document.activeElement)
    ? (ui.document.activeElement as HTMLElement)?.dataset.taskTab : undefined;
  const expanded = sameTask ? [...target.querySelectorAll<HTMLDetailsElement>('details[data-detail-section][open]')].map(item => item.dataset.detailSection) : [];
  target.dataset.detailTask = options.selectedTaskId;
  const task = run?.tasks.find(item => item.id === options.selectedTaskId); target.replaceChildren(); target.hidden = !task; if (!task || !run) return;
  const heading = ui.el('div', 'row spread'); heading.append(ui.el('h3', '', task.label), ui.button('', options.close, { className: 'icon-button', icon: 'close', title: ui.t('Chiudi dettaglio agente') })); target.append(heading);
  const route = options.route(task.routeId); const account = options.account(route?.accountId); const meta = ui.el('dl', 'detail-meta');
  const coordinatorPlan = task.routeId === 'service';
  const deterministic = coordinatorPlan || ['tester', 'release'].includes(task.role); const targetConfig = options.data?.targets.find(item => item.id === (run.spec?.targetId ?? options.project?.targetId));
  const nodeNames = route?.nodeIds.map(id => options.data?.nodes.find(item => item.id === id)?.label ?? id).join(', ');
  for (const [label, text] of [[ui.t('Agente'), ui.roleLabels[task.role] ?? task.role], [deterministic ? ui.t('Motore') : ui.t('Modello'), coordinatorPlan ? 'Coordinator' : deterministic ? task.role === 'tester' ? ui.t('Verifica eseguibile') : ui.t('Controller di rilascio') : route?.label ?? (task.routeId || '—')], ['Account', deterministic ? '—' : account?.label ?? '—'], [ui.t('Inferenza'), nodeNames || (route && !deterministic ? ui.t('Provider remoto') : '—')], ['Workspace', !coordinatorPlan && targetConfig && run.mode === 'mission' ? `${targetConfig.label} · ${run.worktree?.workspace ?? run.spec?.workspace ?? options.project?.workspace ?? '.'}` : '—'], [ui.t('Stato'), taskPaused(task) ? ui.t('In pausa') : ui.labels[task.status] ?? task.status]]) meta.append(ui.el('dt', '', label), ui.el('dd', '', text));
  if (run.mode === 'mission') meta.append(ui.el('dt','',ui.t('Missione')),ui.el('dd','',run.id));
  if (run.worktree) {
    meta.append(ui.el('dt','','Base Git'),ui.el('dd','',run.worktree.baseCommit.slice(0,12)));
    if (run.worktree.candidateCommit) meta.append(ui.el('dt','',ui.t('Candidato Git')),ui.el('dd','',run.worktree.candidateCommit.slice(0,12)));
  }
  if (task.plannerModel) meta.append(ui.el('dt','',ui.t('Assegnato dal planner')),ui.el('dd','',task.plannerModel.label));
  target.append(meta);
  if (task.routing) {
    const decision = task.routing;
    const selection = decision.accountDecision ? ui.t`Modello selezionato · Account ${options.account(decision.accountDecision.accountId)?.label ?? decision.accountDecision.accountId}` : decision.switched ? ui.t('Alternativa selezionata') : ui.t('Modello selezionato');
    target.append(ui.el('p','routing-decision',ui.t`${selection} · ${decision.reason} · attesa osservata ${ui.value(decision.waitMs / 1000, ' s')}`));
  }
  if (task.routing?.estimate) {
    const estimate = task.routing.estimate;
    const detail = ui.el('details','routing-estimate advanced'); detail.dataset.detailSection = 'routing-estimate';
    detail.append(ui.el('summary','',ui.t('Stima usata per la scelta')), ui.el('p','fine-print',
      `${ui.t('Costo stimato')}: ${estimate.cost.toLocaleString(ui.document.documentElement.lang,{maximumFractionDigits:6})} ${estimate.currency} · ${ui.formatNumber(estimate.inputTokens)} in / ${ui.formatNumber(estimate.outputTokens)} out · ${ui.t('Rotte confrontate')}: ${estimate.candidatesCompared}`),
      ui.el('p','fine-print',ui.t`Osservazione ${ui.dateTime(estimate.observedAt)}`));
    if (estimate.serviceMs !== undefined) detail.append(ui.el('p','fine-print',ui.t`Caricamento e generazione stimati: ${ui.value(estimate.serviceMs/1000,' s')}. Coda e strumenti esclusi.`));
    target.append(detail);
  }
  if (!historical && !deterministic && (task.status === 'queued' || taskPaused(task))) target.append(ui.button(ui.t('Cambia modello'), () => options.modelDialog(task), { className: 'text-button', disabled: !options.operator }));
  const individualControl = !historical && options.operator && ['researcher', 'coder'].includes(task.role) && run.mode === 'mission' && activeRunStatuses.has(run.status) && (taskPaused(task) || ['queued', 'running'].includes(task.status));
  if (individualControl) {
    const controls = ui.el('div', 'run-controls agent-controls');
    controls.append(ui.button(taskPaused(task) ? ui.t('Riprendi agente') : ui.t('Pausa agente'), () => options.taskAction(task, taskPaused(task) ? 'resume' : 'pause'), { className: `button small ${taskPaused(task) ? 'primary' : 'subtle'}`, icon: taskPaused(task) ? 'play' : 'pause' }), ui.button(ui.t('Istruzione'), () => options.taskSteerDialog(task), { className: 'button small subtle', icon: 'edit' }), ui.button(ui.t('Annulla'), () => options.taskAction(task, 'cancel'), { className: 'button small danger', icon: 'stop', title: ui.t('Annulla questa attività e ferma le attività dipendenti') })); target.append(controls);
  }
  const tabs = ui.el('div', 'detail-tabs');
  for (const [id, title] of [['output', ui.t('Risultato')], ['events', ui.t('Attività')], ['context', ui.t('Contesto')]] as const) {
    const button = ui.button(title, () => options.selectTab(id), { className: options.tab === id ? 'active' : '' });
    button.dataset.taskTab = id; button.setAttribute('aria-pressed', String(options.tab === id)); tabs.append(button);
  }
  target.append(tabs);
  if (options.tab === 'output') { const progress = historical ? undefined : options.progress; const content = ui.el('div', 'message-body'); content.style.paddingLeft = '0'; content.append(renderMarkdown(ui.document, task.output ?? task.error ?? progress?.text ?? (historical ? ui.t('Consultazione storica. Apri le evidenze registrate.') : ui.t('Il risultato sarà disponibile al termine dell’attività.')))); target.append(content); if (!task.output && progress?.incomplete) target.append(ui.el('p', 'fine-print', ui.t('Flusso ripreso dopo una disconnessione. Il risultato completo sarà disponibile al termine.'))); }
  else if (options.tab === 'events') {
    const events = options.events.filter(item => item.taskId === task.id && (!historical || item.id > 0 && item.id <= (options.journeyEventId ?? 0))).slice(-40);
    for (const event of events) { const row = ui.el('div', 'event-line'); row.append(ui.el('time', '', ui.time(event.createdAt)), ui.el('strong', '', event.text ?? event.type)); target.append(row); }
    if (!events.length) target.append(ui.el('p', 'fine-print', ui.t('Nessun evento ricevuto per questo agente. Il flusso conserva solo gli eventi autorizzati.')));
  } else if (task.context) target.append(options.contextElement(task.context)); else target.append(ui.el('p', 'fine-print', ui.t('Il contesto viene compilato quando l’agente parte.')));
  const evidence = options.data?.evidence.filter(item => task.evidenceIds.includes(item.id)) ?? [];
  if (task.attempts?.length) {
    const history = ui.el('details', 'advanced'); history.dataset.detailSection = 'attempts'; history.append(ui.el('summary', '', ui.t('Tentativi')));
    for (const attempt of task.attempts) {
      const row = ui.el('div', 'event-line'); row.append(ui.el('time', '', ui.dateTime(attempt.startedAt)), ui.el('strong', '', ui.t`Tentativo ${attempt.number} · ${ui.labels[attempt.status] ?? attempt.status} · ${options.route(attempt.routeId ?? attempt.requestedRouteId)?.label ?? ui.t('Modello non disponibile')}`)); history.append(row);
      if (attempt.error) history.append(ui.el('p', 'fine-print', attempt.error));
    }
    target.append(history);
  }
  if (evidence.length) { target.append(ui.el('div', 'eyebrow', ui.t('EVIDENZE'))); for (const item of evidence) target.append(ui.button(`${item.ok ? '✓' : '!'} ${item.title}`, () => options.textDialog(item.title, item.output), { className: 'text-button' })); }
  for (const details of target.querySelectorAll<HTMLDetailsElement>('details[data-detail-section]')) if (expanded.includes(details.dataset.detailSection)) details.open = true;
  if (focusTab) [...tabs.querySelectorAll<HTMLButtonElement>('[data-task-tab]')].find(button => button.dataset.taskTab === focusTab)?.focus({ preventScroll: true });
}

export function renderTaskGraph(run: Run, ui: AgentViewControls, options: GraphOptions): HTMLElement {
  const journey = options.journey === true;
  const wrapper = ui.el('div', `task-graph${journey ? ' journey-graph' : ''}`);
  const svgNode = <K extends keyof SVGElementTagNameMap>(name: K, attributes: Record<string, string | number> = {}) => {
    const node = ui.document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
    return node;
  };
  const svg = svgNode('svg', { role: 'group', 'aria-label': ui.t('Mappa delle dipendenze della squadra') });
  const markerId = `task-arrow-${journey ? 'journey' : 'team'}-${run.id.replace(/[^a-z0-9_-]/gi, '')}`;
  const defs = svgNode('defs');
  const marker = svgNode('marker', { id: markerId, viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 5, markerHeight: 5, orient: 'auto' });
  marker.append(svgNode('path', { d: 'M0 0L8 4L0 8z', fill: '#658099' }));
  defs.append(marker); svg.append(defs);
  const tasks = new Map(run.tasks.map(task => [task.id, task]));
  const depths = new Map<string, number>();
  const visiting = new Set<string>();
  const depth = (id: string): number => {
    const cached = depths.get(id);
    if (cached !== undefined) return cached;
    const task = tasks.get(id);
    if (!task || visiting.has(id)) return 0;
    visiting.add(id);
    const parents = task.dependencies.filter(parent => tasks.has(parent));
    const level = parents.length ? Math.max(...parents.map(depth)) + 1 : 0;
    visiting.delete(id); depths.set(id, level);
    return level;
  };
  const trail = new Set<string>();
  const trace = (id: string) => {
    if (trail.has(id)) return;
    const task = tasks.get(id);
    if (!task) return;
    trail.add(id); task.dependencies.forEach(trace);
  };
  if (journey && options.selectedTaskId) trace(options.selectedTaskId);
  for (const task of run.tasks) depth(task.id);
  const wide = journey && options.width >= 900;
  const width = wide ? 620 : 280;
  const nodeWidth = wide ? 154 : 84;
  const nodeHeight = wide ? 41 : 30;
  const gap = wide ? 20 : 8;
  const rowHeight = wide ? 58 : 47;
  const positions = new Map<string, { x: number; y: number }>();
  const levels = Array.from(new Set(depths.values())).sort((a, b) => a - b);
  let y = 8;
  for (const level of levels) {
    const items = run.tasks.filter(task => depths.get(task.id) === level);
    for (const [index, item] of items.entries()) {
      const row = Math.floor(index / 3);
      const rowCount = Math.min(3, items.length - row * 3);
      const x = (width - rowCount * nodeWidth - (rowCount - 1) * gap) / 2 + (index % 3) * (nodeWidth + gap);
      positions.set(item.id, { x, y: y + row * rowHeight });
    }
    y += Math.ceil(items.length / 3) * rowHeight + 9;
  }
  svg.setAttribute('viewBox', `0 0 ${width} ${y}`);
  const midpoint = nodeWidth / 2;
  for (const task of run.tasks) for (const dependency of task.dependencies) {
    const from = positions.get(dependency), to = positions.get(task.id);
    if (!from || !to) continue;
    const follows = trail.has(task.id) && trail.has(dependency);
    const working = task.status === 'running' && !taskPaused(task) && tasks.get(dependency)?.status === 'succeeded';
    const start = from.x + midpoint, end = to.x + midpoint;
    const y1 = from.y + nodeHeight, y2 = to.y;
    svg.append(svgNode('path', {
      d: `M${start},${y1} C${start},${y1 + 14} ${end},${y2 - 14} ${end},${y2}`,
      class: `graph-edge${follows ? ' traced' : trail.size ? ' quiet' : ''}${working ? ' working' : ''}`,
      'marker-end': `url(#${markerId})`,
    }));
  }
  for (const [index, task] of run.tasks.entries()) {
    const status = taskPaused(task) ? 'paused' : task.status;
    const role = ui.roleLabels[task.role] ?? task.role;
    const state = ui.labels[status] ?? status;
    const position = positions.get(task.id)!;
    const group = svgNode('g', {
      class: `graph-task ${statusTone(status)}${task.id === options.selectedTaskId ? ' selected' : ''}${trail.size && !trail.has(task.id) ? ' quiet' : ''}`,
      transform: `translate(${position.x},${position.y})`, role: 'button', tabindex: 0,
      'aria-label': `${role}. ${task.label}. ${state}`, 'aria-pressed': String(task.id === options.selectedTaskId),
      'data-graph-task': task.id,
    });
    if (journey) group.id = `journey-graph-${task.id}`;
    const title = svgNode('title'); title.textContent = `${task.label} · ${state}`;
    const rect = svgNode('rect', { width: nodeWidth, height: nodeHeight, rx: 2 });
    const heading = svgNode('text', { x: midpoint, y: wide ? 16 : 13 });
    heading.textContent = wide ? task.label.length > 23 ? `${task.label.slice(0, 22)}…` : task.label : `${index + 1} ${role}`;
    const detail = svgNode('text', { x: midpoint, y: wide ? 30 : 24, class: 'graph-status' });
    detail.textContent = state;
    group.append(title, rect, heading, detail);
    const select = () => options.selectTask(task.id);
    group.addEventListener('click', select);
    group.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(); } });
    svg.append(group);
  }
  wrapper.append(svg); return wrapper;
}
