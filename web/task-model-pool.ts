import { appendModelOptions } from './model-option-groups.ts';
import type { modelDirectory } from './catalog-source.ts';
import type { Project } from '../src/contracts.ts';
import type { ModelChoice } from './model-choices.ts';

type Pool = NonNullable<Project['taskModelPool']>;
type Role = 'coder' | 'researcher';

export function taskModelPoolEditor(doc: Document, initial: Pool | undefined, english: boolean, choicesFor: (role: Role) => ModelChoice[], directory: ReturnType<typeof modelDirectory>) {
    const say = (it: string, en: string) => english ? en : it;
    const root = doc.createElement('details');
    root.className = 'advanced task-model-pool';
    const summary = doc.createElement('summary');
    summary.textContent = say('Modelli per task', 'Task models');
    const help = doc.createElement('p');
    help.className = 'fine-print';
    help.textContent = say(
        'Scegli fino a 16 modelli per ruolo. Se il piano non indica un modello, si usa quello predefinito del ruolo.',
        'Choose up to 16 models per role. If the plan omits a model, the role’s default applies.'
    );
    const groups = doc.createElement('div');
    groups.className = 'task-model-pool-groups';
    root.append(summary,help,groups);
    const selected = {coder:new Set(initial?.coder),researcher:new Set(initial?.researcher)};
    const dirty = new Set<Role>();

    function refresh() {
        groups.replaceChildren();
        for (const role of ['coder','researcher'] as const) {
            const field = doc.createElement('fieldset');
            field.className = 'choice-panel';
            field.dataset.taskPoolRole = role;
            const legend = doc.createElement('legend');
            const title = doc.createElement('span');
            title.textContent = role === 'coder' ? say('Sviluppatore','Developer') : say('Ricercatore','Researcher');
            const count = doc.createElement('output');
            count.setAttribute('aria-label', say('Modelli selezionati','Selected models') + ' · ' + title.textContent);
            count.setAttribute('aria-live','polite');
            legend.append(title,count);
            const list = doc.createElement('div');
            list.className = 'task-model-pool-list';
            field.append(legend,list);
            const ids = selected[role], represented = new Set<string>();
            const choices = choicesFor(role);
            const sync = () => {
                count.textContent = ids.size + ' / 16';
                for (const input of list.querySelectorAll('input')) input.disabled = !input.checked && (ids.size >= 16 || input.dataset.withdrawn === 'true');
            };
            const add = (title: string, id: string, aliases: string[], withdrawn = false) => {
                const input = doc.createElement('input');
                input.type = 'checkbox';
                input.value = id;
                input.checked = aliases.some(alias => ids.has(alias));
                if (withdrawn) input.dataset.withdrawn = 'true';
                const label = doc.createElement('label');
                label.className = 'check-row';
                const name = doc.createElement('span');
                name.textContent = title;
                label.append(input,name);
                input.addEventListener('change', () => {
                    dirty.add(role);
                    for (const alias of aliases) ids.delete(alias);
                    if (input.checked) ids.add(id);
                    sync();
                });
                return label;
            };
            appendModelOptions(list, directory, choices, choice => choice.model, (choice, labelFor) => {
                for (const id of choice.ids) represented.add(id);
                return add(labelFor(choice.label),choice.model.id,choice.ids);
            });
            for (const saved of ids) {
                if (!represented.has(saved)) list.append(add(say('Modello precedentemente autorizzato, ora non disponibile','Previously authorized model, now unavailable'),saved,[saved],true));
            }
            if (!list.childElementCount) list.textContent = say('Nessun modello compatibile con il target selezionato.','No compatible model for the selected target.');
            groups.append(field);
            sync();
        }
    }
    refresh();
    return {
        root, refresh,
        changes(): Pool | undefined {
            if (!dirty.size) return;
            const patch: Pool = {};
            for (const role of dirty) patch[role] = Array.from(selected[role]);
            return patch;
        }
    };
}
