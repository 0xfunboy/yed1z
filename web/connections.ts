import { providerAccessNotice } from './provider-access.ts';
import { translator } from './language.ts';
import type { Account, Bootstrap, ModelRoute, Provider } from '../src/contracts.ts';
import type { ConnectionResult as ConnectResult, ConnectionDetection } from '../src/connection-types.ts';
import type { ClientApi } from './api.ts';
import { readinessElement } from './readiness.ts';
import { prepareSelectLabel } from './ui/select.ts';
import type { RouteReadiness } from '../src/connection-types.ts';
import { inferenceServers } from './catalog-source.ts';
import { serverNames, serversByName } from '../src/shared/server-groups.ts';

interface WizardOptions {
  body: HTMLElement; dialog: HTMLDialogElement; api: ClientApi; data: Bootstrap; existing?: Provider; existingAccount?: Account; initialPreset?: 'anthropic' | 'claude-cli';
  connected(result: ConnectResult, selectedRoute?: string): Promise<void>;
  canUse(model: ModelRoute, provider: Provider): boolean;
  openClaudeSubscription?(): void;
  login(accountId: string, fallback?: { command?: string; docsUrl?: string }): Promise<void>;
}

function nativeConnectionKind(provider: Provider): 'codex' | 'antigravity' | undefined {
  if (provider.kind === 'codex' || provider.kind === 'antigravity') return provider.kind;
}

export function connectionLabel(provider: Pick<Provider, 'kind' | 'label'>): string {
  if (provider.kind === 'claude-cli' && /^Claude Code CLI$/iu.test(provider.label.trim())) return 'Claude Code';
  if (provider.kind !== 'codex' && provider.kind !== 'antigravity') return provider.label;
  if (provider.label.trim().toLowerCase() !== `${provider.kind} ufficiale`) return provider.label;
  return provider.kind === 'codex' ? 'Codex' : 'Antigravity';
}

export function connectionInventory(data: Pick<Bootstrap, 'providers' | 'accounts'>) {
  const entries = data.providers.map(provider => ({
    provider, accounts: data.accounts.filter(account => account.providerId === provider.id),
  }));
  const connectedKinds = new Set(entries.filter(entry => entry.accounts.length).map(entry => nativeConnectionKind(entry.provider)));
  return entries.filter(({ provider, accounts }) => {
    if (provider.claudeSubscription) return accounts.length > 0;
    const kind = nativeConnectionKind(provider);
    // Keep an unlinked native provider available until another instance has an account.
    return !kind || accounts.length > 0 || !connectedKinds.has(kind);
  });
}

export function canEditInferenceAccount(data: Bootstrap | undefined, account: Account | undefined, provider: Provider | undefined): boolean {
  if (!data || !account || !provider || data.user.role === 'viewer') return false;
  return data.modelManagement?.editableAccountIds.includes(account.id) ?? (account.ownerId === data.user.id &&
    (!nativeConnectionKind(provider) && !provider.claudeSubscription || ['admin', 'operator'].includes(data.user.role)));
}

export function mountConnectionWizard(options: WizardOptions): void {
  const { body, dialog, api, data } = options, document = body.ownerDocument;
  const t = translator(document);
  const english = document.documentElement.lang === 'en';
  const names = serverNames(data, document.documentElement.lang);
  const servers = inferenceServers(data, document.documentElement.lang);
  const presets = [
    { id: 'codex', label: 'Codex CLI', detail: t('Accedi con il tuo account'), mark: '>_', url: '' },
    { id: 'antigravity', label: 'Antigravity CLI', detail: t('Collega la CLI ufficiale'), mark: 'A', url: '' },
    { id: 'claude-cli', label: 'Claude Code', detail: english ? 'Subscription or Console' : 'Abbonamento o Console', mark: 'CL', url: '' },
    { id: 'openai', label: 'OpenAI API', detail: t('Basta la tua API key'), mark: 'OAI', url: 'https://api.openai.com/v1' },
    { id: 'gemini', label: 'Gemini API', detail: t('Basta la tua API key'), mark: '✦', url: 'https://generativelanguage.googleapis.com/v1beta' },
    { id: 'anthropic', label: 'Claude API', detail: t('Chiave Claude Console'), mark: 'CL', url: 'https://api.anthropic.com/v1' },
    { id: 'ollama', label: 'Ollama', detail: t('Modelli sulla tua rete'), mark: 'OL', url: 'http://127.0.0.1:11434' },
    { id: 'lmstudio', label: 'LM Studio', detail: t('Modelli sulla tua rete'), mark: 'LM', url: 'http://127.0.0.1:1234/v1' },
    { id: 'gemrouter', label: 'GemRouter', detail: t('Un altro fornitore di inferenza'), mark: 'GR', url: '' },
    { id: 'custom', label: data.cliAndLocalOnly ? (english ? 'Other local server' : 'Altro server locale') : t('Altro endpoint'), detail: t('API compatibile OpenAI'), mark: 'API', url: '' },
  ].filter(preset => data.includedUsageOnly ? ['codex', 'antigravity'].includes(preset.id) :
    !data.cliAndLocalOnly || ['codex', 'claude-cli', 'antigravity', 'ollama', 'lmstudio', 'custom'].includes(preset.id));
  const message = (error: unknown) => error instanceof Error ? error.message : t('Collegamento non riuscito.');
  const operator = ['admin', 'operator'].includes(data.user.role);
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag); node.className = className; if (text !== undefined) node.textContent = text; return node;
  };
  const input = (type: string, placeholder = '') => { const node = element('input'); node.type = type; node.placeholder = placeholder; return node; };
  const field = (label: string, control: HTMLElement, help?: string) => {
    const wrapper = element('label', 'form-field'); wrapper.append(element('span', 'field-label', label), control);
    if (help) wrapper.append(element('span', 'fine-print', help)); return wrapper;
  };
  const form = element('form', 'connection-wizard'); body.append(form);
  const choice = element('select', 'provider-select'); choice.setAttribute('aria-label', t('Servizio da collegare'));
  prepareSelectLabel(choice);
  const configured = connectionInventory(data).filter(({ provider }) => !provider.claudeSubscription && (operator || !nativeConnectionKind(provider)));
  for (const { provider } of configured) {
    const option = element('option', '', t`${servers.displayLabel(connectionLabel(provider), provider)} · altro account`); option.value = `existing:${provider.id}`; choice.append(option);
  }
  if (operator) for (const preset of presets) { const option = element('option', '', preset.label); option.value = preset.id; choice.append(option); }
  const choices = element('div', 'provider-tiles'); choices.setAttribute('aria-label', t('Scegli il provider'));
  const personalClaude = data.includedUsageOnly ? options.openClaudeSubscription : undefined;
  const managedClaude = operator && data.accounts.some(account => (account.ownerId === data.user.id || account.teamSubscription) && !account.removedAt &&
    data.providers.some(provider => provider.id === account.providerId && provider.claudeSubscription));
  const tiles = operator ? [...presets] : [];
  if (personalClaude) tiles.push({ id: 'claude-subscription', label: 'Claude Code',
    detail: managedClaude ? (english ? 'Open the model catalogue' : 'Apri il catalogo dei modelli')
      : (english ? 'Open the official Claude session' : 'Apri la sessione ufficiale Claude'), mark: 'CL', url: '' });
  for (const preset of tiles) {
    const button = element('button', 'provider-tile'); button.type = 'button'; button.dataset.preset = preset.id;
    const copy = element('span'); copy.append(element('strong', '', preset.label), element('small', '', preset.detail));
    button.append(element('span', 'provider-mark', preset.mark), copy);
    if (preset.id === 'claude-subscription') {
      button.addEventListener('click', () => { dialog.close(); personalClaude?.(); });
    } else {
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => { choice.value = preset.id; apply(); });
    }
    choices.append(button);
  }
  choice.value = options.existing ? `existing:${options.existing.id}` : operator ? options.initialPreset ?? 'codex' : choice.options[0]?.value ?? '';
  const selected = element('div', 'connect-selected');
  const existingChoices = element('details', 'advanced existing-connections');
  existingChoices.append(element('summary', '', t('Usa una connessione già configurata')), field(t('Connessione'), choice));
  if (!configured.length && operator) existingChoices.hidden = true;
  form.append(element('p', 'wizard-step', t('Scegli la connessione')), choices, existingChoices, selected);
  const detection = element('div', 'connection-detection');
  const detect = element('button', 'button subtle full', t('Rileva servizi locali e configurati')); detect.type = 'button';
  const detected = element('div', 'detected-services'); detected.setAttribute('aria-live', 'polite');
  if (operator) { detection.append(detect, detected); selected.before(detection); }
  const url = input('url', 'http://macchina:porta/v1'); url.setAttribute('aria-label', t('Indirizzo del servizio'));
  const urlField = field(t('Indirizzo del servizio'), url, t('Raggiungibile dal coordinator, anche quando usi VS Code.'));
  const secret = input('password', t('Incolla la API key')); secret.autocomplete = 'off'; secret.setAttribute('aria-label', 'API key');
  const requestSecret = input('checkbox'); requestSecret.checked = api.native;
  const secretField = api.native ? field('API key', requestSecret, t('Richiedi la chiave nella finestra protetta di VS Code.')) : field(t('API key, se richiesta'), secret, t('Salvata in forma cifrata sul coordinator.'));
  const accountLabel = input('text', t('Personale, Lavoro, Account 2…')); accountLabel.maxLength = 80;
  const quotaDomain = input('text', t('Es. Team API')); quotaDomain.maxLength = 120;
  const providerLabel = input('text'); providerLabel.maxLength = 120;
  const modelIds = input('text', t('modello-a, modello-b'));
  const shared = input('checkbox');
  const advanced = element('details', 'advanced connect-advanced'); advanced.append(element('summary', '', t('Personalizza nome, modelli e risorse')));
  const accountField = field(t('Nome account facoltativo'), accountLabel, t('Se lo lasci vuoto viene creato un nome automatico.'));
  advanced.append(field(t('Nome connessione'), providerLabel), field(t('ID modelli manuali, facoltativi'), modelIds, t('Solo per servizi senza discovery. Gli ID restano dichiarati e non verificati.')));
  if (operator) advanced.append(field(t('Dominio quota condiviso'), quotaDomain, t('Usa lo stesso nome solo per credenziali con quota condivisa confermata dal provider.')));
  const nodeChecks = element('div', 'resource-checkboxes');
  const groupChecks = element('div', 'resource-checkboxes');
  const nodes = serversByName(data.nodes.map(node => ({id:node.id,label:names.node(node.id) ?? node.label})), document.documentElement.lang);
  for (const node of nodes) { const check = input('checkbox'); check.value = node.id; nodeChecks.append(field(node.label, check)); }
  for (const group of data.resourceGroups) { const check = input('checkbox'); check.value = group.id; groupChecks.append(field(group.label, check)); }
  if (operator) advanced.append(field(t('Account condiviso con gli utenti autorizzati'), shared), element('p', 'fine-print', t('Nodi di inferenza')), nodeChecks, element('p', 'fine-print', t('Risorse esclusive da prenotare')), groupChecks);
  const error = element('p', 'form-error'); error.hidden = true; error.setAttribute('role', 'alert');
  const progress = element('div', 'connection-progress'); progress.hidden = true; progress.setAttribute('role', 'status');
  const resultPanel = element('section', 'connection-result'); resultPanel.hidden = true; resultPanel.setAttribute('aria-live', 'polite');
  const submit = element('button', 'button primary full', t('Continua')); submit.type = 'submit';
  form.append(accountField, urlField, secretField, advanced, progress, resultPanel, error, submit);
  let requestId = newId(), accountId: string | undefined, providerId: string | undefined, pending = false, detecting = false, generation = 0, nodesChanged = false, groupsChanged = false, domainChanged = false;
  const current = (attempt: number) => dialog.isConnected && dialog.open && generation === attempt;
  dialog.addEventListener('close', () => { generation++; });
  nodeChecks.addEventListener('change', () => { nodesChanged = true; });
  groupChecks.addEventListener('change', () => { groupsChanged = true; });
  quotaDomain.addEventListener('input', () => { domainChanged = true; });
  function apply(): void {
    submit.hidden = false;
    if (pending) return;
    generation++; nodesChanged = false; groupsChanged = false; domainChanged = false;
    detected.replaceChildren();
    const existing = data.providers.find(provider => choice.value === `existing:${provider.id}`);
    const preset = presets.find(preset => preset.id === choice.value);
    const kind = existing?.kind ?? choice.value, native = ['codex', 'antigravity'].includes(kind), claude = kind === 'claude-cli';
    const repairing = existing && existing.id === options.existingAccount?.providerId ? options.existingAccount : undefined;
    requestId = newId(); accountId = repairing?.id; providerId = existing?.id; secret.value = ''; resultPanel.hidden = true; error.hidden = true;
    for (const tile of choices.querySelectorAll<HTMLButtonElement>('[aria-pressed][data-preset]')) { const active = tile.dataset.preset === choice.value; tile.classList.toggle('selected', active); tile.setAttribute('aria-pressed', String(active)); }
    const label = existing ? connectionLabel(existing) : preset?.label ?? t('Scegli un servizio');
    selected.replaceChildren(element('strong', '', repairing ? `${label} · ${repairing.label}` : label), element('p', '', kind === 'codex' ? t('Usa il login ufficiale. Non servono URL o API key.') : kind === 'antigravity' ? t('Verifichiamo la CLI e il profilo sul coordinator. Se serve il login, qui troverai il comando ufficiale.') : repairing ? t('Puoi verificare la chiave salvata o inserirne una nuova per questo account.') : t('Il coordinator verifica la connessione e legge il catalogo.')));
    const accessNote = providerAccessNotice(document, { kind: kind === 'antigravity' ? 'antigravity' : kind === 'codex' ? 'codex' : 'openai-compatible' }, repairing, data.includedUsageOnly);
    if (native && data.teamCloudSubscriptions) selected.append(element('p','fine-print',english
      ? 'After sign-in, the team can use this account in direct chat.'
      : 'Dopo l’accesso, il team potrà usare questo account in chat diretta.'));
    else if (accessNote) selected.append(element('p','fine-print',english ? 'Personal chat · fixed account' : 'Chat personale · account fisso'));
    if (claude) {
      selected.querySelector('p')!.textContent = english ? 'Use a Console key for this connection. The subscription opens a separate Claude Code session.' : 'Usa una chiave Console per questa connessione. L’abbonamento apre una sessione Claude Code separata.';
      if (options.openClaudeSubscription) {
        const subscription = element('button', 'button subtle', english ? 'Open Claude Code' : 'Apri Claude Code');
        subscription.type = 'button';
        subscription.addEventListener('click', () => { dialog.close(); options.openClaudeSubscription?.(); });
        selected.append(subscription);
      }
      const guide = element('a', '', english ? 'Claude Code sign-in guide' : 'Guida all’accesso a Claude Code');
      guide.href = 'https://code.claude.com/docs/en/authentication'; guide.target = '_blank'; guide.rel = 'noopener noreferrer';
      selected.append(guide);
    }
    url.value = existing?.baseUrl ?? preset?.url ?? ''; url.required = !native && !claude && !existing; urlField.hidden = native || claude || !!existing || ['openai', 'gemini', 'anthropic'].includes(choice.value);
    secretField.hidden = native || data.includedUsageOnly === true; shared.disabled = native || claude || data.managedInferenceTeam === true; shared.checked = !native && !claude && repairing?.shared === true;
    if (api.native) requestSecret.checked = !repairing && !data.includedUsageOnly;
    nodeChecks.hidden = native || !!existing; groupChecks.hidden = native || !!existing;
    for (const check of nodeChecks.querySelectorAll<HTMLInputElement>('input')) check.checked = existing?.nodeIds.includes(check.value) ?? false;
    for (const check of groupChecks.querySelectorAll<HTMLInputElement>('input')) check.checked = existing?.resourceGroupIds.includes(check.value) ?? false;
    modelIds.closest('label')!.hidden = native; providerLabel.disabled = !!existing;
    providerLabel.value = existing?.label ?? preset?.label ?? '';
    accountLabel.value = repairing?.label ?? '';
    accountField.querySelector('.fine-print')!.textContent = kind === 'antigravity'
      ? (english ? 'Leave blank to use the name from your Google sign-in.' : 'Lascia vuoto per usare il nome suggerito dal login Google.')
      : t('Se lo lasci vuoto viene creato un nome automatico.');
    quotaDomain.value = repairing?.quotaDomain ?? ''; quotaDomain.closest('label')!.hidden = kind === 'antigravity';
    const fixedNative = native && !!options.existing;
    advanced.hidden = native || claude;
    choices.hidden = !!repairing || fixedNative; existingChoices.hidden = !!repairing || fixedNative || !configured.length && operator; detection.hidden = !!repairing || fixedNative;
    form.querySelector<HTMLElement>('.wizard-step')!.hidden = choices.hidden && existingChoices.hidden;
    if (native && !repairing) {
      selected.querySelector('p')!.textContent = english ? 'A separate local profile will open the official sign-in for this account.' : 'Un profilo separato avvierà l’accesso ufficiale per questo account.';
    }
    submit.textContent = repairing ? t('Verifica account') : kind === 'codex' ? t('Accedi con Codex') : kind === 'antigravity' ? t('Accedi con Google') : claude ? (english ? 'Connect with a Console key' : 'Collega con chiave Console') : t('Collega e trova modelli');
    submit.disabled = !choice.value;
  }
  choice.addEventListener('change', apply); apply();
  url.addEventListener('input', () => { if (pending) return; generation++; requestId = newId(); accountId = undefined; providerId = data.providers.find(provider => choice.value === `existing:${provider.id}`)?.id; resultPanel.hidden = true; });
  detect.addEventListener('click', () => {
    if (pending || detecting) return;
    detecting = true; const attempt = generation;
    detect.disabled = true; detected.replaceChildren(element('p', 'fine-print', t('Verifico gli indirizzi locali noti e le connessioni configurate dal coordinator…')));
    void api.request<ConnectionDetection>('POST', '/api/connections/detect', {}).then(result => {
      if (!current(attempt) || pending) return;
      detected.replaceChildren(element('p', 'fine-print', result.scope));
      for (const candidate of result.candidates.filter(candidate => candidate.status !== 'unavailable')) {
        const button = element('button', 'detected-service'); button.type = 'button';
        button.append(element('strong', '', candidate.label), element('span', '', candidate.message), element('small', '', candidate.baseUrl));
        button.addEventListener('click', () => { if (pending) return; choice.value = candidate.providerId && data.providers.some(provider => provider.id === candidate.providerId) ? `existing:${candidate.providerId}` : candidate.preset; apply(); url.value = candidate.baseUrl; selected.scrollIntoView?.({ block: 'nearest' }); }); detected.append(button);
      }
      if (!result.candidates.some(candidate => candidate.status !== 'unavailable')) detected.append(element('p', 'fine-print', t('Nessun servizio rilevato. Puoi inserire l’indirizzo del tuo nodo scegliendo un provider locale.')));
      const unavailable = result.candidates.filter(candidate => candidate.status === 'unavailable');
      if (unavailable.length) {
        const details = element('details', 'advanced'); details.append(element('summary', '', t('Servizi da verificare')));
        for (const candidate of unavailable) details.append(element('p', 'fine-print', `${candidate.label} · ${candidate.baseUrl} · ${candidate.message}`));
        detected.append(details);
      }
    }).catch(reason => { if (current(attempt) && !pending) detected.replaceChildren(element('p', 'fine-print', message(reason))); }).finally(() => { detecting = false; if (dialog.isConnected && dialog.open) detect.disabled = pending; });
  });
  async function showResult(result: ConnectResult): Promise<void> {
    accountId = result.account.id; providerId = result.provider.id;
    resultPanel.replaceChildren(); resultPanel.hidden = false;
    const success = result.status === 'ready' || result.status === 'standby';
    resultPanel.classList.toggle('success', success);
    const accessNotice = providerAccessNotice(document, result.provider, result.account);
    if (accessNotice) resultPanel.append(accessNotice);
    resultPanel.append(element('h3', '', success ? t`${result.models.length} modelli collegati` : t('Completa il collegamento')), element('p', '', result.message));
    for (const warning of result.warnings ?? []) resultPanel.append(element('p', 'fine-print', warning));
    if (result.status === 'login-required' && result.nextAction?.kind === 'login') {
      dialog.close(); await options.login(result.account.id, result.nextAction); return;
    }
    if (result.nextAction?.command) {
      const command = result.nextAction.command;
      const code = element('pre', 'connect-command', command); code.setAttribute('aria-label', t('Comando da eseguire con l’utente del servizio sul coordinator')); resultPanel.append(code);
      const copy = element('button', 'button small subtle', t('Copia comando')); copy.type = 'button';
      copy.addEventListener('click', async () => {
        try {
          if (api.copyText) await api.copyText(command);
          else await document.defaultView!.navigator.clipboard.writeText(command);
        } catch { const selection = document.getSelection(); const range = document.createRange(); range.selectNodeContents(code); selection?.removeAllRanges(); selection?.addRange(range); }
      });
      resultPanel.append(copy);
    }
    if (result.nextAction?.docsUrl) {
      try { const url = new URL(result.nextAction.docsUrl); if (url.protocol === 'https:' && !url.username && !url.password) { const link = element('a', 'text-button', t('Istruzioni ufficiali')); link.href = url.href; link.target = '_blank'; link.rel = 'noopener noreferrer'; resultPanel.append(link); } } catch { /* malformed link is not navigable */ }
    }
    if (result.models.length) {
      const list = element('div', 'connected-models');
      for (const model of result.models) {
        const button = element('button', 'connected-model'); button.type = 'button'; button.dataset.connectedModel = model.id;
        const usable = model.enabled && options.canUse(model, result.provider) && (success || result.status === 'unverified');
        button.disabled = !usable;
        button.append(element('span', '', model.label), element('small', '', !usable ? t('Non disponibile per questa chat') : result.status === 'unverified' ? t('Dichiarato · da verificare') : t('Usa nella conversazione')));
        button.addEventListener('click', () => { button.disabled = true; void options.connected(result, model.id).then(() => dialog.close()).catch(reason => { error.textContent = message(reason); error.hidden = false; button.disabled = false; }); }); list.append(button);
      }
      resultPanel.append(list);
      for (const readiness of (result.readiness ?? []).slice(0, 1)) {
        const details = readinessElement(document, readiness);
        const model = result.models.find(model => model.id === readiness.routeId);
        if (model && !['codex', 'antigravity', 'claude-cli'].includes(result.provider.kind) && model.enabled && options.canUse(model, result.provider)) {
          const verify = element('button', 'button small subtle', t`Prova ${model.label}`); verify.type = 'button';
          verify.title = t('Esegue una breve richiesta: può consumare quota o caricare il modello.');
          verify.addEventListener('click', () => {
            verify.disabled = true; verify.textContent = t('Attesa della prova…');
            void api.request<RouteReadiness>('POST', `/api/models/${encodeURIComponent(model.id)}/verify`, {}).then(checked => {
              if (dialog.isConnected) { details.replaceWith(readinessElement(document, checked)); verify.textContent = t('Prova completata'); }
            }).catch(reason => { error.textContent = message(reason); error.hidden = false; verify.textContent = t('Riprova risposta'); }).finally(() => { verify.disabled = false; });
          });
          resultPanel.append(details, verify, element('p', 'fine-print', t('La prova è facoltativa e usa la quota di questo account.')));
        } else resultPanel.append(details);
      }
      const done = element('button', 'button full', t('Fatto, torna al progetto')); done.type = 'button'; done.addEventListener('click', () => { done.disabled = true; void options.connected(result).then(() => dialog.close()).catch(reason => { error.textContent = message(reason); error.hidden = false; done.disabled = false; }); }); resultPanel.append(done);
    }
    submit.hidden = result.status === 'quarantined';
    submit.textContent = result.status === 'login-required' ? t('Verifica dopo l’accesso') : result.nextAction?.label ?? t('Verifica di nuovo');
    resultPanel.scrollIntoView?.({ block: 'nearest' });
  }
  form.addEventListener('submit', event => {
    event.preventDefault(); if (pending) return;
    pending = true; const attempt = generation;
    const controls = Array.from(form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('input, select, button')).map(control => ({ control, disabled: control.disabled }));
    for (const { control } of controls) control.disabled = true;
    error.hidden = true; progress.hidden = false;
    progress.textContent = ['codex', 'antigravity'].includes(choice.value) ? t('Controllo della CLI e dell’accesso in corso…') : t('Verifica della connessione e ricerca dei modelli…');
    for (const button of choices.querySelectorAll<HTMLButtonElement>('button')) button.disabled = true; choice.disabled = true;
    const existing = data.providers.find(provider => choice.value === `existing:${provider.id}`);
    const preset = existing ? existing.kind === 'openai-responses' ? 'openai' : ['openai-compatible', 'cluster'].includes(existing.kind) ? existing.tag === 'gemrouter' ? 'gemrouter' : 'custom' : existing.kind : choice.value;
    const native = ['codex', 'antigravity'].includes(preset);
    const payload: Record<string, unknown> = { preset, requestId, ...(providerId ? { providerId } : {}), ...(accountId ? { accountId } : {}), label: providerLabel.value.trim(), accountLabel: accountLabel.value.trim(), ...(!native ? { baseUrl: url.value.trim(), modelIds: modelIds.value.split(',').map(value => value.trim()).filter(Boolean) } : {}), shared: operator && !native && shared.checked };
    if (!accountId) payload.createAccount = true;
    if (operator && !nodeChecks.hidden && nodesChanged) payload.nodeIds = Array.from(nodeChecks.querySelectorAll<HTMLInputElement>('input:checked')).map(input => input.value);
    if (operator && !groupChecks.hidden && groupsChanged) payload.resourceGroupIds = Array.from(groupChecks.querySelectorAll<HTMLInputElement>('input:checked')).map(input => input.value);
    if (operator && (domainChanged || quotaDomain.value.trim())) payload.quotaDomain = quotaDomain.value.trim();
    if (!data.includedUsageOnly && !native && api.native && requestSecret.checked) payload.requestSecret = true;
    else if (!data.includedUsageOnly && !native && !api.native && secret.value) payload.secret = secret.value;
    secret.value = '';
    void api.request<ConnectResult>('POST', '/api/connections', payload).then(result => current(attempt) ? showResult(result) : undefined).catch(reason => { if (current(attempt)) { error.textContent = message(reason); error.hidden = false; } }).finally(() => { if (!current(attempt)) return; pending = false; for (const { control, disabled } of controls) control.disabled = disabled; detect.disabled = detecting; progress.hidden = true; });
  });
}

function newId(): string { return globalThis.crypto?.randomUUID?.() ?? `connect-${Date.now()}-${Math.random().toString(16).slice(2)}`; }
