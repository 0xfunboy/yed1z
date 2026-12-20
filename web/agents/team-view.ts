import { restoreReasoning } from '../chat/reasoning.ts';
import { executionDetails, modelActivity, type TraceAccess } from '../chat/turn-activity.ts';
import { preserveStepOutputs } from '../chat/action-preview.ts';
import type { Account, AgentTask, Bootstrap, ContextReport, ModelRoute, Project, Run, RunEvent } from '../../src/contracts.ts';
import type { ViewControls } from '../ui/controls.ts';
import { renderMarkdown } from '../markdown.ts';
import { activeRunStatuses, closedRunStatuses, statusTone, taskPaused } from './status.ts';
import { taskBrowser, taskRoleLabel, taskState } from './task-browser.ts';
import { serverNames } from '../../src/shared/server-groups.ts';
import { inferenceNodeIds } from '../../src/model-identity.ts';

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
  accessDialog?(run: Run): void;
  openReleases(): void;
  renderRunOperations(parent: HTMLElement, run: Run, uncertainOnly: boolean): void;
}
export type TaskDetailTab = 'output' | 'events' | 'context' | 'changes' | 'evidence' | 'routing' | 'discussion';
interface DetailOptions {
  selectedTaskId: string;
  tab: TaskDetailTab;
  drawer?: boolean;
  historical: boolean;
  run?: Run;
  project?: Project;
  data?: Pick<Bootstrap, 'targets' | 'nodes' | 'evidence' | 'registeredServers' | 'providers' | 'resourceGroups'>
    & Partial<Pick<Bootstrap, 'projects' | 'editorArchiveDevices'>>;
  operator: boolean;
  route(id?: string): ModelRoute | undefined;
  account(id?: string): Account | undefined;
  progress?: { text: string; incomplete: boolean };
  events: RunEvent[];
  journeyEventId?: number;
  close(): void;
  selectTab(tab: TaskDetailTab): void;
  contextElement(report: ContextReport): HTMLElement;
  modelDialog(task: AgentTask): void;
  taskAction(task: AgentTask, action: 'pause' | 'resume' | 'cancel'): Promise<void>;
  taskSteerDialog(task: AgentTask): void;
  textDialog(title: string, text: string): void;
  openArtifact?(id: string, diff: boolean): Promise<void>;
  readEvidence?: TraceAccess['readEvidence'];
  copyText?(text: string): Promise<void>;
  discussion?(parent: HTMLElement, run: Run, task: AgentTask): void;
}

/** A presentation boundary: snapshots and callbacks in, rendered agent state out.
 * Execution permissions remain enforced by the coordinator. */
export function renderTeamPanel(body: HTMLElement, ui: AgentViewControls, options: PanelOptions): void {
  const scrollTop = body.scrollTop;
  const focusedControl = body.contains(ui.document.activeElement) ? ui.document.activeElement as HTMLElement : undefined;
  const focusedTask = body.contains(ui.document.activeElement) ? ui.document.activeElement?.closest('[data-graph-task], [data-task-id]') : undefined;
  const focusKey = focusedTask?.getAttribute('data-graph-task') ?? focusedTask?.getAttribute('data-task-id');
  const run = options.run; body.replaceChildren(...options.approvals);
  if (!run) return;
  const card = ui.el('div', 'run-card'); const header = ui.el('div', 'row spread');
  header.append(ui.el('h3', '', ui.t('Avanzamento')), ui.pill(run.status)); card.append(header);
  if (run.spec?.releaseProfile?.label) card.append(ui.el('p', 'fine-print', run.spec.releaseProfile.label));
  const complete = run.tasks.filter(item => item.status === 'succeeded').length;
  if (run.tasks.length) {
    const meter = ui.progress(complete / run.tasks.length * 100); meter.classList.add('progress-line');
    card.append(meter, ui.el('div', 'progress-copy', ui.t`${complete}/${run.tasks.length} attività`));
  }
  const controls = ui.el('div', 'run-controls');
  if (activeRunStatuses.has(run.status)) controls.append(ui.button(ui.t('Pausa'), () => options.runAction(run, 'pause'), { className: 'button small subtle', icon: 'pause', disabled: !options.canWrite }), ui.button(ui.t('Guida'), () => options.steerDialog(run), { className: 'button small subtle', icon: 'edit', disabled: !options.canWrite }), ui.button('Stop', () => options.runAction(run, 'cancel'), { className: 'button small danger', icon: 'stop', disabled: !options.canWrite }));
  else if (['paused', 'interrupted'].includes(run.status)) controls.append(ui.button(ui.t('Riprendi'), () => options.runAction(run, 'resume'), { className: 'button small primary', icon: 'play', disabled: !options.canWrite || !!run.operations?.some(operation => operation.state === 'uncertain') }), ui.button(ui.t('Annulla'), () => options.runAction(run, 'cancel'), { className: 'button small danger', disabled: !options.canWrite }));
  else if (run.status === 'awaiting_release') controls.append(ui.button(ui.t('Esamina la consegna'), options.openReleases, { className: 'button small primary', icon: 'rocket' }), ui.button(ui.t('Annulla'), () => options.runAction(run, 'cancel'), { className: 'button small subtle', disabled: !options.canWrite }));
  else if (!closedRunStatuses.has(run.status)) controls.append(ui.button(ui.t('Metti in pausa'), () => options.runAction(run, 'pause'), { className: 'button small', icon: 'pause', disabled: !options.canWrite }), ui.button(ui.t('Annulla'), () => options.runAction(run, 'cancel'), { className: 'button small danger', disabled: !options.canWrite }));
  if (options.accessDialog) {
    controls.append(ui.button(ui.t('Accesso alla missione'), () => options.accessDialog!(run), { className: 'button small subtle', icon: 'people' }));
  }
  if (run.phase && run.phase !== run.status && !closedRunStatuses.has(run.status)) card.append(ui.el('p', 'run-phase', run.phase));
  if (run.background && run.spec?.acceptanceCriteria) {
    const english=ui.document.documentElement.lang==='en';
    const checkpoint=ui.el('details','mission-checkpoint');
    checkpoint.append(ui.el('summary','',english?'Objective and checkpoint':'Obiettivo e checkpoint'),ui.el('p','',run.spec.acceptanceCriteria));
    const completed=run.tasks.filter(task=>task.status==='succeeded' && task.endedAt).sort((a,b)=>b.endedAt!.localeCompare(a.endedAt!))[0];
    const next=run.tasks.find(task=>task.status==='running') ?? run.tasks.find(task=>task.status==='queued' || task.status==='blocked');
    if (completed) checkpoint.append(ui.el('p','fine-print',(english?'Last completed step · ':'Ultima tappa completata · ')+completed.label));
    if (next) checkpoint.append(ui.el('p','fine-print',(english?'Next step · ':'Prossima tappa · ')+next.label));
    if (run.verification?.verifiedAt) checkpoint.append(ui.el('p','fine-print',(english?'Verified · ':'Verificato · ')+(run.verification.gitCommit?.slice(0,12) ?? new Date(run.verification.verifiedAt).toLocaleString())));
    checkpoint.append(ui.el('p','fine-print',(english?'Deadline · ':'Scadenza · ')+new Date(run.background.deadlineAt).toLocaleString()));
    card.append(checkpoint);
  }
  if (run.error) card.append(ui.el('p', 'fine-print', run.error)); if (controls.childElementCount) card.append(controls); body.append(card);
  options.renderRunOperations(body, run, true);
  if (run.tasks.length) {
    body.append(ui.el('h3', 'eyebrow drawer-task-heading', ui.t('AGENTI E DIPENDENZE')));
    if (run.tasks.length > 1) body.append(renderTaskGraph(run, ui, { selectedTaskId: options.selectedTaskId, width: options.width, selectTask: options.selectTask }));
    body.append(taskBrowser(body, run, options.selectedTaskId, ui, options.selectTask, options.routeLabel));
  } else if (activeRunStatuses.has(run.status)) body.append(ui.el('p', 'drawer-empty', ui.t('L’orchestratore sta preparando il piano di lavoro.')));
  body.scrollTop = scrollTop;
  if (focusedControl?.isConnected && body.contains(focusedControl)) focusedControl.focus({ preventScroll: true });
  if (focusKey) Array.from(body.querySelectorAll<HTMLElement>('[data-graph-task], [data-task-id]')).find(element => (focusedTask?.hasAttribute('data-graph-task') ? element.getAttribute('data-graph-task') : element.getAttribute('data-task-id')) === focusKey)?.focus({ preventScroll: true });
}

export function renderAgentDetail(target: HTMLElement, ui: AgentViewControls, options: DetailOptions): void {
  const { run, historical } = options;
  const sameTask = target.dataset.detailTask === options.selectedTaskId;
  const previous = sameTask && target.querySelector<HTMLDetailsElement>('details.model-progress');
  const scrollTop = sameTask && target.dataset.detailTab === options.tab ? target.scrollTop : 0;
  const routingOpened = !options.drawer && options.tab === 'routing' && (!sameTask || target.dataset.detailTab !== options.tab);
  const active = sameTask && target.contains(ui.document.activeElement) ? ui.document.activeElement as HTMLElement : undefined;
  const focusTab = active?.dataset.taskTab;
  const focusBack = active?.classList.contains('task-detail-back');
  const focusSection = active?.matches('summary') ? active.parentElement?.dataset.detailSection : undefined;
  const expanded = sameTask ? [...target.querySelectorAll<HTMLDetailsElement>('details[data-detail-section][open]')].map(item => item.dataset.detailSection) : [];
  target.dataset.detailTask = options.selectedTaskId;
  target.dataset.detailTab = options.tab;
  const task = run?.tasks.find(item => item.id === options.selectedTaskId); target.replaceChildren(); target.hidden = !task; if (!task || !run) return;
  const heading = ui.el('div', 'row task-detail-heading');
  const back = ui.button('', options.close, options.drawer
    ? { className: 'icon-button task-detail-back', icon: 'back', title: ui.t('Torna alle attività') }
    : { className: 'icon-button', icon: 'close', title: ui.t('Chiudi dettaglio agente') });
  if (options.drawer) heading.append(back, ui.el('h3', '', task.label));
  else heading.append(ui.el('h3', '', task.label), back);
  target.append(heading, ui.pill(taskState(task)));
  const route = options.route(task.routeId); const account = options.account(route?.accountId); const meta = ui.el('dl', 'detail-meta');
  const coordinatorPlan = task.routeId === 'service';
  const deterministic = coordinatorPlan || ['tester', 'release'].includes(task.role); const targetConfig = options.data?.targets.find(item => item.id === (run.spec?.targetId ?? options.project?.targetId));
  const names = serverNames(options.data ?? {}, ui.document.documentElement.lang);
  const provider = options.data?.providers.find(item => item.id === route?.providerId);
  const nodes = route && (provider ? inferenceNodeIds(route,provider,options.data?.resourceGroups ?? []) : route.nodeIds);
  const nodeNames = nodes?.map(id => names.node(id) ?? id).join(', ');
  const serverId = run.spec?.serverScope?.serverId ?? run.spec?.serverId ?? (run.spec?.editorWorkspace?.windowRoot ? undefined : options.project?.serverId);
  const serverLabel = (serverId && names.registration(serverId)) || names.runTarget(run) || (targetConfig && (names.target(targetConfig.id) ?? targetConfig.label));
  const workspace = task.worktree?.workspace ?? run.worktree?.workspace ??
    (run.spec?.editorWorkspace?.windowRoot ? run.spec.editorWorkspace.path : run.spec?.workspace ?? options.project?.workspace ?? '.');
  for (const [label, text] of [[ui.t('Agente'), taskRoleLabel(task, ui.roleLabels)], [deterministic ? ui.t('Motore') : ui.t('Modello'), coordinatorPlan ? 'Coordinator' : deterministic ? task.role === 'tester' ? ui.t('Verifica eseguibile') : ui.t('Controller di rilascio') : route?.label ?? (task.routeId || '—')], ['Account', deterministic ? '—' : account?.label ?? '—'], [ui.t('Inferenza'), nodeNames || (route && !deterministic ? ui.t('Provider remoto') : '—')], ['Workspace', !coordinatorPlan && serverLabel && run.mode === 'mission' ? `${serverLabel} · ${workspace}` : '—'], [ui.t('Stato'), taskPaused(task) ? ui.t('In pausa') : ui.labels[task.status] ?? task.status]]) meta.append(ui.el('dt', '', label), ui.el('dd', '', text));
  if (run.mode === 'mission') meta.append(ui.el('dt','',ui.t('Missione')),ui.el('dd','',run.id));
  const taskWorktree = task.worktree ?? run.worktree;
  if (taskWorktree) {
    meta.append(ui.el('dt','','Base Git'),ui.el('dd','',taskWorktree.baseCommit.slice(0,12)));
    if (taskWorktree.candidateCommit) meta.append(ui.el('dt','',ui.t('Candidato Git')),ui.el('dd','',taskWorktree.candidateCommit.slice(0,12)));
  }
  if (task.plannerModel) meta.append(ui.el('dt','',ui.t('Assegnato dal planner')),ui.el('dd','',task.plannerModel.label));
  const routePanel = ui.el('div', 'inspector-routing'); routePanel.append(meta);
  if (task.routing) {
    const decision = task.routing;
    const selection = decision.accountDecision ? ui.t`Modello selezionato · Account ${options.account(decision.accountDecision.accountId)?.label ?? decision.accountDecision.accountId}` : decision.switched ? ui.t('Alternativa selezionata') : ui.t('Modello selezionato');
    routePanel.append(ui.el('p','routing-decision',ui.t`${selection} · ${decision.reason} · attesa osservata ${ui.value(decision.waitMs / 1000, ' s')}`));
  }
  if (task.routing?.estimate) {
    const estimate = task.routing.estimate;
    const detail = ui.el('details','routing-estimate advanced'); detail.dataset.detailSection = 'routing-estimate';
    detail.append(ui.el('summary','',ui.t('Stima usata per la scelta')), ui.el('p','fine-print',
      `${ui.t('Costo stimato')}: ${estimate.cost.toLocaleString(ui.document.documentElement.lang,{maximumFractionDigits:6})} ${estimate.currency} · ${ui.formatNumber(estimate.inputTokens)} in / ${ui.formatNumber(estimate.outputTokens)} out · ${ui.t('Rotte confrontate')}: ${estimate.candidatesCompared}`),
      ui.el('p','fine-print',ui.t`Osservazione ${ui.dateTime(estimate.observedAt)}`));
    if (estimate.serviceMs !== undefined) detail.append(ui.el('p','fine-print',ui.t`Caricamento e generazione stimati: ${ui.value(estimate.serviceMs/1000,' s')}. Coda e strumenti esclusi.`));
    routePanel.append(detail);
  }
  const provenance = ui.el('details', 'task-provenance'); provenance.dataset.detailSection = 'provenance';
  provenance.open = routingOpened;
  provenance.append(ui.el('summary', '', (ui.document.documentElement.lang === 'en' ? 'Execution · ' : 'Esecuzione · ') + (coordinatorPlan ? 'Coordinator' : route?.label ?? task.routeId)), routePanel);
  target.append(provenance);
  const waitingForModel=run.background && run.status==='paused' && run.errorCode==='MISSION_MODEL_WAIT' && task.status==='blocked';
  if (!historical && !deterministic && (task.status === 'queued' || taskPaused(task) || waitingForModel)) target.append(ui.button(ui.t('Cambia modello'), () => options.modelDialog(task), { className: 'text-button', disabled: !options.operator }));
  const individualControl = !historical && options.operator && (!!task.roleId || ['researcher', 'coder'].includes(task.role)) && run.mode === 'mission' && activeRunStatuses.has(run.status) && (taskPaused(task) || ['queued', 'running'].includes(task.status));
  if (individualControl) {
    const controls = ui.el('div', 'run-controls agent-controls');
    controls.append(ui.button(taskPaused(task) ? ui.t('Riprendi agente') : ui.t('Pausa agente'), () => options.taskAction(task, taskPaused(task) ? 'resume' : 'pause'), { className: `button small ${taskPaused(task) ? 'primary' : 'subtle'}`, icon: taskPaused(task) ? 'play' : 'pause' }), ui.button(ui.t('Istruzione'), () => options.taskSteerDialog(task), { className: 'button small subtle', icon: 'edit' }), ui.button(ui.t('Annulla'), () => options.taskAction(task, 'cancel'), { className: 'button small danger', icon: 'stop', title: ui.t('Annulla questa attività e ferma le attività dipendenti') })); target.append(controls);
  }
  const en = ui.document.documentElement.lang === 'en';
  const instruction = ui.el('details', 'task-instruction'); instruction.dataset.detailSection = 'instruction';
  instruction.append(ui.el('summary', '', en ? 'Assignment and scope' : 'Incarico e ambito'), ui.el('p', '', task.instruction));
  if (task.roleDefinition) instruction.append(ui.el('p', 'fine-print', `${task.roleDefinition.name} · ${task.roleDefinition.authority} · ${en ? 'profile version' : 'profilo versione'} ${task.roleVersion ?? '—'}`));
  if (task.parentTaskId) instruction.append(ui.el('p', 'fine-print', (en ? 'Delegated by: ' : 'Delegato da: ') + (run.tasks.find(item => item.id === task.parentTaskId)?.label ?? task.parentTaskId)));
  target.append(instruction);
  const evidence = options.data?.evidence.filter(item => task.evidenceIds.includes(item.id)) ?? [];
  const available: Record<TaskDetailTab, boolean> = {
    output: true, events: !closedRunStatuses.has(run.status) || options.events.some(item => item.taskId === task.id) ||
      !!run.operations?.some(item => item.taskId === task.id), discussion: !!options.discussion, context: !!task.context,
    changes: !!(taskWorktree?.reviewArtifactId || run.worktree?.reviewArtifactId || taskWorktree?.changedFiles?.length ||
      run.integration?.some(item => item.taskId === task.id)),
    evidence: evidence.length > 0, routing: false,
  };
  const tab = options.drawer && !available[options.tab] ? 'output' : options.tab;
  const tabs = ui.el('div', 'detail-tabs');
  tabs.setAttribute('role', 'group'); tabs.setAttribute('aria-label', en ? 'Task details' : 'Dettagli attività');
  for (const [id, title] of [['output', ui.t('Risultato')], ['events', ui.t('Attività')], ['discussion', en ? 'Discussion' : 'Discussione'], ['context', ui.t('Contesto')], ['changes', 'Diff'], ['evidence', en ? 'Evidence' : 'Prove'], ['routing', 'Routing']] as const) {
    if (options.drawer && !available[id]) continue;
    const button = ui.button(title, () => options.selectTab(id), { className: tab === id ? 'active' : '' });
    button.dataset.taskTab = id; button.setAttribute('aria-pressed', String(tab === id)); tabs.append(button);
  }
  target.append(tabs);
  if (!historical && tab === 'output' && run.errorCode !== 'WORKSPACE_READ_REVOKED') {
    const live = activeRunStatuses.has(run.status) && task.status === 'running' && task.control !== 'paused';
    const steps = modelActivity({...ui, readEvidence:options.readEvidence,copyText:options.copyText,
      targetName:id => names.runTarget(run,id)}, {
      runId:run.id,taskId:task.id,actions:task.actions,summary:task.reasoningSummary,
      reasoningStartedAt:task.reasoningStartedAt,thinkingMs:task.thinkingMs ?? task.metrics?.thinkingMs,
      timeline:task.timeline,finished:closedRunStatuses.has(run.status),
      liveStatus:live ? (en ? 'In progress' : 'In corso') : undefined,
    });
    if (steps) {
      steps.dataset.detailSection = 'progress';
      if (previous && steps.tagName === 'DETAILS' && previous.hasAttribute('data-live-progress') === live) {
        (steps as HTMLDetailsElement).open = previous.open;
        preserveStepOutputs(previous,steps);
        const open = new Map([...previous.querySelectorAll<HTMLDetailsElement>('.trace-event[open],.trace-reasoning[open]')].map(item=>[item.dataset.traceKey,item]));
        for (const event of steps.querySelectorAll<HTMLDetailsElement>('.trace-event,.trace-reasoning')) {
          const prior = open.get(event.dataset.traceKey);
          event.open = !!prior;
          if (prior) restoreReasoning(prior,event);
        }
      }
      target.append(steps);
    }
  }
  if (tab === 'output') { const progress = historical ? undefined : options.progress; const content = ui.el('div', 'message-body'); content.style.paddingLeft = '0'; content.append(renderMarkdown(ui.document, task.output ?? task.error ?? progress?.text ?? (historical ? ui.t('Consultazione storica. Apri le evidenze registrate.') : ui.t('Il risultato sarà disponibile al termine dell’attività.')))); target.append(content); if (!task.output && progress?.incomplete) target.append(ui.el('p', 'fine-print', ui.t('Flusso ripreso dopo una disconnessione. Il risultato completo sarà disponibile al termine.'))); }
  else if (tab === 'events') {
    const events = options.events.filter(item => item.taskId === task.id && (!historical || item.id > 0 && item.id <= (options.journeyEventId ?? 0))).slice(-40);
    for (const event of events) { const row = ui.el('div', 'event-line'); row.append(ui.el('time', '', ui.time(event.createdAt)), ui.el('strong', '', event.text ?? event.type)); target.append(row); }
    if (!events.length) target.append(ui.el('p', 'fine-print', ui.t('Nessun evento ricevuto per questo agente. Il flusso conserva solo gli eventi autorizzati.')));
  } else if (tab === 'context') {
    if (task.context) target.append(options.contextElement(task.context)); else target.append(ui.el('p', 'fine-print', ui.t('Il contesto viene compilato quando l’agente parte.')));
  } else if (tab === 'routing') {
    if (!task.routing) target.append(ui.el('p', 'fine-print', en ? 'The coordinator records the effective route when dispatching this task.' : 'Il coordinator registra la rotta effettiva quando invia questa attività.'));
  } else if (tab === 'discussion') {
    if (!historical && options.discussion) options.discussion(target, run, task);
    else target.append(ui.el('p', 'fine-print', en ? 'Messages are available in the current mission. This is a historical snapshot.' : 'I messaggi sono consultabili nella missione corrente. Questa è una vista storica.'));
  } else if (tab === 'changes') {
    const worktree = task.worktree ?? run.worktree;
    if (worktree) target.append(ui.el('p', 'fine-print', task.worktree ? (en ? 'Changes in this task’s isolated checkout.' : 'Modifiche nel checkout isolato di questa attività.') : (en ? 'Changes in the mission candidate; they are not attributed to this task alone.' : 'Modifiche del candidato della missione, non attribuite soltanto a questa attività.')));
    if (worktree?.changedFiles?.length) {
      const files = ui.el('ul', 'inspector-file-list'); for (const file of worktree.changedFiles) files.append(ui.el('li', '', file)); target.append(files);
    }
    if (worktree?.reviewArtifactId && options.openArtifact) target.append(ui.button(en ? 'Open recorded diff' : 'Apri diff registrato', () => options.openArtifact!(worktree.reviewArtifactId!, true), { className: 'button small subtle', icon: 'code' }));
    else if (!options.drawer) target.append(ui.el('p', 'fine-print', en ? 'No recorded diff is available yet.' : 'Non è ancora disponibile un diff registrato.'));
    for (const receipt of run.integration?.filter(item => item.taskId === task.id) ?? []) target.append(ui.el('p', 'fine-print', `${receipt.state} · ${receipt.detail}`));
  }

  if (!historical && ['events','changes'].includes(tab) && options.openArtifact && options.readEvidence) {
    const panel = executionDetails(run, {openArtifact:options.openArtifact,readEvidence:options.readEvidence,targetName:id => names.runTarget(run,id)}, ui, task);
    if (panel) target.append(panel);
  }
  if (task.attempts?.length) {
    const history = ui.el('details', 'advanced'); history.dataset.detailSection = 'attempts'; history.append(ui.el('summary', '', ui.t('Tentativi')));
    for (const attempt of task.attempts) {
      const row = ui.el('div', 'event-line'); row.append(ui.el('time', '', ui.dateTime(attempt.startedAt)), ui.el('strong', '', ui.t`Tentativo ${attempt.number} · ${ui.labels[attempt.status] ?? attempt.status} · ${options.route(attempt.routeId ?? attempt.requestedRouteId)?.label ?? ui.t('Modello non disponibile')}`)); history.append(row);
      if (attempt.error) history.append(ui.el('p', 'fine-print', attempt.error));
    }
    target.append(history);
  }
  if (tab === 'evidence' && !evidence.length) target.append(ui.el('p', 'fine-print', en ? 'No evidence recorded for this task yet. A model response is not an executable check.' : 'Nessuna prova registrata per questa attività. La risposta del modello non è una verifica eseguibile.'));
  if (tab === 'evidence' && evidence.length) { target.append(ui.el('div', 'eyebrow', ui.t('EVIDENZE'))); for (const item of evidence) target.append(ui.button(`${item.ok ? '✓' : '!'} ${item.title}`, () => options.textDialog(item.title, item.output), { className: 'text-button' })); }
  for (const details of target.querySelectorAll<HTMLDetailsElement>('details[data-detail-section]')) {
    if (details.dataset.detailSection !== 'progress' && expanded.includes(details.dataset.detailSection)) details.open = true;
    if (focusSection && details.dataset.detailSection === focusSection) details.querySelector('summary')?.focus({ preventScroll: true });
  }
  if (focusTab) [...tabs.querySelectorAll<HTMLButtonElement>('[data-task-tab]')].find(button => button.dataset.taskTab === focusTab)?.focus({ preventScroll: true });
  if (focusBack) back.focus({ preventScroll: true });
  target.scrollTop = scrollTop;
}

export function renderTaskGraph(run: Run, ui: AgentViewControls, options: GraphOptions): HTMLElement {
  const journey = options.journey === true;
  if (run.tasks.length > 24) {
    const overview = ui.el('div', 'task-role-overview');
    overview.setAttribute('aria-label', ui.document.documentElement.lang === 'en' ? 'Tasks grouped by role' : 'Attività raggruppate per ruolo');
    const groups = new Map<string, AgentTask[]>();
    for (const task of run.tasks) { const key = task.roleId ?? task.role; groups.set(key, [...(groups.get(key) ?? []), task]); }
    for (const tasks of groups.values()) {
      const active = tasks.filter(task => taskState(task) === 'running').length;
      const done = tasks.filter(task => task.status === 'succeeded').length;
      const destination = tasks.find(task => taskState(task) === 'running') ?? tasks.find(task => ['failed','paused','blocked'].includes(taskState(task))) ?? tasks[0]!;
      const button = ui.button('', () => options.selectTask(destination.id), { className: 'task-role-summary' });
      button.append(ui.el('strong', '', taskRoleLabel(tasks[0]!, ui.roleLabels)), ui.el('small', '', ui.document.documentElement.lang === 'en' ? `${tasks.length} tasks · ${active} active · ${done} done` : `${tasks.length} attività · ${active} attive · ${done} concluse`));
      overview.append(button);
    }
    return overview;
  }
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
