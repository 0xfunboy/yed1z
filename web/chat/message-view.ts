import { summaryDetails, executionDetails, type TraceAccess } from './turn-activity.ts';
import type { Artifact, ChatMessage, Run } from '../../src/contracts.ts';
import type { ViewControls } from '../ui/controls.ts';
import { renderMarkdown } from '../markdown.ts';

export interface MessageViewContext extends Pick<ViewControls, 'document' | 't' | 'el' | 'button' | 'icon' | 'pill' | 'time' | 'value' | 'formatNumber'> {
  productName: string;
  modelLabel?: string;
  accountLabel?: string;
  inferenceBadge?: HTMLElement;
  artifacts: readonly Artifact[];
  run?: Run;
  labels: Record<string, string>;
  downloadArtifact(artifact: Artifact): Promise<void>;
  openArtifact(id: string, diff?: boolean): Promise<void>;
  readEvidence?: TraceAccess['readEvidence'];
  openRun(run: Run): void;
  copyText(text: string): Promise<void>;
  share?: () => void;
  edit?: () => void;
  recover?: () => void;
}

/** Presentation receives already-authorized actions. It cannot choose a project,
 * target or provider, and never interprets provider output as HTML. */
export function renderMessage(message: ChatMessage, ui: MessageViewContext): HTMLElement {
  const request = message.role === 'user';
  const service = message.source === 'service';
  const label = request ? ui.t('Richiesta') : message.role === 'system' ? ui.t('Progetto') : service ? ui.t`Servizio ${ui.productName}` : ui.t('Orchestratore');
  const article = ui.el('article', `message ${message.role}${service ? ' service' : ''}${message.status === 'streaming' ? ' pending' : ''}`);
  article.dataset.messageId = message.id;
  article.setAttribute('aria-label', label);
  const meta = ui.el('header', 'message-meta');
  const avatar = ui.el('span', 'message-avatar');
  avatar.setAttribute('aria-hidden', 'true');
  if (request) avatar.append(ui.icon('person'));
  else avatar.append(ui.el('span', 'product-logo'));
  const timestamp = ui.el('time', 'timestamp', ui.time(message.createdAt));
  timestamp.dateTime = message.createdAt;
  meta.append(avatar, ui.el('strong', '', label), timestamp);
  const canCopy = message.role === 'assistant' && !!message.text && message.status !== 'streaming';
  const english = ui.document.documentElement.lang === 'en';
  if (canCopy) {
    meta.append(ui.button('', () => ui.copyText(message.text), {
      className: 'icon-button chat-message-copy', icon: 'copy', title: english ? 'Copy reply as Markdown' : 'Copia risposta in Markdown',
    }));
  }
  if (ui.edit) {
    const title = ui.document.documentElement.lang === 'en' ? 'Edit message' : 'Modifica messaggio';
    meta.append(ui.button('', ui.edit, { className: 'icon-button chat-message-edit', icon: 'edit', title }));
  }
  article.append(meta);
  if (message.role === 'assistant' && (service || message.routeId)) {
    const route = ui.el('div', 'message-route');
    if (service) route.append(ui.el('span', 'service-label', ui.t('Nessuna inferenza')));
    else {
      const label = [ui.modelLabel ?? ui.t('Modello precedente'), ui.accountLabel].filter(Boolean).join(' · ');
      const name = ui.el('span', 'message-model', label);
      route.append(name);
      if (ui.inferenceBadge) route.append(ui.inferenceBadge);
    }
    article.append(route);
  }
  const actions = message.actions?.filter(action => !action.terminal);
  if (actions?.length) {
    const details = ui.el('details', 'message-actions');
    const summary = ui.el('summary', 'actions-summary');
    summary.append(ui.el('span', 'summary-badge', ui.t`⚡ AZIONI & COMANDI (${actions.length})`));
    const list = ui.el('div', 'actions-list');
    for (const act of actions) {
      const item = ui.el('div', 'action-item');
      const header = ui.el('div', 'action-header');
      header.append(ui.el('code', 'action-cmd', act.title), ui.pill(['running','inProgress','observed'].includes(act.status ?? '') ? 'pending' : ['failed','denied','uncertain'].includes(act.status ?? '') ? 'error' : 'ready', act.status ?? (english ? 'Observed' : 'Osservato')));
      item.append(header);
      if (act.detail && act.detail !== act.title) {
        const pre = ui.el('pre', 'action-detail');
        pre.textContent = act.detail;
        item.append(pre);
      }
      list.append(item);
    }
    details.append(summary, list);
    article.append(details);
  }
  const failed = message.role === 'assistant' && ui.run?.mode === 'chat' && ['failed', 'interrupted'].includes(ui.run.status);
  const pendingText = ui.run?.phase === 'Ricerca sul web' ? ui.t('Ricerca sul web…') : ui.t('Preparazione della risposta…');
  const body = ui.el('div', 'message-body'); body.append(renderMarkdown(ui.document, message.text || (message.status === 'streaming' && !failed ? pendingText : ''))); article.append(body);
  if (canCopy) {
    for (const pre of body.querySelectorAll('pre')) {
      const code = pre.querySelector('code');
      if (!code) continue;
      const frame = ui.el('div', 'message-code');
      const tools = ui.el('div', 'message-code-tools');
      if (code.dataset.language) tools.append(ui.el('span', '', code.dataset.language));
      tools.append(ui.button(english ? 'Copy code' : 'Copia codice', () => ui.copyText(code.textContent ?? ''), {className: 'button small subtle', icon: 'copy'}));
      pre.replaceWith(frame);
      frame.append(tools, pre);
    }
  }
  if (message.role === 'assistant' && !service && ui.run && message.status !== 'streaming') {
    if (ui.run.mode === 'chat') article.append(summaryDetails(message.reasoningSummary ?? ui.run.tasks[0]?.reasoningSummary, ui));
    else for (const task of ui.run.tasks.filter(task => task.reasoningSummary)) article.append(summaryDetails(task.reasoningSummary, ui, (english ? 'Reasoning summary' : 'Sintesi del ragionamento') + ' · ' + task.label));
    if (ui.readEvidence) {
      const execution = executionDetails(ui.run, {readEvidence: ui.readEvidence, openArtifact: ui.openArtifact}, ui);
      if (execution) article.append(execution);
    }
  }
  if (message.webResearch?.sources.length) {
    const research = message.webResearch, panel = ui.el('section', 'message-web-sources');
    const observed = ui.el('time', '', ui.time(research.observedAt));
    observed.dateTime = research.observedAt;
    const meta = ui.el('div', 'web-source-heading');
    meta.append(ui.el('strong', '', ui.t('Fonti web')), ui.el('span', '', ui.t`Estratti dei risultati · ${research.provider}`), observed);
    const list = ui.el('ol');
    for (const source of research.sources) {
      let url: URL;
      try { url = new URL(source.url); } catch { continue; }
      if (!['https:', 'http:'].includes(url.protocol)) continue;
      const item = ui.el('li'), link = ui.el('a', '', source.title);
      link.href = url.href; link.target = '_blank'; link.rel = 'noopener noreferrer';
      item.append(link, ui.el('small', '', url.hostname));
      list.append(item);
    }
    if (list.childElementCount) { panel.append(meta, list); article.append(panel); }
  }
  if (failed) {
    const capacity = ui.run?.errorCode === 'MODEL_CAPACITY' || /model is currently experiencing high demand/i.test(ui.run?.error ?? '');
    const queueTimeout = ui.run?.errorCode === 'QUEUE_TIMEOUT';
    const notice = ui.el('div', 'chat-failure');
    notice.append(ui.el('strong', '', queueTimeout ? ui.t('Il modello è ancora occupato') : capacity ? ui.t('Il modello è temporaneamente saturo') : ui.t('La risposta si è interrotta')),
      ui.el('p', '', capacity ? ui.t('Puoi attendere qualche minuto o scegliere un altro modello.') : ui.t(ui.run?.error || 'Puoi recuperare la domanda e riprovare.')));
    if (ui.recover) {
      const searchFailed = ui.run?.errorCode?.startsWith('WEB_SEARCH_');
      notice.append(ui.button(ui.t(searchFailed ? 'Recupera domanda' : 'Scegli modello e recupera domanda'),
        ui.recover, {className:'button small',icon:searchFailed ? 'search' : 'chip'}));
    }
    article.append(notice);
  }
  if (message.attachmentIds?.length) {
    const files = ui.el('div', 'response-metrics');
    for (const id of message.attachmentIds) {
      const artifact = ui.artifacts.find(item => item.id === id);
      if (!artifact) { files.append(ui.el('span', 'fine-print', ui.t('File non più disponibile'))); continue; }
      if (message.role === 'assistant') {
        files.append(ui.button(ui.t`Scarica ${artifact.name}`, () => ui.downloadArtifact(artifact), { className: 'context-chip', icon: 'download', title: `${artifact.bytes} B · SHA-256 ${artifact.sha256}` }));
      } else {
        files.append(ui.button(artifact.name, () => ui.openArtifact(id), { className: 'context-chip', icon: 'file' }));
      }
    }
    article.append(files);
  }
  if (ui.share) article.append(ui.button(ui.document.documentElement.lang === 'en' ? 'Share with project' : 'Condividi nel progetto', ui.share, { className: 'text-button message-share', icon: 'share' }));
  if (message.metrics) article.append(renderMetrics(message.metrics, ui));
  if (message.runId) {
    const run = ui.run;
    if (run) {
      const row = ui.el('div', 'response-metrics');
      const label = run.mode === 'chat' && run.status === 'succeeded'
        ? request ? ui.t('Apri attività') : ui.t('Risposta ricevuta')
        : `${run.mode === 'mission' ? ui.t('Squadra') : ui.t('Attività')} · ${ui.labels[run.status]}`;
      row.append(ui.button(label, () => ui.openRun(run), { className: 'context-chip message-activity', icon: 'activity' }));
      article.append(row);
    }
  }
  if (message.status === 'error' || message.status === 'cancelled') { const row = ui.el('div', 'response-metrics'); row.append(ui.pill(message.status, message.status === 'error' ? ui.t('Risposta incompleta') : ui.t('Risposta interrotta'))); article.append(row); }
  return article;
}

function renderMetrics(metrics: ChatMessage['metrics'], ui: MessageViewContext): HTMLElement {
  const row = ui.el('div', 'response-metrics stats-bar');
  if (!metrics) return row;
  const add = (parent: HTMLElement, label: string, amount: number | undefined, suffix: string, digits = 1) => {
    if (amount === undefined || !Number.isFinite(amount)) return;
    const chip = ui.el('span', 'stat-chip', `${label} `);
    chip.append(ui.el('b', '', ui.value(amount, suffix, digits)));
    parent.append(chip);
  };
  const seconds = (milliseconds: number | undefined) => milliseconds === undefined ? undefined : milliseconds / 1000;
  add(row, 'in', metrics.inputTokens, ' token', 0);
  add(row, 'out', metrics.outputTokens, ' token', 0);
  add(row, 'decode', metrics.decodeTokensPerSecond, ' tok/s');
  if (metrics.prefillTokensPerSecond !== undefined) add(row, 'prefill', metrics.prefillTokensPerSecond, ' tok/s');
  else add(row, 'prefill', seconds(metrics.prefillMs), ' s', 2);
  if (metrics.contextWindow !== undefined) row.append(ui.el('span', 'stat-chip', ui.t`contesto ${ui.value(metrics.contextUsed)} / ${ui.formatNumber(metrics.contextWindow)}${metrics.contextSource === 'estimated' ? ui.t(' · stimato') : ''}`));
  const details = ui.el('details', 'measure-details');
  details.append(ui.el('summary', '', ui.t('Misure')));
  const more = ui.el('div', 'measure-values');
  add(more, ui.t('totale'), metrics.totalTokens ?? (metrics.inputTokens === undefined || metrics.outputTokens === undefined ? undefined : metrics.inputTokens + metrics.outputTokens), ' token', 0);
  add(more, 'cache', metrics.cachedInputTokens, ' token', 0);
  add(more, ui.t('coda'), seconds(metrics.queueMs), ' s', 2);
  add(more, ui.t('contesto'), seconds(metrics.contextMs), ' s', 2);
  add(more, ui.t('caricamento'), seconds(metrics.loadMs), ' s', 2);
  add(more, 'TTFT', seconds(metrics.ttftMs), ' s', 2);
  add(more, ui.t('durata'), seconds(metrics.durationMs), ' s', 2);
  more.append(ui.el('span', 'fine-print', ui.t`Fonte ${metrics.source === 'unknown' ? ui.t('non disponibile') : metrics.source}`));
  details.append(more); row.append(details);
  return row;
}
