import type { Run } from '../../src/contracts.ts';
import type { RunAccessView, RunCapability } from '../../src/run-access.ts';
import type { ClientApi } from '../api.ts';
import type { AgentViewControls } from './team-view.ts';

/** Grants expose a mission dossier, never its owner's private conversation. */
export function renderRunAccess(options: {
  body: HTMLElement; ui: AgentViewControls; api: ClientApi; run: Run;
  current(): boolean; changed(value: RunAccessView): void;
}): void {
  const { body, ui, api, run } = options, en = ui.document.documentElement.lang === 'en';
  const endpoint = `/api/runs/${encodeURIComponent(run.id)}/grants`;
  const copy: Record<RunCapability, string> = en
    ? { view: 'View dossier', steer: 'Guide and pause', approve: 'Approve operations', release: 'Release' }
    : { view: 'Leggere il dossier', steer: 'Guidare e mettere in pausa', approve: 'Approvare operazioni', release: 'Rilasciare' };
  async function load(): Promise<void> {
    body.replaceChildren(ui.el('p', 'fine-print', en ? 'Loading permissions…' : 'Caricamento permessi…'));
    try {
      const access = await api.request<RunAccessView>('GET', endpoint);
      if (!options.current()) return;
      options.changed(access); body.replaceChildren();
      body.append(ui.el('p', 'fine-print', en
        ? 'Access applies to this mission, its tasks and authorized evidence. Private conversations, sources and provider accounts keep their own permissions.'
        : 'L’accesso riguarda questa missione, le attività e le prove autorizzate. Conversazioni private, fonti e account dei provider mantengono i propri permessi.'));
      body.append(ui.el('p', 'fine-print', (en ? 'Your permissions: ' : 'I tuoi permessi: ') + access.capabilities.map(cap => copy[cap]).join(' · ')));
      if (!access.canManage) { body.append(ui.el('p', 'fine-print', en ? 'Only the mission owner can change these permissions.' : 'Solo il titolare della missione può modificare questi permessi.')); return; }
      const form = ui.el('form', 'run-grants-form');
      const inputs = new Map<string, Map<RunCapability, HTMLInputElement>>();
      for (const candidate of access.candidates) {
        const section = ui.el('fieldset', 'choice-panel run-grant-person');
        section.append(ui.el('legend', '', candidate.name + ' · ' + ui.roleLabels[candidate.role]));
        const checks = new Map<RunCapability, HTMLInputElement>();
        for (const cap of ['view', 'steer', 'approve', 'release'] as const) {
          const label = ui.el('label', 'check-row'), input = ui.el('input'); input.type = 'checkbox'; input.checked = access.grants.some(grant => grant.userId === candidate.id && grant.capabilities.includes(cap));
          input.disabled = cap !== 'view' && (candidate.role === 'viewer' || (cap !== 'steer' || run.mode === 'mission') && !['admin','operator'].includes(candidate.role));
          checks.set(cap, input); label.append(input, ui.el('span','',copy[cap])); section.append(label);
          input.addEventListener('change', () => {
            if (cap !== 'view' && input.checked) checks.get('view')!.checked = true;
            if (cap === 'view' && !input.checked) for (const [other, item] of checks) if (other !== 'view') item.checked = false;
          });
        }
        inputs.set(candidate.id, checks); form.append(section);
      }
      if (!access.candidates.length) form.append(ui.el('p','fine-print',en ? 'Add collaborators to the project to share a mission with them.' : 'Aggiungi collaboratori al progetto per condividere una missione.'));
      const status = ui.el('p','form-error'); status.setAttribute('role','status'); status.hidden = true;
      const save = ui.el('button','button primary',en ? 'Save permissions' : 'Salva permessi'); save.type = 'submit'; save.disabled = !access.candidates.length;
      const actions = ui.el('div','dialog-actions');
      actions.append(save, ui.button(en ? 'Reload permissions' : 'Ricarica permessi', load, { className:'button subtle' }));
      form.append(status, actions); body.append(form);
      form.addEventListener('submit', event => {
        event.preventDefault(); if (!options.current()) return; save.disabled = true; status.textContent = ''; status.hidden = true;
        const grants = [...inputs].map(([userId, values]) => ({userId, capabilities:[...values].filter(([,input]) => input.checked && !input.disabled).map(([cap]) => cap)})).filter(grant => grant.capabilities.length);
        void api.request<RunAccessView>('PUT', endpoint, { expectedRevision: access.revision, grants }).then(value => {
          if (!options.current()) return; options.changed(value); return load();
        }).catch(error => { if (options.current()) { status.textContent = error instanceof Error ? error.message : String(error); status.hidden = false; } }).finally(() => { if (options.current()) save.disabled = false; });
      });
    } catch (error) {
      if (!options.current()) return;
      body.replaceChildren(ui.el('p','form-error',error instanceof Error ? error.message : String(error)), ui.button(en ? 'Retry' : 'Riprova',load,{className:'button'}));
    }
  }
  void load();
}
