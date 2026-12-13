import { createIcon, type IconName } from './ui/icons.ts';
import { translator } from './language.ts';
import type { Bootstrap, Project, Run } from '../src/contracts.ts';

export type ActivityDestination = 'knowledge' | 'orchestrator' | 'models' | 'team' | 'evidence';
export interface ActivityOptions {
  project?: Project;
  run?: Run;
  routeLabel?: string;
  serviceReply?: boolean;
  expanded?: boolean;
  detailsOpen?: boolean;
  onDetailsToggle?(open: boolean): void;
  onSelect(destination: ActivityDestination): void;
}

const working = new Set(['planning', 'executing', 'reviewing', 'verifying', 'deploying']);
const phases: Record<string, string> = {
  queued: 'In attesa di risorse', planning: 'Organizza il lavoro', executing: 'Attività in esecuzione',
  reviewing: 'Revisione del risultato', verifying: 'Verifiche in corso', deploying: 'Rilascio in corso',
  awaiting_release: 'Consegna pronta', succeeded: 'Attività completata', failed: 'Serve un intervento',
  paused: 'Attività in pausa', interrupted: 'Attività interrotta', cancelled: 'Attività annullata',
};

/** A view of observed state, never a simulated progress indicator. */
export function activityView(document: Document, data: Bootstrap, options: ActivityOptions): HTMLElement {
  const t = translator(document);
  const create = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] => {
    const element = document.createElement(tag); element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const run = options.run;
  const waiting = !!run && (run.status === 'queued' || working.has(run.status)) && run.phase.startsWith('Attesa modello') && !run.tasks.some(task => task.status === 'running');
  const active = !!run && working.has(run.status) && !waiting;
  const sources = new Set(run?.tasks.flatMap(task => task.context?.sources.filter(source => source.included).map(source => source.id) ?? []) ?? []);
  const memories = data.memories.filter(memory => memory.projectId === options.project?.id && memory.status === 'approved').length;
  const files = data.artifacts.filter(artifact => artifact.projectId === options.project?.id &&
    artifact.kind === 'attachment' && artifact.attachmentScope === 'project').length;
  const running = run?.tasks.filter(task => task.status === 'running').length ?? 0;
  const done = run?.tasks.filter(task => task.status === 'succeeded').length ?? 0;
  const evidence = data.evidence.filter(item => item.runId === run?.id);
  const runningTasks = run?.tasks.filter(task => task.status === 'running') ?? [];
  const usedRoutes = [...new Set(runningTasks.filter(task => task.routeId !== 'service' && !['tester', 'release'].includes(task.role)).map(task => task.routeId))];
  const serviceWork = options.serviceReply || (runningTasks.length > 0 && usedRoutes.length === 0);
  const modelLabels = usedRoutes.map(id => data.models.find(model => model.id === id)?.label ?? t('Modello precedente'));
  const title = run?.mode === 'chat' && run.status === 'succeeded' ? t('Risposta ricevuta') : waiting ? run!.phase : run ? phases[run.status] ? t(phases[run.status]!) : run.phase : t('Il tuo sistema, pronto a lavorare');
  const section = create('section', `hud-activity ${options.expanded ? 'expanded' : ''}${!options.expanded && run?.mode === 'chat' ? ' direct' : ''}`);
  section.dataset.activityKey = run?.id ?? 'idle:' + (options.project?.id ?? '');
  section.dataset.phase = waiting ? 'queued' : run?.status ?? 'idle';
  section.setAttribute('aria-label', t('Flusso osservato di contesto, orchestratore, modelli, agenti ed evidenze'));
  const head = create('header', 'hud-section-head');
  const caption = create('span', 'hud-section-label', document.documentElement.lang === 'en' ? 'ACTIVITY' : 'ATTIVITÀ');
  const state = create('span', 'hud-phase', title); state.prepend(create('i', `status-dot ${active ? 'active' : run?.status === 'failed' ? 'error' : ''}`));
  head.append(caption, state);
  if (!options.expanded && run?.mode === 'chat') {
    const compact = create('div','activity-compact');
    compact.append(state);
    const model = create('button','activity-compact-model', serviceWork ? t('Nessuna inferenza') : modelLabels[0] ?? options.routeLabel ?? t('Scegli un modello'));
    model.type = 'button'; model.dataset.activityNode = 'models'; model.addEventListener('click', () => options.onSelect('models'));
    compact.append(model); section.append(compact); return section;
  }
  const flow = create('div', 'activity-flow');
  const resources = memories + files;
  const knowledgeSummary = sources.size
    ? sources.size === 1 ? t('1 fonte inclusa') : t`${sources.size} fonti incluse`
    : resources === 1 ? t('1 risorsa') : t`${resources} risorse`;
  const knowledgeDetail = [memories === 1 ? t('1 metodo') : t`${memories} metodi`, files === 1 ? t('1 documento') : t`${files} documenti`].join(' · ');
  const nodes: Array<{ id: ActivityDestination; index: string; label: string; value: string; detail: string; state: string; glyph: IconName }> = [
    { id: 'knowledge', index: '01', label: t('Conoscenza').toLocaleUpperCase(document.documentElement.lang || 'it'), value: knowledgeSummary, detail: knowledgeDetail, state: sources.size ? 'linked' : '', glyph: 'book' },
    { id: 'orchestrator', index: '02', label: t('ORCHESTRATORE'), value: options.serviceReply ? t('Risposta del servizio') : waiting ? t('Attende una risorsa') : run ? run.mode === 'chat' ? t('Risposta diretta') : t('Coordina la squadra') : t('In ascolto'), detail: title, state: active ? 'live' : waiting || run?.status === 'queued' ? 'waiting' : '', glyph: 'layers' },
    { id: 'models', index: '03', label: t('INFERENZA'), value: serviceWork ? t('Nessuna inferenza') : modelLabels[0] ?? options.routeLabel ?? t('Scegli un modello'), detail: serviceWork ? 'Coordinator' : modelLabels.length > 1 ? t`${modelLabels.length} modelli coinvolti` : t('Modello e account selezionati'), state: '', glyph: 'chip' },
    { id: 'team', index: '04', label: t('AGENTI'), value: running ? t`${running} al lavoro` : run?.tasks.length ? t`${done}/${run.tasks.length} completati` : t('Su richiesta'), detail: run?.mode === 'chat' ? t('Chat diretta, senza pianificazione') : t('Dipendenze e controllo dei task'), state: active && running ? 'live' : '', glyph: 'people' },
    { id: 'evidence', index: '05', label: t('EVIDENZE'), value: evidence.length ? t`${evidence.filter(item => item.ok).length}/${evidence.length} positive` : t('Nessuna verifica'), detail: run?.releasedAt ? t('Rilascio registrato') : t('Test, review e risultati reali'), state: run?.status === 'verifying' || run?.status === 'deploying' ? 'live' : '', glyph: 'checkSquare' },
  ];
  for (const node of nodes) {
    const button = create('button', `activity-node ${node.state}`);
    button.type = 'button'; button.dataset.activityNode = node.id;
    const label = create('span', 'activity-node-label', node.label); label.prepend(create('span', 'activity-index', node.index));
    const symbol = create('span', 'activity-glyph'); symbol.append(createIcon(document, node.glyph));
    const copy = create('span', 'activity-copy'); copy.append(create('strong', '', node.value), create('small', '', node.detail));
    button.append(label, symbol, copy);
    button.addEventListener('click', () => options.onSelect(node.id));
    flow.append(button);
  }
  const footer = create('footer', 'activity-caption');
  footer.append(create('span', '', data.demo ? t('DATI DI ESEMPIO') : t('STATO OSSERVATO DAL COORDINATOR')), create('span', '', run ? `RUN ${run.id.slice(-8).toUpperCase()}` : t('L’attività compare quando avvii una richiesta')));
  if (options.expanded) section.append(head, flow, footer);
  else {
    const details = create('details','activity-disclosure'); details.open = options.detailsOpen === true;
    const summary = create('summary','activity-compact'); summary.dataset.activityToggle = 'true';
    summary.append(state);
    if (running) summary.append(create('span','',document.documentElement.lang === 'en' ? `${running} active agents` : `${running} agenti al lavoro`));
    summary.append(create('span','activity-compact-model',serviceWork ? t('Nessuna inferenza') : modelLabels[0] ?? options.routeLabel ?? t('Scegli un modello')));
    details.append(summary,flow,footer);
    details.addEventListener('toggle',()=>{if(details.isConnected)options.onDetailsToggle?.(details.open);});
    section.append(details);
  }
  return section;
}
