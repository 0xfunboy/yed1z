import { summaryDetails, executionDetails, type TraceAccess } from './turn-activity.ts';
import type { Artifact, ChatMessage, ChatMessageAction, Run } from '../../src/contracts.ts';
import { localToolAnswer } from '../../src/shared/local-tool-answer.ts';
import type { WebResearch } from '../../src/shared/web-research.ts';
import type { ViewControls } from '../ui/controls.ts';
import { renderMarkdown } from '../markdown.ts';
import { ANTIGRAVITY_VERIFICATION_DETAIL, ANTIGRAVITY_VERIFICATION_REQUIRED } from '../../src/shared/provider-status.ts';

export interface MessageViewContext extends Pick<ViewControls, 'document' | 't' | 'el' | 'button' | 'icon' | 'pill' | 'time' | 'value' | 'formatNumber'> {
  modelLabel?: string;
  providerLabel?: string;
  inferenceBadge?: HTMLElement;
  localInference?: boolean;
  turnMetrics?: ChatMessage['metrics'];
  artifacts: readonly Artifact[];
  run?: Run;
  labels: Record<string, string>;
  downloadArtifact(artifact: Artifact): Promise<void>;
  openArtifact(id: string, diff?: boolean): Promise<void>;
  readEvidence?: TraceAccess['readEvidence'];
  openRun(run: Run): void;
  turnContext?: () => void;
  manageRun?: () => void;
  copyText(text: string): Promise<void>;
  share?: () => void;
  edit?: () => void;
  recover?: () => void;
  verifyAccount?: () => Promise<void>;
}

/** Presentation receives already-authorized actions. It cannot choose a project,
 * target or provider, and never interprets provider output as HTML. */
export function renderMessage(message: ChatMessage, ui: MessageViewContext): HTMLElement {
  const request = message.role === 'user';
  const assistant = message.role === 'assistant';
  const service = message.source === 'service';
  const chatTask = assistant && ui.run?.mode === 'chat' ? ui.run.tasks[0] : undefined;
  const antigravityVerification = !!chatTask && ui.run?.errorCode === ANTIGRAVITY_VERIFICATION_REQUIRED;
  const legacyToolAnswer = assistant && !service && ui.localInference && message.status !== 'streaming' && message.text.includes('<tool_call>')
    ? localToolAnswer(message.text) : undefined;
  const hadLegacyToolBlocks = !!legacyToolAnswer?.blocks.length && !legacyToolAnswer.truncated
    && legacyToolAnswer.blocks.every(block => /^<function=[a-zA-Z0-9_]+>[\s\S]*<\/function>$/u.test(block.trim()));
  const answer = hadLegacyToolBlocks ? legacyToolAnswer.text
    : antigravityVerification && message.text.trim() === ANTIGRAVITY_VERIFICATION_DETAIL ? '' : message.text;
  const label = request ? ui.t('Richiesta') : message.role === 'system' ? ui.t('Progetto') : service ? ui.t('Servizio YED1Z') : 'YED1Z';
  const article = ui.el('article', `message ${message.role}${service ? ' service' : ''}${message.status === 'streaming' ? ' pending' : ''}`);
  article.dataset.messageId = message.id;
  article.setAttribute('aria-label', label);
  const header = ui.el('header', 'message-header');
  const meta = ui.el('div', 'message-meta');
  const avatar = ui.el('span', 'message-avatar');
  avatar.setAttribute('aria-hidden', 'true');
  if (request) avatar.append(ui.icon('person'));
  else avatar.append(ui.el('span', 'product-logo'));
  const timestamp = ui.el('time', 'timestamp', ui.time(message.createdAt));
  timestamp.dateTime = message.createdAt;
  meta.append(avatar, ui.el('strong', '', label));
  if (request && message.authorLabel) meta.append(ui.el('span', 'message-author', message.authorLabel));
  meta.append(timestamp);
  const canCopy = assistant && !!answer.trim() && message.status !== 'streaming';
  const english = ui.document.documentElement.lang === 'en';
  if (canCopy) {
    meta.append(ui.button('', () => ui.copyText(answer), {
      className: 'icon-button chat-message-copy', icon: 'copy', title: english ? 'Copy reply as Markdown' : 'Copia risposta in Markdown',
    }));
  }
  if (ui.edit) {
    const title = ui.document.documentElement.lang === 'en' ? 'Edit message' : 'Modifica messaggio';
    meta.append(ui.button('', ui.edit, { className: 'icon-button chat-message-edit', icon: 'edit', title }));
  }
  header.append(meta);
  if (assistant && (service || message.routeId || message.inference)) {
    const route = ui.el('div', 'message-route');
    if (service) route.append(ui.el('span', 'service-label', ui.t('Nessuna inferenza')));
    else {
      const attempted = !message.inference && (message.status === 'streaming' || message.status === 'error' || message.status === 'cancelled');
      if (attempted) route.append(ui.el('span', 'message-route-status', english ? 'Attempt' : 'Tentativo'));
      const names = ui.el('span', 'message-route-names');
      if (ui.providerLabel) {
        names.append(ui.el('span', 'message-provider', ui.providerLabel));
        const separator = ui.el('span', 'message-route-separator', ' · ');
        separator.setAttribute('aria-hidden', 'true');
        names.append(separator);
      }
      names.append(ui.el('span', 'message-model', ui.modelLabel ?? ui.t('Modello precedente')));
      route.append(names);
      if (ui.inferenceBadge) route.append(ui.inferenceBadge);
    }
    header.append(route);
  }
  article.append(header);
  const actions = (message.actions ?? chatTask?.actions)?.filter(action => !action.terminal);
  const failed = assistant && ui.run?.mode === 'chat' && ['failed', 'interrupted'].includes(ui.run.status);
  const searching = ui.run?.phase === 'Ricerca sul web' || actions?.some(action => action.title === 'web_search' && action.status === 'running');
  const commandRunning = ui.run?.phase === 'Lettura del terminale' || ui.run?.phase === 'Esecuzione comando';
  const pendingText = searching ? ui.t('Ricerca sul web…')
    : commandRunning ? (english ? 'Running in the terminal…' : 'Esecuzione nel terminale…') : ui.t('Preparazione della risposta…');
  const body = ui.el('div', 'message-body');
  if (message.routingNotice === 'cloud-quota-local' || message.routingNotice === 'cloud-quota-alternative') {
    const notice = ui.el('p', 'fine-print', english ? 'Cloud quota limit reached. This turn was routed to the model shown above.' : 'Limite di quota cloud raggiunto. Per questo turno è stato scelto il modello indicato sopra.');
    notice.setAttribute('role', 'status');
    body.append(notice);
  }
  body.append(renderMarkdown(ui.document, answer.trim() ? answer : message.status === 'streaming' && !failed ? pendingText : ''));
  if (hadLegacyToolBlocks) body.append(ui.el('p', 'fine-print', ui.t('Il modello ha restituito una chiamata in formato testuale.')));
  article.append(body);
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
  if (actions?.length) article.append(toolActivity(actions, ui));
  if (assistant) {
    const observed = message.webResearch;
    const requestedQuery = ui.run?.webQuery;
    const currentResearch = chatTask && requestedQuery && ui.run?.webResearch?.query === requestedQuery ? ui.run.webResearch : undefined;
    const research = observed && (!requestedQuery || observed.query === requestedQuery) ? observed : currentResearch;
    const sources = webSourceDetails(hadLegacyToolBlocks && !research?.query ? undefined : research, ui);
    if (sources) article.append(sources);
    if (!service && message.status !== 'streaming') {
      const summary = summaryDetails(message.reasoningSummary ?? chatTask?.reasoningSummary, ui);
      if (summary) article.append(summary);
      else if (ui.run?.mode === 'mission') for (const task of ui.run.tasks) {
        const detail = summaryDetails(task.reasoningSummary, ui, (english ? 'Reasoning summary' : 'Sintesi del ragionamento') + ' · ' + task.label);
        if (detail) article.append(detail);
      }
    }
    if (ui.run && ui.readEvidence) {
      const execution = executionDetails(ui.run, {readEvidence: ui.readEvidence, openArtifact: ui.openArtifact}, ui);
      if (execution) article.append(execution);
    }
  }
  if (failed) {
    const capacity = ui.run?.errorCode === 'MODEL_CAPACITY' || /model is currently experiencing high demand/i.test(ui.run?.error ?? '');
    const queueTimeout = ui.run?.errorCode === 'QUEUE_TIMEOUT';
    const searchFailed = ui.run?.errorCode?.startsWith('WEB_SEARCH_');
    const terminalFailed = ui.run?.errorCode?.startsWith('TERMINAL_');
    const notice = ui.el('div', 'chat-failure');
    const title = antigravityVerification ? (english ? 'Google account verification required' : 'Google richiede la verifica dell’account')
      : searchFailed ? (english ? 'Web search failed' : 'Ricerca web non riuscita')
      : terminalFailed ? (english ? 'Terminal command failed' : 'Comando da terminale non riuscito')
      : queueTimeout ? ui.t('Il modello è ancora occupato') : capacity ? ui.t('Il modello è temporaneamente saturo') : ui.t('La risposta si è interrotta');
    const description = antigravityVerification
      ? ui.verifyAccount
        ? (english ? 'Check what Google requires for the account used in this turn.' : 'Controlla quale verifica Google richiede per l’account usato in questo turno.')
        : (english ? 'Open the official Antigravity client with this account and complete the verification Google shows.' : 'Apri il client ufficiale Antigravity con questo account e completa la verifica mostrata da Google.')
      : capacity ? ui.t('Puoi attendere qualche minuto o scegliere un altro modello.') : ui.t(ui.run?.error || 'Puoi recuperare la domanda e riprovare.');
    notice.append(ui.el('strong', '', title), ui.el('p', '', description));
    const next = ui.el('div', 'row chat-failure-actions');
    if (antigravityVerification && ui.verifyAccount) {
      next.append(ui.button(english ? 'Complete Google verification' : 'Completa verifica Google', ui.verifyAccount, {className:'button small primary',icon:'login'}));
    } else if (antigravityVerification) {
      const link = ui.el('a', 'button small subtle', english ? 'Open Antigravity' : 'Apri Antigravity');
      link.href = 'https://antigravity.google.com/';
      link.target = '_blank'; link.rel = 'noopener noreferrer';
      next.append(link);
    }
    if (ui.recover) {
      next.append(ui.button(ui.t(searchFailed || terminalFailed ? 'Recupera domanda' : 'Scegli modello e recupera domanda'),
        ui.recover, {className:'button small',icon:searchFailed ? 'search' : terminalFailed ? 'terminal' : 'chip'}));
    }
    if (next.childElementCount) notice.append(next);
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
  if (message.status === 'error' || message.status === 'cancelled') { const row = ui.el('div', 'response-metrics'); row.append(ui.pill(message.status, message.status === 'error' ? ui.t('Risposta incompleta') : ui.t('Risposta interrotta'))); article.append(row); }
  const footer = messageFooter(message, ui);
  if (footer) article.append(footer);
  return article;
}

function messageFooter(message: ChatMessage, ui: MessageViewContext): HTMLElement | undefined {
  const mission = message.runId && ui.run?.mode === 'mission' ? ui.run : undefined;
  const metrics = message.metrics ?? ui.turnMetrics;
  if (!ui.share && !mission && !metrics && !ui.turnContext && !ui.manageRun) return;
  const footer = ui.el('footer', 'message-footer');
  const actions = ui.el('div', 'message-footer-actions');
  footer.append(actions);
  if (ui.share) actions.append(ui.button(ui.t('Condividi'), ui.share, {
    className: 'message-footer-action message-share', title: ui.t('Condividi nel progetto'), icon: 'share',
  }));
  if (mission) {
    actions.append(ui.button(ui.t('Missione'), () => ui.openRun(mission), {
      className: 'message-footer-action message-activity', title: ui.labels[mission.status] ?? ui.t('Missione'), icon: 'activity',
    }));
  }
  if (ui.turnContext) actions.append(ui.button(ui.t('Contesto'), ui.turnContext, { className:'message-footer-action', icon:'layers' }));
  if (ui.manageRun) actions.append(ui.button(ui.t('Accesso all’attività'), ui.manageRun, { className:'message-footer-action', icon:'people' }));
  if (metrics) {
    const panel = renderMetrics(metrics, ui);
    panel.id = 'message-measures-' + message.id;
    panel.hidden = true;
    const button = ui.el('button', 'message-footer-action message-measure-toggle', ui.t('Misure'));
    button.type = 'button';
    button.prepend(ui.icon('activity'));
    button.append(ui.icon('down'));
    button.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
      button.setAttribute('aria-expanded', String(!panel.hidden));
      if (!panel.hidden) panel.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    });
    button.setAttribute('aria-controls', panel.id);
    button.setAttribute('aria-expanded', 'false');
    actions.append(button);
    footer.append(panel);
  }
  return footer;
}

const actionStates: Record<string, [string, string]> = {
  running: ['pending', 'In corso'],
  inProgress: ['pending', 'In corso'],
  succeeded: ['ready', 'Completato'],
  completed: ['ready', 'Completato'],
  failed: ['error', 'Fallito'],
  denied: ['error', 'Rifiutato'],
  uncertain: ['error', 'Esito incerto'],
};

function toolActivity(actions: ChatMessageAction[], ui: MessageViewContext): HTMLElement {
  const panel = ui.el('details', 'turn-trace message-tool-activity');
  panel.dataset.traceKey = 'tools';
  panel.append(ui.el('summary', '', ui.t`Attività degli strumenti · ${actions.length}`));
  const list = ui.el('ul', 'trace-tools');
  for (const action of actions) {
    const item = ui.el('li', 'trace-tool');
    const header = ui.el('div', 'trace-tool-header');
    const [state, label] = actionStates[action.status ?? ''] ?? ['unknown', 'Osservato'];
    const title = action.title === 'web_search' ? ui.t('Ricerca sul web') : action.title;
    header.append(ui.el('span', '', title), ui.pill(state, ui.t(label)));
    item.append(header);
    if (action.detail && action.detail !== action.title) item.append(ui.el('pre', 'trace-output', action.detail));
    list.append(item);
  }
  panel.append(list);
  return panel;
}

function webSourceDetails(research: WebResearch | undefined, ui: MessageViewContext): HTMLElement | undefined {
  if (!research?.sources.length) return;
  const list = ui.el('ol');
  for (const source of research.sources) {
    let url: URL;
    try { url = new URL(source.url); } catch { continue; }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) continue;
    const item = ui.el('li'), link = ui.el('a', '', source.title || url.hostname);
    link.href = url.href; link.target = '_blank'; link.rel = 'noopener noreferrer';
    item.append(link, ui.el('small', '', url.hostname));
    list.append(item);
  }
  if (!list.childElementCount) return;
  const panel = ui.el('details', 'turn-trace message-web-sources');
  panel.dataset.traceKey = 'web-sources';
  const summary = ui.el('summary', '', ui.t`Risultati della ricerca web · ${list.childElementCount}`);
  summary.append(ui.el('span', 'web-source-provider', research.provider === 'Documentation' ? ui.t('Documentazione ufficiale') : research.provider));
  panel.append(summary);
  const observed = ui.el('time', '', ui.time(research.observedAt));
  observed.dateTime = research.observedAt;
  const metadata = ui.el('div', 'web-source-heading');
  metadata.append(observed);
  if (research.query) metadata.append(ui.el('span', 'web-source-query', research.query));
  panel.append(metadata, list);
  return panel;
}

function renderMetrics(metrics: NonNullable<ChatMessage['metrics']>, ui: MessageViewContext): HTMLElement {
  const panel = ui.el('div', 'measure-details');
  const values = ui.el('div', 'measure-values');
  const add = (label: string, amount: number | undefined, suffix: string, digits = 1) => {
    if (amount === undefined || !Number.isFinite(amount)) return;
    const chip = ui.el('span', 'stat-chip', `${label} `);
    chip.append(ui.el('b', '', ui.value(amount, suffix, digits)));
    values.append(chip);
  };
  const seconds = (milliseconds: number | undefined) => milliseconds === undefined ? undefined : milliseconds / 1000;
  add('Input', metrics.inputTokens, ' token', 0);
  add('Output', metrics.outputTokens, ' token', 0);
  add(ui.t('totale'), metrics.totalTokens ?? (metrics.inputTokens === undefined || metrics.outputTokens === undefined ? undefined : metrics.inputTokens + metrics.outputTokens), ' token', 0);
  add('Cache', metrics.cachedInputTokens, ' token', 0);
  add('Decode', metrics.decodeTokensPerSecond, ' tok/s');
  if (metrics.prefillTokensPerSecond !== undefined) add('Prefill', metrics.prefillTokensPerSecond, ' tok/s');
  else add('Prefill', seconds(metrics.prefillMs), ' s', 2);
  if (metrics.contextWindow !== undefined) values.append(ui.el('span', 'stat-chip', ui.t`contesto ${ui.value(metrics.contextUsed)} / ${ui.formatNumber(metrics.contextWindow)}${metrics.contextSource === 'estimated' ? ui.t(' · stimato') : ''}`));
  add(ui.t('coda'), seconds(metrics.queueMs), ' s', 2);
  add(ui.t('Preparazione contesto'), seconds(metrics.contextMs), ' s', 2);
  add(ui.t('caricamento'), seconds(metrics.loadMs), ' s', 2);
  add('TTFT', seconds(metrics.ttftMs), ' s', 2);
  add(ui.t('durata'), seconds(metrics.durationMs), ' s', 2);
  add(ui.t('Ragionamento'), seconds(metrics.thinkingMs), ' s', 2);
  panel.append(values);
  return panel;
}
