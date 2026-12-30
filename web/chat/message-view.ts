import { addTurnCollapse, collapseButton } from './collapse.ts';
import { attachmentButton } from './attachment-preview.ts';
import { deliveryLabel } from './work-status.ts';
import { legacyConclusion } from './legacy-updates.ts';
import type { StepMedia } from './media.ts';
import { messageImages } from './image-preview.ts';
import { appendField } from './section-heading.ts';
import { fileActivity } from './file-activity.ts';
import { searchGroups } from './search-groups.ts';
import { failureFilter } from './activity-filter.ts';
import { operationSummary, withReconciliations } from './operation-summary.ts';
import { hasPublicProgress, modelActivity, type TraceAccess } from './turn-activity.ts';
import { activeRunStatuses, closedRunStatuses } from '../agents/status.ts';
import type { Approval, Artifact, ChatMessage, Evidence, Run } from '../../src/contracts.ts';
import { localToolAnswer } from '../../src/shared/local-tool-answer.ts';
import { chatResumeNeedsBudget, isAdmissionContention } from '../../src/shared/chat-resume.ts';
import { isNativeWebProvider, type WebResearch } from '../../src/shared/web-research.ts';
import { publicWebUrl } from '../../src/shared/web-source.ts';
import type { ViewControls } from '../ui/controls.ts';
import { renderMarkdown, renderWebMarkdown, spaceWebLinks, updateStreamingMarkdown } from '../markdown.ts';
import { ANTIGRAVITY_VERIFICATION_DETAIL, ANTIGRAVITY_VERIFICATION_REQUIRED } from '../../src/shared/provider-status.ts';

export interface MessageViewContext extends Pick<ViewControls, 'document' | 't' | 'el' | 'button' | 'icon' | 'pill' | 'time' | 'value' | 'formatNumber'> {
  modelLabel?: string;
  providerLabel?: string;
  observedWorkspace?: string;
  workspaceConversation?: boolean;
  inferenceBadge?: HTMLElement;
  localInference?: boolean;
  turnMetrics?: ChatMessage['metrics'];
  artifacts: readonly Artifact[];
  run?: Run;
  evidence?: readonly Evidence[];
  approvals?: readonly Approval[];
  media?: readonly StepMedia[];
  reasoningStartedAt?: string;
  previousAttempt?: boolean;
  labels: Record<string, string>;
  downloadArtifact(artifact: Artifact): Promise<void>;
  openAttachment?(artifact: Artifact): void;
  readArtifact?(id: string): Promise<Artifact & {content: string}>;
  saveInlineImage?(name: string, content: string, mime: string): Promise<void>;
  openArtifact(id: string, diff?: boolean): Promise<void>;
  links?: TraceAccess['links'];
  previewFile?: TraceAccess['previewFile'];
  askAboutDiff?: TraceAccess['askAboutDiff'];
  readEvidence?: TraceAccess['readEvidence'];
  targetName?: TraceAccess['targetName'];
  openRun(run: Run): void;
  workStatus?(run:Run):void;
  turnContext?: () => void;
  manageRun?: () => void;
  loadActivity?: () => Promise<void>;
  copyText(text: string): Promise<void>;
  share?: () => void;
  edit?: () => void;
  recover?: () => void;
  privateTurn?: boolean;
  resumeTurn?: 'editor' | (() => Promise<void>);
  resumeWithModel?: () => void;
  verifyAccount?: () => Promise<void>;
}

// A later token can change Markdown that was already parsed, including earlier
// lines. Parse with the same renderer, retaining the unchanged prefix in place.
export function updateStreamingAnswer(article: HTMLElement, message: ChatMessage, links?: TraceAccess['links']): boolean {
  if (!article.hasAttribute('data-turn-pending') || message.routingNotice ||
      message.attachmentIds?.length || message.text.includes('![') ||
      message.text.trim() === ANTIGRAVITY_VERIFICATION_DETAIL) return false;
  const body = article.querySelector<HTMLElement>(':scope > .message-body');
  return !!body && updateStreamingMarkdown(body, message.text, links);
}

function incompleteGeneration(code?:string): boolean {
  return code === 'MODEL_IDLE_TIMEOUT' || code === 'MODEL_STREAM_INCOMPLETE' || code === 'OUTPUT_LIMIT';
}

// Older coordinators wrapped a local packing error as an interrupted turn.
// Match the entire saved diagnostic, never model text or a partial error.
const legacyContextError = 'Attività interrotta dopo output o operazioni sul workspace. Risultati ed evidenze conservati; nessuna ripetizione automatica. Verifica prima di riprendere. ' +
  'Le istruzioni obbligatorie, gli argomenti e le ricevute correnti superano il budget. Nessuna nuova inferenza è stata inviata.';

function contextLimitNotice(run: Run, english: boolean) {
  if (run.errorCode !== 'CONTEXT' && !(run.errorCode === 'INFERENCE_INTERRUPTED' && run.error === legacyContextError)) return;
  if (run.operations?.some(op=>!['succeeded','failed','denied','reconciled'].includes(op.state))) return;
  const saved = !!run.tasks.at(-1)?.evidenceIds?.length;
  return {
    title: english ? 'Context limit reached' : 'Limite di contesto raggiunto',
    description: saved
      ? english ? 'The next step exceeds the model’s context window. You can still review the recorded results in Steps.'
        : 'Il prossimo passaggio supera la finestra di contesto del modello. Puoi consultare i risultati salvati in Passaggi.'
      : english ? 'Shorten the request or choose a model with a larger context window.'
        : 'Accorcia la richiesta o scegli un modello con una finestra di contesto più ampia.'
  };
}

export function reachedChatLimit(run?: Run): boolean {
  return run?.mode === 'chat' && (run.errorCode === 'TOOL_LIMIT' || run.errorCode === 'BUDGET' ||
    (run.errorCode === 'INFERENCE_INTERRUPTED' && /Limite di \d+ iterazioni tool raggiunto/i.test(run.error ?? '')));
}

export function resumeHint(run: Run, english: boolean, editor = false): string {
  if (editor) return english ? 'Resume from the original folder in VS Code.' : 'Riprendi dalla cartella originale in VS Code.';
  if (chatResumeNeedsBudget(run)) return english
    ? 'Resume with a new call budget. Completed steps stay here.'
    : 'Riprendi con un nuovo budget di chiamate. I passaggi già completati restano qui.';
  return english ? 'Resume from the last saved step.' : 'Riprendi dall’ultimo passaggio salvato.';
}

export function resumeButton(ui: Pick<ViewControls, 'button'>, english: boolean, action: () => Promise<void>) {
  return ui.button(english ? 'Resume turn' : 'Riprendi turno', action,
    {className:'button small primary chat-turn-resume', icon:'play'});
}

export function resumeWithModelButton(ui: Pick<ViewControls, 'button'>, english: boolean, action: () => void) {
  const button = ui.button(english ? 'Resume with another model' : 'Riprendi con altro modello', action,
    {className:'button small chat-turn-switch', icon:'chip'});
  button.setAttribute('aria-haspopup','dialog');
  return button;
}

export function recoverInComposer(code?:string): boolean {
  return incompleteGeneration(code) ||
    code === 'TOOL_FORMAT' || code === 'ACTION_ARGUMENTS_INVALID' || code === 'WORKSPACE_NOT_INSPECTED' || code === 'WEB_SOURCE_NOT_OBSERVED' ||
    !!code?.startsWith('WEB_SEARCH_') || !!code?.startsWith('TERMINAL_');
}

/** Presentation receives already-authorized actions. It cannot choose a project,
 * target or provider, and never interprets provider output as HTML. */
export function renderMessage(message: ChatMessage, ui: MessageViewContext): HTMLElement {
  const request = message.role === 'user';
  const assistant = message.role === 'assistant';
  const service = message.source === 'service';
  // Only the latest reply tracks the live task. Legacy runs can have
  // multiple replies, each with its own immutable record of earlier steps.
  const chatTask = assistant && !ui.previousAttempt && ui.run?.mode === 'chat' ? ui.run.tasks.at(-1) : undefined;
  const antigravityVerification = !!chatTask && ui.run?.errorCode === ANTIGRAVITY_VERIFICATION_REQUIRED;
  const legacyToolAnswer = assistant && !service && ui.localInference && message.status !== 'streaming' && message.text.includes('<tool_call>')
    ? localToolAnswer(message.text) : undefined;
  const hadLegacyToolBlocks = !!legacyToolAnswer?.blocks.length && !legacyToolAnswer.truncated
    && legacyToolAnswer.blocks.every(block => /^<function=[a-zA-Z0-9_]+>[\s\S]*<\/function>$/u.test(block.trim()));
  const failed = assistant && !ui.previousAttempt && ui.run?.mode === 'chat' && ['failed', 'interrupted'].includes(ui.run.status);
  // Some stored error replies carry the same diagnostic as the run. Present
  // it once in the recovery panel and preserve any distinct partial answer.
  const repeatedError = failed && message.status === 'error' && ui.run?.errorCode !== 'WORKSPACE_ACTION_PARTIAL' &&
    message.text.trim() === ui.run?.error?.trim();
  const revoked = ui.run?.errorCode === 'WORKSPACE_READ_REVOKED';
  const currentRun = ui.previousAttempt ? undefined : ui.run;
  const recorded = revoked ? undefined : withReconciliations(message.status === 'streaming' ? chatTask?.actions ?? message.actions : message.actions ?? chatTask?.actions, currentRun, ui.approvals, chatTask?.id);
  const conclusion = assistant && !service && message.status === 'complete' && ui.localInference &&
    !failed && ui.run?.mode !== 'mission' && !hadLegacyToolBlocks &&
    (recorded?.length ?? 0) > 1 && recorded?.some(action=>action.kind !== 'status' && action.evidenceId)
    ? legacyConclusion(message.text) : undefined;
  const answer = repeatedError ? '' : hadLegacyToolBlocks ? legacyToolAnswer.text
    : antigravityVerification && message.text.trim() === ANTIGRAVITY_VERIFICATION_DETAIL ? '' : conclusion ?? message.text;
  const label = request ? ui.t('Richiesta') : message.role === 'system' ? ui.t('Sistema') : service ? ui.t('Servizio YED1Z') : 'YED1Z';
  const article = ui.el('article', `message ${message.role}${service ? ' service' : ''}${message.status === 'streaming' ? ' pending' : ''}`);
  article.dataset.messageId = message.id;
  article.setAttribute('aria-label', label);
  const header = ui.el('header', 'message-header');
  const meta = ui.el('div', 'message-meta');
  const identity = ui.el('div', 'message-identity record-fields');
  const avatar = ui.el('span', 'message-avatar');
  avatar.setAttribute('aria-hidden', 'true');
  if (request) avatar.append(ui.icon('person'));
  else avatar.append(ui.el('span', 'product-logo'));
  const timestamp = ui.el('time', 'timestamp', ui.time(message.createdAt));
  timestamp.dateTime = message.createdAt;
  if (request && message.authorLabel) {
    identity.append(ui.el('strong', 'message-author', message.authorLabel), ui.el('span', 'message-role', label));
  } else identity.append(ui.el('strong', '', label));
  const headerActions = ui.el('div', 'message-header-actions');
  headerActions.append(timestamp);
  meta.append(avatar, identity, headerActions);
  const canCopy = assistant && !!answer.trim() && message.status !== 'streaming';
  const english = ui.document.documentElement.lang === 'en';
  if (canCopy) {
    headerActions.append(ui.button('', () => ui.copyText(answer), {
      className: 'icon-button chat-message-copy', icon: 'copy', title: english ? 'Copy reply as Markdown' : 'Copia risposta in Markdown',
    }));
  }
  if (ui.edit) {
    const title = ui.document.documentElement.lang === 'en' ? 'Edit message' : 'Modifica messaggio';
    headerActions.append(ui.button('', ui.edit, { className: 'icon-button chat-message-edit', icon: 'edit', title }));
  }
  header.append(meta);
  if (assistant && (service || message.routeId || message.inference || ui.observedWorkspace)) {
    const route = ui.el('div', 'message-route record-fields');
    if (service) route.append(ui.el('span', 'service-label', ui.t('Nessuna inferenza')));
    else {
      const inference = ui.el('div', 'message-inference');
      const attempted = !message.inference && (message.status === 'streaming' || message.status === 'error' || message.status === 'cancelled');
      if (attempted) inference.append(ui.el('span', 'message-route-status', english ? 'Attempt' : 'Tentativo'));
      const names = ui.el('span', 'message-route-names record-fields');
      const identity = (label:string) => label.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
      if (ui.providerLabel && (!ui.modelLabel || identity(ui.providerLabel)!==identity(ui.modelLabel))) {
        names.append(ui.el('span', 'message-provider', ui.providerLabel));
      }
      names.append(ui.el('span', 'message-model', ui.modelLabel ?? ui.t('Modello precedente')));
      inference.append(names);
      if (ui.inferenceBadge) inference.append(ui.inferenceBadge);
      route.append(inference);
    }
    if (ui.observedWorkspace) {
      const workspace = ui.el('span', 'turn-workspace');
      workspace.append(ui.icon('folder'),ui.el('span','turn-workspace-path',ui.observedWorkspace));
      workspace.title = (english ? 'Folder for this turn' : 'Cartella di questo turno') + ' · ' + ui.observedWorkspace;
      route.append(workspace);
    }
    header.append(route);
  }
  article.append(header);
  const activity = ui.el('section', 'message-evidence message-activity-panel');
  const activityLabel = english ? 'Activity' : 'Attività';
  activity.setAttribute('aria-label', activityLabel);
  const observed = assistant && !service && !revoked && (ui.workspaceConversation || recorded?.length && ui.run?.mode !== 'mission')
    ? operationSummary(message, currentRun, ui.evidence ?? [], english, recorded ?? []) : undefined;
  const searching = ui.run?.phase === 'Ricerca sul web' || recorded?.some(action => action.title === 'web_search' && action.status === 'running');
  const commandRunning = ui.run?.phase === 'Lettura del terminale' || ui.run?.phase === 'Esecuzione comando';
  const pendingText = searching ? ui.t('Ricerca sul web…')
    : commandRunning ? (english ? 'Running in the terminal…' : 'Esecuzione nel terminale…') : ui.t('Preparazione della risposta…');
  const live = message.status === 'streaming' && (!ui.run || activeRunStatuses.has(ui.run.status)) && chatTask?.control !== 'paused';
  if (assistant && message.status === 'streaming' &&
      (!ui.run || (!closedRunStatuses.has(ui.run.status) && ui.run.status !== 'interrupted'))) article.dataset.turnPending = '';
  const metrics = message.metrics ?? ui.turnMetrics ?? chatTask?.metrics;
  const thinkingMs = message.thinkingMs ?? metrics?.thinkingMs ?? chatTask?.thinkingMs;
  const started = revoked ? undefined : chatTask?.reasoningStartedAt ?? message.reasoningStartedAt ?? ui.reasoningStartedAt;
  const summary = revoked ? undefined : live ? chatTask?.reasoningSummary ?? message.reasoningSummary : message.reasoningSummary ?? chatTask?.reasoningSummary;
  const media = new Map<string, StepMedia>();
  const unlinked: StepMedia[] = [];
  if (assistant && !revoked && !ui.previousAttempt && ui.run?.mode !== 'mission' && ui.media?.length) {
    const ids = new Set(recorded?.filter(item=>item.title === 'generate_asset').map(item=>item.id));
    for (const result of ui.media) {
      if (result.actionId && ids.has(result.actionId)) media.set(result.actionId,result);
      else if (!result.actionId || !live) unlinked.push(result);
    }
  }
  const executionRun = assistant && !revoked && currentRun?.mode === 'chat' ? currentRun : undefined;
  const progress = assistant && (!service || recorded?.length || executionRun?.operations?.length) && ui.run?.mode !== 'mission' ? modelActivity(ui, {
    summary, actions: recorded, attempts: observed?.attempts, media, runId: message.runId, taskId: chatTask?.id, executionRun,
    timeline: revoked ? undefined : chatTask?.timeline, finished: message.status === 'complete' || currentRun?.status === 'failed',
    messageStatus:message.status, observation:observed?.state,
    liveStatus: live && (started || hasPublicProgress(summary) || chatTask?.startedAt || recorded?.length || chatTask?.timeline?.length)
      ? progressLabel(ui.run, chatTask, recorded, english, !!answer.trim(), !!started, hasPublicProgress(summary)) : undefined,
  }) : undefined;
  const images = messageImages(message, ui);
  const body = ui.el('div', 'message-body message-content message-section');
  if (message.routingNotice === 'cloud-quota-local' || message.routingNotice === 'cloud-quota-alternative') {
    const notice = ui.el('p', 'fine-print', english ? 'Cloud quota limit reached. This turn was routed to the model shown above.' : 'Limite di quota cloud raggiunto. Per questo turno è stato scelto il modello indicato sopra.');
    notice.setAttribute('role', 'status');
    body.append(notice);
  }
  if (answer.trim()) {
    const content = renderMarkdown(ui.document, answer, images.inline, ui.links);
    body.append(assistant ? spaceWebLinks(content) : content);
  } else if (live && !progress) body.append(ui.el('p','',pendingText));
  if (hadLegacyToolBlocks) body.append(ui.el('p', 'fine-print', ui.t('Il modello ha restituito una chiamata in formato testuale.')));
  if (canCopy) addCodeCopy(body,ui);
  if (assistant && !revoked && currentRun?.guidance?.length) {
    const notes=ui.el('details','turn-trace work-guidance');
    notes.dataset.traceKey='work-guidance';
    notes.append(ui.el('summary','',(english?'Additional instructions':'Indicazioni aggiunte')+' · '+currentRun.guidance.length));
    for (const note of currentRun.guidance) notes.append(ui.el('p','progress-step',ui.time(note.createdAt)+' · '+note.text));
    activity.append(notes);
  }
  if (progress) activity.append(progress);
  // A legacy receipt without a provable action still belongs to this turn.
  // Never guess a step by matching the model, file name or list position.
  if (unlinked.length) {
    const panel = ui.el('details','turn-trace turn-media');
    panel.dataset.traceKey = 'media';
    panel.append(ui.el('summary','',(english ? 'Generated files' : 'File generati') + ' · ' + unlinked.length));
    for (const item of unlinked) panel.append(item.render());
    activity.append(panel);
  }
  const hasSteps = activity.childElementCount > 0;
  if (assistant) {
    const observed = message.webResearch;
    const requestedQuery = ui.run?.webQuery;
    const currentResearch = chatTask && requestedQuery && ui.run?.webResearch?.query === requestedQuery ? ui.run.webResearch : undefined;
    const research = observed && (!requestedQuery || observed.query === requestedQuery) ? observed : currentResearch;
    if (!revoked && !(hadLegacyToolBlocks && !research?.query) &&
        (ui.run?.mode !== 'mission' || !ui.run.webResearch || research?.query !== ui.run.webResearch.query)) {
      const groups = searchGroups(research, currentRun?.mode === 'chat' ? currentRun : undefined, ui.evidence);
      activity.append(...webSourceDetails(groups, ui));
    }
    if (!revoked && ui.run?.mode === 'chat' && ui.readEvidence && !ui.previousAttempt) {
      const access = {links:ui.links,previewFile:ui.previewFile,readEvidence:ui.readEvidence, openArtifact:ui.openArtifact,askAboutDiff:ui.askAboutDiff,targetName:ui.targetName};
      const files = fileActivity(ui.run, ui.evidence ?? [], access, ui);
      if (files) activity.append(files);
    }
  }
  if (failed) {
    const capacity = ui.run?.errorCode === 'MODEL_CAPACITY' || /model is currently experiencing high demand/i.test(ui.run?.error ?? '');
    const modelWaitEnded = isAdmissionContention(ui.run?.errorCode);
    const searchFailed = ui.run?.errorCode?.startsWith('WEB_SEARCH_') || ui.run?.errorCode === 'WEB_SOURCE_NOT_OBSERVED';
    const terminalFailed = ui.run?.errorCode?.startsWith('TERMINAL_');
    const formatFailed = ui.run?.errorCode === 'TOOL_FORMAT' || ui.run?.errorCode === 'ACTION_ARGUMENTS_INVALID';
    const partial = ui.run?.errorCode === 'WORKSPACE_ACTION_PARTIAL';
    const limit = reachedChatLimit(ui.run);
    const context = ui.run && contextLimitNotice(ui.run, english);
    const notice = ui.el('div', 'chat-failure');
    const stopped = ui.run?.errorCode === 'COMMAND_STOPPED';
    const unconfirmed = ui.run?.errorCode === 'EXECUTION_UNCERTAIN' &&
      ui.run.operations?.some(item => item.kind === 'command' && item.state === 'uncertain');
    const title = context ? context.title
      : stopped ? (english ? 'Command stopped' : 'Comando interrotto')
      : partial ? (english ? 'Partial delivery' : 'Consegna parziale')
      : ui.run?.errorCode === 'QUOTA' || ui.run?.errorCode === 'QUOTA_RESERVE' ? (english ? 'Model quota limit reached' : 'Limite di quota del modello raggiunto')
      : limit ? (english ? 'Turn limit reached' : 'Limite del turno raggiunto')
      : antigravityVerification ? (english ? 'Google account verification required' : 'Google richiede la verifica dell’account')
      : ui.run?.errorCode === 'MODEL_STREAM_INCOMPLETE' ? (english ? 'Incomplete model response' : 'Risposta incompleta del modello')
      : ui.run?.errorCode === 'MODEL_IDLE_TIMEOUT' ? (english ? 'No recent model updates' : 'Nessun aggiornamento recente dal modello')
      : ui.run?.errorCode === 'OUTPUT_LIMIT' ? (english ? 'Output limit reached' : 'Limite di generazione raggiunto')
      : searchFailed ? (english ? 'Web search failed' : 'Ricerca web non riuscita')
      : ui.run?.errorCode === 'WORKSPACE_NOT_INSPECTED' ? (english ? 'Workspace inspection incomplete' : 'Consultazione della cartella incompleta')
      : terminalFailed ? (english ? 'Terminal command failed' : 'Comando da terminale non riuscito')
      : formatFailed ? (english ? 'Invalid response format' : 'Formato della risposta non valido')
      : modelWaitEnded ? (english ? 'Model wait ended' : 'Attesa del modello interrotta')
      : capacity ? ui.t('Il modello è temporaneamente saturo') : ui.t('La risposta si è interrotta');
    const description = context ? context.description
      : unconfirmed
      ? (english ? 'The machine did not confirm the command outcome. YED1Z will keep the affected workspace protected from repeat execution.'
        : 'La macchina non ha confermato l’esito del comando. YED1Z protegge la cartella da nuove esecuzioni.')
      : stopped && english ? 'The server confirmed that the process stopped. Only partial results are available.'
      : ui.resumeTurn && ui.run && !ui.run.error ? resumeHint(ui.run, english, ui.resumeTurn === 'editor')
      : partial && answer.trim() ? (english ? 'Review applied changes and request only what is missing.' : 'Verifica i cambiamenti applicati e richiedi solo quelli mancanti.')
      : antigravityVerification
      ? ui.verifyAccount
        ? (english ? 'Check what Google requires for the account used in this turn.' : 'Controlla quale verifica Google richiede per l’account usato in questo turno.')
        : (english ? 'Open the official Antigravity client with this account and complete the verification Google shows.' : 'Apri il client ufficiale Antigravity con questo account e completa la verifica mostrata da Google.')
      : ui.run?.errorCode === 'EXTERNAL_BUSY' ? (english ? 'The engine was busy when the wait ended.' : 'Il motore era occupato al termine dell’attesa.')
      : capacity ? ui.t('Puoi attendere qualche minuto o scegliere un altro modello.')
      : ui.run?.status === 'interrupted' && !ui.run.error ? (english ? 'Review the recorded activity before continuing.' : 'Controlla le attività registrate prima di continuare.')
      : ui.t(ui.run?.error || 'Puoi recuperare la domanda e riprovare.');
    notice.append(ui.el('strong', '', title), ui.el('p', '', description));
    if (ui.resumeTurn && ui.run?.error) {
      notice.append(ui.el('p','',resumeHint(ui.run, english, ui.resumeTurn === 'editor')));
    }
    const next = ui.el('div', 'row chat-failure-actions');
    if (antigravityVerification && ui.verifyAccount) {
      next.append(ui.button(english ? 'Complete Google verification' : 'Completa verifica Google', ui.verifyAccount, {className:'button small primary',icon:'login'}));
    } else if (antigravityVerification) {
      const link = ui.el('a', 'button small subtle', english ? 'Open Antigravity' : 'Apri Antigravity');
      link.href = 'https://antigravity.google.com/';
      link.target = '_blank'; link.rel = 'noopener noreferrer';
      next.append(link);
    }
    if (ui.resumeTurn) {
      if (ui.resumeTurn !== 'editor') {
        next.append(resumeButton(ui,english,ui.resumeTurn));
        if (ui.resumeWithModel) next.append(resumeWithModelButton(ui,english,ui.resumeWithModel));
      }
    } else if (ui.recover && limit) {
      next.append(ui.button(english ? 'Draft a continuation' : 'Prepara continuazione',ui.recover,{className:'button small',icon:'edit'}));
    } else if (ui.recover && !partial) {
      next.append(ui.button(ui.t(recoverInComposer(ui.run?.errorCode) ? 'Recupera domanda' : 'Scegli modello e recupera domanda'),
        ui.recover, {className:'button small',icon:terminalFailed ? 'terminal' : formatFailed || incompleteGeneration(ui.run?.errorCode) ? 'edit' : recoverInComposer(ui.run?.errorCode) ? 'search' : 'chip'}));
    }
    if (next.childElementCount) notice.append(next);
    activity.append(notice);
  }
  if (assistant && ui.privateTurn && !revoked && message.interruptions) {
    for (const [index, fragment] of message.interruptions.entries()) {
      if (!fragment.text.trim()) continue;
      const partial = ui.el('details', 'turn-trace message-section partial-answer');
      partial.dataset.traceKey = 'interruption-' + index + '-' + fragment.at;
      const count = fragment.afterActions;
      const title = english
        ? 'Partial reply' + (count ? ' after ' + count + (count === 1 ? ' action' : ' actions') : '')
        : 'Risposta parziale' + (count ? ' dopo ' + count + (count === 1 ? ' azione' : ' azioni') : '');
      const body = ui.el('div', 'partial-answer-text');
      body.append(spaceWebLinks(renderMarkdown(ui.document, fragment.text, undefined, ui.links)));
      partial.append(ui.el('summary', '', title + ' · ' + ui.time(fragment.at)), body);
      activity.append(partial);
    }
  }
  if (observed || ui.loadActivity || hasSteps || failed || message.status === 'error' || message.status === 'cancelled') {
    const heading = ui.el('div', 'message-operation-summary');
    if (observed) heading.dataset.state = observed.state;
    if (observed?.tone) heading.dataset.tone = observed.tone;
    const description = ui.el('div', 'operation-summary-copy record-fields');
    description.append(ui.el('strong', 'operation-summary-label', activityLabel));
    if (observed?.text && !(progress && live && !observed.hasActivity)) {
      const status = ui.el('span', 'operation-summary-status', observed.text);
      status.setAttribute('role', 'status');
      description.append(status);
    }
    if (message.status === 'error' || message.status === 'cancelled') {
      description.append(ui.pill(message.status, message.status === 'error' ? ui.t('Risposta incompleta') : ui.t('Risposta interrotta')));
    }
    const delivery = currentRun && !revoked ? deliveryLabel(currentRun,english) : undefined;
    if (delivery) {
      description.append(ui.el('strong','work-verdict',delivery));
      if (currentRun?.delivery?.status==='partial' || currentRun?.delivery?.status==='blocked') heading.dataset.tone='warning';
    }
    heading.append(description);
    if ((live || delivery) && currentRun && !revoked && ui.workStatus)
      heading.append(ui.button(english ? 'Status' : 'Stato',()=>ui.workStatus!(currentRun),
        {className:'message-footer-action operation-summary-details work-status',icon:'activity'}));
    if (observed?.successLabel) {
      const success = ui.el('span', 'activity-successes');
      success.append(ui.icon('check'), ui.el('span', '', observed.successLabel));
      heading.append(success);
    }
    if (observed?.attempts.size && progress?.matches('details')) {
      heading.append(failureFilter(ui,progress as HTMLDetailsElement,observed));
    }
    const run = ui.run;
    if (ui.loadActivity) {
      heading.append(ui.button(english ? 'Load activity' : 'Carica attività', ui.loadActivity,
        { className: 'message-footer-action operation-summary-details load-turn-activity', icon: 'activity' }));
    } else if (observed?.hasActivity && run && !activity.querySelector('.message-tool-activity') && !activity.querySelector(':scope > .turn-files, :scope > .message-web-sources')) {
      heading.append(ui.button(english ? 'Details' : 'Dettagli', () => ui.openRun(run),
        { className: 'message-footer-action operation-summary-details', icon: 'activity' }));
    }
    // Keep the outcome visible even when the reader closes every disclosure.
    if (observed || ui.loadActivity || delivery || failed || live || message.status === 'error' || message.status === 'cancelled') activity.append(heading);
  }
  if (activity.childElementCount) {
    for (const section of activity.children) section.classList.add('message-section');
    addTurnCollapse(ui, activity);
    article.append(activity);
  }
  if (body.childElementCount) article.append(body);
  if (message.attachmentIds?.length) {
    const attachments = ui.el('section', 'message-attachments message-section');
    const title = english ? 'Attachments' : 'Allegati';
    attachments.setAttribute('aria-label', title);
    const files = ui.el('div', 'response-metrics');
    for (const id of new Set(message.attachmentIds)) {
      if (images.has(id)) continue;
      const artifact = ui.artifacts.find(item => item.id === id);
      if (!artifact) { files.append(ui.el('span', 'fine-print', ui.t('File non più disponibile'))); continue; }
      const chip = ui.el('span','attachment-chip');
      const open = ui.openAttachment ? attachmentButton(artifact,ui,ui.openAttachment) :
        ui.button(artifact.name,()=>ui.openArtifact(id),{icon:'file'});
      open.classList.add('context-chip');
      chip.append(open,ui.button('',()=>ui.downloadArtifact(artifact),{
        className:'icon-button attachment-download',icon:'download',title:ui.t`Scarica ${artifact.name}`
      }));
      files.append(chip);
    }
    const gallery = images.gallery();
    if (gallery) attachments.append(gallery);
    if (files.childElementCount) attachments.append(ui.el('h3', 'message-section-title', title), files);
    if (attachments.childElementCount) article.append(attachments);
  }
  const footer = messageFooter(message, ui, thinkingMs === undefined ? metrics
    : {source:'provider', ...metrics, thinkingMs});
  if (footer) article.append(footer);
  return article;
}

function messageFooter(message: ChatMessage, ui: MessageViewContext, metrics?: ChatMessage['metrics']): HTMLElement | undefined {
  const mission = message.runId && ui.run?.mode === 'mission' ? ui.run : undefined;
  if (!ui.share && !mission && !metrics && !ui.turnContext && !ui.manageRun) return;
  const footer = ui.el('footer', 'message-footer');
  const actions = ui.el('div', 'message-footer-actions');
  footer.append(actions);
  if (ui.share) actions.append(ui.button(ui.t('Condividi'), ui.share, {
    className: 'message-footer-action message-share', title: ui.t('Condividi nella discussione'), icon: 'share',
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
    panel.append(collapseButton(ui, button));
    actions.append(button);
    footer.append(panel);
  }
  return footer;
}

type ActivityControls = Pick<MessageViewContext, 'document'|'el'|'button'|'t'|'time'|'pill'|'readEvidence'|'openArtifact'|'targetName'|'copyText'>;

/** Keep waiting, tool use and response streaming distinct from a reasoning signal. */
function progressLabel(run: Run | undefined, task: Run['tasks'][number] | undefined, actions: ChatMessage['actions'], en: boolean, writing: boolean, reasoning: boolean, summary: boolean): string {
  const operations = run?.operations?.filter(op => op.taskId === task?.id);
  if (operations?.some(op => op.state === 'awaiting_approval')) return en ? 'Awaiting approval' : 'In attesa di approvazione';
  if (run?.phase === 'Ricerca sul web' || actions?.some(a => a.title === 'web_search' && a.status === 'running'))
    return en ? 'Searching the web' : 'Ricerca sul web';
  if (run?.phase === 'Lettura del terminale' || run?.phase === 'Esecuzione comando') return en ? 'Running in the terminal' : 'Esecuzione nel terminale';
  if (operations?.some(op => op.state === 'running' || op.state === 'dispatched') ||
      actions?.some(a => a.status === 'running' || a.status === 'inProgress'))
    return en ? 'Using tools' : 'Uso degli strumenti';
  if (task?.status === 'queued') return en ? 'Waiting for model' : 'In attesa del modello';
  if (writing) return en ? 'Writing reply' : 'Scrittura della risposta';
  if (summary || actions?.length) return en ? 'Model processing' : 'Elaborazione del modello';
  if (reasoning) return en ? 'Reasoning' : 'Ragionamento in corso';
  return en ? 'Preparing reply' : 'Preparazione della risposta';
}

/** One live activity record per mission, including the interval before its first reply. */
export function missionActivity(run: Run, evidence: readonly Evidence[], ui: ActivityControls & TraceAccess, reasoningStarts: ReadonlyMap<string,string>): HTMLElement {
  const en = ui.document.documentElement.lang === 'en';
  const section = ui.el('section','mission-turn-activity');
  section.dataset.activityRunId = run.id;
  if (!closedRunStatuses.has(run.status) && run.status !== 'interrupted') section.dataset.turnPending = '';
  section.setAttribute('aria-label',en ? 'Mission activity' : 'Attività della missione');
  const heading = ui.el('div','mission-turn-heading');
  heading.append(ui.el('strong','',en ? 'Mission activity' : 'Attività della missione'), ui.el('span','',run.phase));
  section.append(heading);
  if (run.errorCode === 'WORKSPACE_READ_REVOKED') return section;
  for (const task of run.tasks) {
    const started = task.reasoningStartedAt ?? reasoningStarts.get(task.id);
    const live = activeRunStatuses.has(run.status) && task.status === 'running' && task.control !== 'paused';
    const actions = withReconciliations(task.actions, run, undefined, task.id);
    const panel = modelActivity(ui, {runId: run.id, taskId: task.id, summary: task.reasoningSummary, taskLabel: task.label, actions,
      timeline:task.timeline, finished:closedRunStatuses.has(run.status),
      executionRun: run,
      liveStatus: live && (started || hasPublicProgress(task.reasoningSummary) || task.startedAt || task.actions?.length || task.timeline?.length)
        ? progressLabel(run, task, actions, en, !!task.output, !!started, hasPublicProgress(task.reasoningSummary)) : undefined});
    if (panel) {
      panel.dataset.traceKey = 'summary-' + task.id;
      section.append(panel);
    }
  }
  const groups = searchGroups(run.webResearch?.query === run.webQuery ? run.webResearch : undefined,run,evidence);
  section.append(...webSourceDetails(groups,ui));
  if (run.operations?.length) {
    const unassigned = modelActivity(ui, {runId:run.id, executionRun:run, taskLabel:en ? 'Other operations' : 'Altre operazioni'});
    if (unassigned) section.append(unassigned);
  }
  const files = fileActivity(run,evidence,ui,ui);
  if (files) section.append(files);
  addTurnCollapse(ui, section);
  return section;
}

type ContentControls = Pick<MessageViewContext,'document'|'el'|'button'|'copyText'>;

function addCodeCopy(body: HTMLElement, ui: ContentControls) {
  const english = ui.document.documentElement.lang === 'en';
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

type ResearchControls = ContentControls & Pick<MessageViewContext,'t'|'time'>;

function webSourceDetails(groups: ReturnType<typeof searchGroups>, ui: ResearchControls): HTMLElement[] {
  const visible = groups.filter(({research}) => isNativeWebProvider(research.provider) || research.summary?.trim() ||
    research.sources.some(source => publicWebUrl(source.url)));
  return visible.map(({key,research},index) => {
    const panel = webSourcePanel(research,ui,index+1,visible.length);
    panel.dataset.traceKey = 'web-sources-' + key;
    return panel;
  });
}

function webSourcePanel(research: WebResearch, ui: ResearchControls, position: number, total: number) {
  const en = ui.document.documentElement.lang === 'en';
  const textBlock = (text: string, className = '') => {
    const block = ui.el('div', ('web-result-text ' + className).trim());
    block.append(spaceWebLinks(renderWebMarkdown(ui.document, text)));
    addCodeCopy(block,ui);
    return block;
  };
  const list = ui.el('ol','web-source-list');
  for (const source of research.sources) {
    const url = publicWebUrl(source.url);
    if (!url) continue;
    const item = ui.el('li'), link = ui.el('a', '', source.title || url.hostname);
    link.href = url.href; link.target = '_blank'; link.rel = 'noopener noreferrer';
    const method = source.document?.method === 'pdf' ? 'PDF' : source.document?.method === 'javascript' ? 'JavaScript' : undefined;
    const origin = source.retrieval === 'page' ? url.hostname + ' · ' + ui.t('Pagina consultata') + (method ? ' · '+method : '')
      + (source.document?.settled === false ? ' · '+ui.t('Pagina ancora in caricamento') : '') : url.hostname;
    item.append(link, ' ', ui.el('small', 'web-source-origin', origin));
    if (source.excerpt?.trim()) item.append(textBlock(source.excerpt,'web-source-excerpt'));
    list.append(item);
  }
  const panel = ui.el('details', 'turn-trace message-web-sources');
  const summary = ui.el('summary');
  const count = list.childElementCount;
  const unit = en ? count === 1 ? 'source' : 'sources' : count === 1 ? 'fonte' : 'fonti';
  const label = total > 1 ? (en ? `Search ${position} of ${total}` : `Ricerca ${position} di ${total}`)
    : en ? 'Web search results' : 'Risultati della ricerca web';
  const overview = ui.el('span','web-source-overview');
  overview.append(ui.el('span','web-source-title',label));
  appendField(overview, ui.el('span','web-source-count',`${count} ${unit}`));
  appendField(overview, ui.el('span','web-source-provider',research.provider === 'Documentation' ? ui.t('Documentazione ufficiale') : research.provider));
  const observed = ui.el('time', 'web-source-time', ui.time(research.observedAt));
  observed.dateTime = research.observedAt;
  summary.append(overview, ' ', observed);
  panel.append(summary);
  if (research.query?.trim()) {
    const box = ui.el('div', 'web-source-query-box');
    const query = ui.el('span', 'web-source-query', research.query);
    query.dir = 'auto';
    box.append(ui.el('span','web-results-label',en ? 'Query' : 'Testo della ricerca'), query);
    panel.append(box);
  }
  if (research.summary?.trim()) {
    const report = ui.el('div','web-provider-summary');
    report.append(ui.el('div','web-results-label',ui.t('Sintesi della ricerca del provider')), textBlock(research.summary));
    panel.append(report);
  }
  if (list.childElementCount) {
    list.setAttribute('aria-label',ui.t('Fonti web'));
    panel.append(ui.el('div','web-results-label',ui.t('Fonti web')));
    panel.append(list);
  } else panel.append(ui.el('p','web-source-excerpt',ui.t('Il provider ha completato la ricerca senza restituire collegamenti.')));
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
  const { measuredCalls, totalCalls } = metrics;
  const partial = measuredCalls !== undefined && totalCalls !== undefined && measuredCalls > 0 && measuredCalls < totalCalls;
  if (measuredCalls !== undefined && totalCalls !== undefined) {
    const coverage = ui.el('span', 'stat-chip usage-coverage', ui.t('Chiamate misurate') + ' ');
    coverage.append(ui.el('b', '', ui.formatNumber(measuredCalls) + '/' + ui.formatNumber(totalCalls)));
    values.append(coverage);
  }
  if (measuredCalls === 0 || (measuredCalls === undefined && metrics.durationMs !== undefined &&
      metrics.inputTokens === undefined && metrics.outputTokens === undefined && metrics.totalTokens === undefined)) {
    values.append(ui.el('span', 'stat-chip', ui.t('Conteggio dei token non disponibile')));
  }
  add('Input', metrics.inputTokens, ' token', 0);
  add('Output', metrics.outputTokens, ' token', 0);
  add(partial ? ui.t('Totale parziale') : ui.t('totale'), metrics.totalTokens ?? (metrics.inputTokens === undefined || metrics.outputTokens === undefined ? undefined : metrics.inputTokens + metrics.outputTokens), ' token', 0);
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
