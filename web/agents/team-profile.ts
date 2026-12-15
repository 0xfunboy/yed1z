import { DEFAULT_TOOL_ROUNDS, MAX_TOOL_ROUNDS } from '../../src/shared/turn-limits.ts';
import type { ModelRoute, Project } from '../../src/contracts.ts';
import type { RoleAuthority, RoleDefinition, TeamProfile } from '../../src/team-contracts.ts';
import { appendModelOptions } from '../model-option-groups.ts';
import type { modelDirectory } from '../catalog-source.ts';
import type { ClientApi } from '../api.ts';
import type { ViewControls } from '../ui/controls.ts';

interface Options {
  api: ClientApi; ui: ViewControls; project: Project; models: ModelRoute[]; canManage: boolean;
  directory: ReturnType<typeof modelDirectory>; accountLabel(id: string): string | undefined;
  current(): boolean; saved(): Promise<void>;
  editModels?(): void;
  canUse(model: ModelRoute, authority: RoleAuthority): boolean;
  unavailableReason?(model: ModelRoute, authority: RoleAuthority): string;
  modal(title: string, description?: string, className?: string): {dialog: HTMLDialogElement; body: HTMLElement};
}
const readTools = ['list_files', 'read_file', 'search_files', 'query_typescript'];
const writeTools = [...readTools, 'write_file', 'apply_patch', 'run_command', 'create_directory'];

/** A project profile is versioned server state. Editing a human-readable role
 * never changes the actor's own permissions or invents provider capabilities. */
export function teamProfilePanel(options: Options): HTMLElement {
  const { ui, api, project } = options, en = ui.document.documentElement.lang === 'en';
  const t = (it: string, english: string) => en ? english : it;
  const root = ui.el('section', 'team-profile-panel project-section');
  const status = ui.el('p', 'fine-print', t('Caricamento squadra…', 'Loading team…')); status.setAttribute('role', 'status'); root.append(status);
  const endpoint = `/api/projects/${encodeURIComponent(project.id)}/team-profile`;
  let profile: TeamProfile | undefined;
  async function load(): Promise<void> {
    try {
      const value = await api.request<TeamProfile>('GET', endpoint);
      if (!options.current()) return;
      profile = value; render();
    } catch (error) { if (options.current()) { status.textContent = error instanceof Error ? error.message : String(error); root.replaceChildren(status, ui.button(t('Riprova', 'Retry'), load)); } }
  }
  function render(): void {
    if (!profile) return;
    root.replaceChildren();
    const header = ui.el('header', 'project-section-heading');
    const copy = ui.el('div', 'project-heading-copy');
    const heading = ui.el('div', 'team-profile-title');
    const defaults = profile.source === 'legacy' ? options.project.teamDefaults : undefined;
    const source = profile.source === 'legacy'
      ? defaults ? t('Bilanciato · Auto','Balanced · Auto') : t('Ruoli predefiniti', 'Default roles')
      : t('Profilo personalizzato', 'Custom profile') + ' · v' + profile.version;
    heading.append(ui.el('h2', '', t('Squadra del progetto', 'Project team')), ui.el('span', 'team-profile-source', source));
    copy.append(heading, ui.el('p', '', defaults
      ? t('A ogni missione la squadra usa i modelli disponibili nel tuo account. Le scelte manuali hanno la precedenza.',
          'Each mission uses models available to you. Manual choices take priority.')
      : t('Il piano assegna le attività a questi ruoli entro il budget della missione.', 'The plan assigns work to these roles within the mission budget.')));
    header.append(copy);
    if (options.canManage) {
      const actions = ui.el('div', 'project-heading-actions');
      if (options.editModels) actions.append(ui.button(t('Modelli per task', 'Models for tasks'), options.editModels, { className: 'button subtle', icon: 'chip' }));
      actions.append(ui.button(t('Modifica ruoli e limiti', 'Edit roles and limits'), edit, { className: 'button subtle', icon: 'settings' }));
      header.append(actions);
    }
    root.append(header);
    const grid = ui.el('div', 'agent-roster');
    for (const role of profile.roles) {
      const card = ui.el('article', 'agent-role'); card.dataset.roleDefinition = role.id;
      const heading = ui.el('div', 'project-record-heading');
      heading.append(ui.el('h3', '', role.name), ui.el('span', 'pill', role.authority === 'write' ? t('Lettura e modifiche', 'Read and write') : role.authority === 'review' ? t('Revisione', 'Review') : t('Sola lettura', 'Read only')));
      card.append(heading);
      if (role.instructions) card.append(ui.el('p', '', role.instructions));
      const models = role.modelRouteIds.map(id => options.models.find(model => model.id === id)?.label ?? t('Modello non accessibile', 'Unavailable model'));
      const key = role.authority === 'write' ? 'coder' : 'researcher';
      const automatic = defaults?.routes[key];
      const selected = automatic && options.models.find(model => model.id === automatic);
      if (selected) {
        const row = ui.el('div', 'project-record-heading team-role-models');
        row.append(ui.el('strong', 'agent-model', options.directory.modelLabel(selected,selected.label)),
          ui.el('small','', (defaults?.taskModelPool[key]?.length ?? 0) + t(' disponibili',' available')));
        card.append(row);
      } else card.append(ui.el('p', 'team-role-models', models.join(' · ') || t('Modello del progetto', 'Project model')));
      card.append(ui.el('small', '', `${role.maxToolRounds} ${t('giri strumenti', 'tool rounds')} · ${role.mayDelegate ? t('delega consentita', 'delegation enabled') : t('delega disattivata', 'delegation disabled')}`)); grid.append(card);
    }
    const budget = ui.el('dl', 'team-limit-summary');
    budget.setAttribute('aria-label', t('Limiti della missione', 'Mission limits'));
    for (const [label, value] of [
      [t('Attività per missione', 'Tasks per mission'), profile.limits.maxTasks],
      [t('Attività in parallelo', 'Parallel tasks'), profile.limits.maxParallel],
      [t('Chiamate al modello', 'Model calls'), profile.limits.maxModelCalls],
    ] as const) {
      const item = ui.el('div');
      item.append(ui.el('dt', '', label), ui.el('dd', '', String(value)));
      budget.append(item);
    }
    root.append(grid, budget);
  }
  function edit(): void {
    if (!profile || !options.canManage) return;
    const captured = profile;
    const { dialog, body } = options.modal(t('Squadra del progetto', 'Project team'), t('Ruoli, modelli e budget condivisi tra Web e VS Code.', 'Roles, models and budgets shared between Web and VS Code.'), 'team-profile-dialog');
    dialog.dataset.teamProject = project.id;
    const form = ui.el('form'), roles = ui.el('div', 'role-editor-list');
    const readers: Array<{ node: HTMLElement; value(): RoleDefinition }> = [];
    const field = (label: string, control: HTMLElement) => { const node = ui.el('label', 'form-field'); node.append(ui.el('span', 'field-label', label), control); return node; };
    function addRole(initial?: RoleDefinition): void {
      const node = ui.el('details', 'role-editor'); node.open = !initial;
      const heading = ui.el('summary', '', initial?.name ?? t('Nuovo ruolo', 'New role'));
      const name = ui.el('input'); name.required = true; name.maxLength = 120; name.value = initial?.name ?? '';
      name.addEventListener('input', () => heading.textContent = name.value || t('Nuovo ruolo', 'New role'));
      const id = initial?.id ?? `role_${ui.document.defaultView!.crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
      const instructions = ui.el('textarea'); instructions.rows = 3; instructions.maxLength = 8000; instructions.value = initial?.instructions ?? '';
      const authority = ui.el('select');
      for (const [value, label] of [['read', t('Leggere e ricercare', 'Read and research')], ['write', t('Modificare il codice', 'Write code')], ['review', t('Revisionare', 'Review')]]) { const option = ui.el('option', '', label); option.value = value; authority.append(option); }
      authority.value = initial?.authority ?? 'read';
      const models = ui.el('div', 'role-model-options');
      const selected = new Set(initial?.modelRouteIds ?? []);
      const renderModels = () => {
        models.replaceChildren();
        const available = options.models.filter(model => options.canUse(model, authority.value as RoleAuthority));
        appendModelOptions(models, options.directory, available, model => model, (model, labelFor) => {
          const checkbox = ui.el('input'); checkbox.type = 'checkbox'; checkbox.checked = selected.has(model.id);
          const label = ui.el('label', 'fallback-choice');
          const detail = [labelFor(model.label), options.accountLabel(model.accountId)].filter(Boolean).join(' · ');
          label.append(checkbox, ui.el('span', '', detail));
          checkbox.addEventListener('change', () => { if (checkbox.checked) selected.add(model.id); else selected.delete(model.id); });
          return label;
        });
        for (const id of selected) {
          if (available.some(model => model.id === id)) continue;
          const model = options.models.find(model => model.id === id);
          const reason = model ? options.unavailableReason?.(model, authority.value as RoleAuthority) ?? t('Non compatibile con questa classe o connessione.', 'Not compatible with this execution class or connection.')
            : t('Il modello salvato non è più accessibile nel catalogo.', 'The saved model is no longer accessible in the catalog.');
          const checkbox = ui.el('input'); checkbox.type = 'checkbox'; checkbox.checked = true;
          const label = ui.el('label', 'fallback-choice'); label.dataset.unavailableModel = id;
          const copy = ui.el('span'), detail = ui.el('small', 'fine-print', reason + ' ' + t('Deseleziona per rimuovere questa scelta prima di salvare.', 'Uncheck to remove this choice before saving.'));
          copy.append(ui.el('strong', '', model?.label ?? t('Modello non accessibile', 'Unavailable model')), ui.el('br'), detail); label.append(checkbox, copy); models.append(label);
          checkbox.addEventListener('change', () => {
            if (!checkbox.checked) { selected.delete(id); checkbox.disabled = true; detail.textContent = t('Scelta rimossa nella bozza. Salva la squadra per confermare.', 'Choice removed from the draft. Save the team to confirm.'); }
          });
        }
        if (!models.childElementCount) models.append(ui.el('p', 'fine-print', t('Nessun modello compatibile disponibile. Collega e verifica prima un provider.', 'No compatible model available. Connect and verify a provider first.')));
      };
      const tools = ui.el('div', 'role-tool-options');
      let selectedTools = new Set(initial?.tools ?? readTools);
      let previousAuthority = authority.value as RoleAuthority;
      const toolsByAuthority = new Map<RoleAuthority, Set<string>>([[previousAuthority, new Set(selectedTools)]]);
      const renderTools = () => {
        const allowed = authority.value === 'write' ? writeTools : readTools;
        selectedTools = new Set([...selectedTools].filter(tool => allowed.includes(tool)));
        tools.replaceChildren();
        for (const tool of allowed) { const checkbox = ui.el('input'); checkbox.type = 'checkbox'; checkbox.checked = selectedTools.has(tool); const label = ui.el('label', 'fallback-choice'); label.append(checkbox, ui.el('span', '', tool)); tools.append(label); checkbox.addEventListener('change', () => { if (checkbox.checked) selectedTools.add(tool); else selectedTools.delete(tool); }); }
      };
      authority.addEventListener('change', () => {
        toolsByAuthority.set(previousAuthority, new Set(selectedTools));
        previousAuthority = authority.value as RoleAuthority;
        // Choosing the execution class starts with its usable defaults. When
        // returning to a class, keep the operator's explicit tool restrictions.
        selectedTools = new Set(toolsByAuthority.get(previousAuthority) ?? (previousAuthority === 'write' ? writeTools : readTools));
        for (const id of selected) if (!options.models.some(m => m.id === id && options.canUse(m, previousAuthority))) selected.delete(id);
        renderTools(); renderModels();
      });
      const rounds = ui.el('input'); rounds.type = 'number'; rounds.min = '1'; rounds.max = String(MAX_TOOL_ROUNDS); rounds.required = true; rounds.value = String(initial?.maxToolRounds ?? DEFAULT_TOOL_ROUNDS);
      const delegation = ui.el('input'); delegation.type = 'checkbox'; delegation.checked = initial?.mayDelegate ?? false;
      const advanced = ui.el('details', 'advanced'); advanced.append(ui.el('summary', '', t('Strumenti e delega', 'Tools and delegation')), tools, field(t('Giri strumenti massimi', 'Maximum tool rounds'), rounds), field(t('Può proporre sottotask entro il budget', 'May propose subtasks within the budget'), delegation));
      node.append(heading, field(t('Nome del ruolo', 'Role name'), name), field(t('Incarico e istruzioni', 'Assignment and instructions'), instructions), field(t('Classe operativa', 'Execution class'), authority), ui.el('p', 'field-label', t('Modelli ammessi', 'Allowed models')), models, ui.el('p', 'fine-print', t('Senza selezione si eredita il modello compatibile del progetto. Gli account vengono assegnati dal coordinator.', 'With no selection, the compatible project model is inherited. Accounts are assigned by the coordinator.')), advanced);
      node.append(ui.button(t('Rimuovi ruolo', 'Remove role'), () => node.remove(), { className: 'text-button' })); roles.append(node); renderTools(); renderModels();
      readers.push({ node, value: () => ({ id, name: name.value.trim(), instructions: instructions.value, authority: authority.value as RoleAuthority, modelRouteIds: [...selected], tools: [...selectedTools], maxToolRounds: rounds.valueAsNumber, mayDelegate: delegation.checked }) });
    }
    captured.roles.forEach(addRole);
    form.append(roles, ui.button(t('Aggiungi ruolo', 'Add role'), () => addRole(), { className: 'button subtle full', icon: 'plus' }));
    const limits = ui.el('details', 'advanced team-limits'); limits.append(ui.el('summary', '', t('Dimensione della squadra e budget', 'Team size and budget')));
    limits.append(ui.el('p','',t('Con un profilo personalizzato, i limiti di durata, chiamate e token valgono anche per i turni di chat del progetto.',
      'With a custom profile, duration, call and token limits also apply to chat turns in this project.')));
    const fields = ui.el('div', 'team-limit-fields'); limits.append(fields);
    const values = new Map<keyof TeamProfile['limits'], HTMLInputElement>();
    for (const [key, label, min, max, divisor] of [
      ['maxTasks', t('Task logici per missione', 'Logical tasks per mission'), 1, 128, 1],
      ['maxParallel', t('Task attivi al massimo', 'Maximum active tasks'), 1, 16, 1],
      ['maxWriterParallel', t('Writer isolati al massimo', 'Maximum isolated writers'), 1, 16, 1],
      ['maxModelCalls', t('Chiamate modello', 'Model calls'), 4, 4096, 1],
      ['maxOutputTokens', t('Token output totali', 'Total output tokens'), 1024, 8000000, 1],
      ['maxDurationMs', t('Durata massima, minuti', 'Maximum duration, minutes'), 1, 480, 60000],
      ['maxDelegationDepth', t('Profondità della delega', 'Delegation depth'), 0, 8, 1],
      ['planRepairAttempts', t('Riparazioni del piano', 'Plan repair attempts'), 0, 3, 1],
    ] as const) {
      const input = ui.el('input'); input.type = 'number'; input.min = String(min); input.max = String(max); input.required = true; input.value = String(captured.limits[key] / divisor); input.dataset.divisor = String(divisor); input.dataset.teamLimit = key; values.set(key, input); fields.append(field(label, input));
    }
    limits.append(ui.el('p', 'fine-print', t('128 indica attività logiche, non 128 inferenze contemporanee. I writer paralleli richiedono checkout isolati e integrazione verificata. Il budget deve coprire almeno task + 2 chiamate e 128 token per task.', '128 means logical tasks, not 128 concurrent inferences. Parallel writers require isolated checkouts and verified integration. Budget must cover at least tasks + 2 calls and 128 tokens per task.')));
    const error = ui.el('p', 'form-error'); error.hidden = true; error.setAttribute('role', 'alert');
    const save = ui.el('button', 'button primary full', t('Salva squadra', 'Save team')); save.type = 'submit';
    form.append(limits, error, save); body.append(form);
    form.addEventListener('submit', event => { event.preventDefault(); if (!form.reportValidity()) return; save.disabled = true; error.hidden = true;
      const limits = { ...captured.limits }; for (const [key, input] of values) limits[key] = input.valueAsNumber * Number(input.dataset.divisor);
      void api.request<TeamProfile>('PUT', endpoint, { expectedVersion: captured.version, roles: readers.filter(reader => roles.contains(reader.node)).map(reader => reader.value()), limits }).then(async value => {
        if (!options.current() || !dialog.isConnected) return; profile = value; render(); dialog.close(); await options.saved();
      }).catch(reason => { if (dialog.isConnected && options.current()) { error.textContent = reason instanceof Error ? reason.message : String(reason); error.hidden = false; } }).finally(() => { save.disabled = false; });
    });
  }
  void load(); return root;
}
