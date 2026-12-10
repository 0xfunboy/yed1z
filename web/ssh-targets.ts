import type { Bootstrap, Project, SshInspection } from '../src/contracts.ts';
import type { ClientApi } from './api.ts';
import { serversByName } from './language.ts';

interface Options {
    language: 'it' | 'en';
    data: Bootstrap;
    project?: Project;
    configure?: (targetId: string) => void;
    guide(): void;
    signIn(): void;
}

export function sshTargetsPanel(doc: Document, api: ClientApi, options: Options): HTMLElement {
    const { data, project } = options;
    const t = (it: string, en: string) => options.language === 'it' ? it : en;
    function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
        const node = doc.createElement(tag);
        node.className = className;
        if (text) node.textContent = text;
        return node;
    }
    function button(label: string, action: () => void, primary = false) {
        const btn = el('button', primary ? 'button primary' : 'button', label);
        btn.type = 'button'; btn.addEventListener('click', action);
        return btn;
    }
    const section = el('section', 'ssh-panel');
    const intro = el('div','page-intro');
    intro.append(el('h2','',t('Server SSH','SSH servers')), el('p','muted',t('Verifica quali server può raggiungere il coordinator.', 'Check which servers the coordinator can reach.')),
        button(t('Guida ai server','Server guide'), options.guide));
    section.append(intro);
    if (data.user.id === 'guest') {
        section.append(button(t('Accedi per vedere i target', 'Sign in to see execution targets'), options.signIn, true)); return section;
    }
    const servers = data.targets.filter(target => target.kind === 'ssh').map(target => {
        const node = data.nodes.find(n => n.id === target.nodeId);
        return {target, node, label: node?.label || target.label};
    });
    if (!servers.length) section.append(el('p','info',t('Questo coordinator non ha target SSH registrati. Un amministratore può aggiungerli alla configurazione del nodo.', 'This coordinator has no registered SSH targets. An administrator can add them to the node configuration.')));
    const grid = el('div','cards-grid');
    const issues: Record<NonNullable<SshInspection['issue']>, string> = {
        'host-key': t('La chiave host richiede una verifica sul coordinator.', 'Verify the host key on the coordinator.'),
        authentication: t('Il server ha rifiutato le credenziali SSH del coordinator.', 'The server rejected the coordinator SSH credentials.'),
        protocol: t('Verifica la versione del runner e la generazione configurata sui due lati.', 'Check the runner version and configured generation on both sides.'),
        connection: t('Verifica indirizzo, porta e raggiungibilità dal coordinator.', 'Check the address, port and reachability from the coordinator.'),
        timeout: t('Il runner non ha risposto entro il termine. Controlla la rete e il servizio.', 'The runner did not respond in time. Check the network and service.'),
        runner: t('Controlla il runtime, il percorso del runner e la sua configurazione sul server.', 'Check the runtime, runner path and node configuration on the server.')
    };
    for (const {target, node, label} of serversByName(servers,options.language)) {
        const card = el('article','card ssh-target');
        const heading = el('h3','',label);
        const summary = el('p', 'fine-print', [target.id, node?.host].filter(Boolean).join(' · '));
        const status = el('p','ssh-status'); status.setAttribute('role','status');
        const show = (obs?: SshInspection) => {
            if (!obs) { status.textContent = t('Runner SSH ancora da verificare.', 'SSH runner has not been checked yet.'); return; }
            const stamp = new Date(obs.checkedAt).toLocaleString(options.language);
            status.textContent = (obs.issue ? t('Verifica fallita. ', 'Check failed. ') + issues[obs.issue] : t('Runner SSH verificato.', 'SSH runner verified.')) + ' · ' + stamp + ' · ' + obs.durationMs + ' ms';
        };
        show(target.sshInspection);
        card.append(heading, summary, status);
        if (project?.targetId === target.id) {
            const workspace = el('dl', 'ssh-project-workspace');
            const directory = data.executionContexts?.find(context => context.projectId === project.id)?.directory ?? project.workspace ?? '.';
            const value = el('dd', '');
            value.append(el('code', 'ssh-workspace-path', directory));
            workspace.append(el('dt', 'fine-print', t('Cartella di lavoro', 'Working directory')), value);
            card.append(workspace);
        }
        const actions = el('div', 'row ssh-actions');
        if (data.workbenchFeatures?.sshInspection) {
            const probe = button(t('Verifica SSH','Check SSH'), async () => {
                probe.disabled = true;
                status.textContent = t('Connessione al runner in corso…', 'Connecting to the runner…');
                try { show(await api.request<SshInspection>('POST', '/api/targets/' + encodeURIComponent(target.id) + '/inspect-ssh', {})); }
                catch { status.textContent = t('Verifica non ricevuta. Controlla la sessione e riprova.', 'Check was not received. Check your session and try again.'); }
                finally { probe.disabled = false; }
            }, true);
            actions.append(probe);
        }
        if (options.configure) actions.append(button(project?.targetId === target.id ? t('Configura workspace','Configure workspace') : t('Usa nel progetto','Use in project'), () => options.configure!(target.id)));
        if (actions.childElementCount) card.append(actions);
        grid.append(card);
    }
    section.append(grid);
    if (servers.length && !data.workbenchFeatures?.sshInspection)
        section.append(el('p','fine-print',t('La verifica diretta richiede un coordinator aggiornato e un ruolo operatore.', 'A direct check requires an updated coordinator and operator access.')));
    return section;
}
