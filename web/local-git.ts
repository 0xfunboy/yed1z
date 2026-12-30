import { RepositoryPages } from './repository-pages.ts';
import type { DesktopRepositories, DesktopRepository } from '../src/workbench-types.ts';
import type { ClientApi, DesktopTerminalTarget } from './api.ts';
import type { Language } from './language.ts';
import { createIcon } from './ui/icons.ts';
import { repositoryRow } from './ui/repository-row.ts';
import { repositoryFilter } from './ui/repository-filter.ts';
import { prepareSelectLabel } from './ui/select.ts';
import { workspaceHeading } from './ui/workspace-heading.ts';

export type DesktopGitView = ReturnType<typeof desktopGitView>;
type ChatBinding = {projectId:string; deviceRoot:string; directoryIdentity?:string};

/** Keep only the selected directory in memory. A fresh chat gets its own
 * controls and native authorization target, but can reuse the same index. */
export class DesktopRepositoryCache {
    private entry?: {target: DesktopTerminalTarget; directoryIdentity?:string; choiceId?:string; projectId?:string;
        pages:RepositoryPages<DesktopRepositories>};

    clear() { this.entry=undefined; }

    scan(api: ClientApi, target: DesktopTerminalTarget, chat:ChatBinding|undefined, force:boolean, unavailable:string) {
        const previous = this.entry;
        // The native host stores no separate editorChatFolder for the
        // device root itself (for example the user's home directory).
        const sameFolder = previous && previous.target.userId===target.userId && previous.target.path===target.path &&
            (target.choiceId ? previous.choiceId===target.choiceId :
                chat && (!previous.projectId || previous.projectId===chat.projectId) &&
                (chat.directoryIdentity ? chat.directoryIdentity===previous.directoryIdentity : target.path===chat.deviceRoot));
        if (!force && sameFolder) {
            previous.projectId ??= chat?.projectId;
            return previous.pages;
        }
        const pages:RepositoryPages<DesktopRepositories> = new RepositoryPages(async cursor=>{
            const page = await api.desktopRepositories?.(target,cursor);
            if (!page || page.rootPath!==target.path) throw new Error(unavailable);
            if (page.directoryIdentity && this.entry?.pages===pages) {
                if (this.entry.directoryIdentity && this.entry.directoryIdentity!==page.directoryIdentity) throw new Error(unavailable);
                this.entry.directoryIdentity=page.directoryIdentity;
            }
            return page;
        },()=>this.entry?.pages===pages,unavailable);
        this.entry={target,pages,projectId:chat?.projectId, directoryIdentity:chat?.directoryIdentity,
            choiceId:target.choiceId ?? (sameFolder ? previous.choiceId : undefined)};
        void pages.done.catch(()=>{ if (this.entry?.pages===pages) this.clear(); });
        return pages;
    }
}

/** A single scan and selection for the sidebar and the Git card, scoped to the current desktop folder or chat.
 * Selecting a repository for inspection never moves the conversation. */
export function desktopGitView(doc: Document, api: ClientApi, target: DesktopTerminalTarget,
    language: Language, showDetails: () => void, cache: DesktopRepositoryCache, chat?: ChatBinding) {
    const t = (it: string, en: string) => language === 'en' ? en : it;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string) => {
        const node = doc.createElement(tag);
        node.className = cls;
        if (text !== undefined) node.textContent = text;
        return node;
    };
    const note = (text: string) => el('p','git-note',text);
    const refreshLabel = t('Aggiorna repository','Refresh repositories');
    const refresh = el('button','wb-button wb-icon-button');
    refresh.type = 'button';
    refresh.setAttribute('aria-label',refreshLabel);
    refresh.title = refreshLabel;
    refresh.append(createIcon(doc,'refresh'));
    const filter = el('input','');
    filter.type = 'search';
    filter.placeholder = t('Cerca repository…','Find repositories…');
    filter.setAttribute('aria-label',t('Cerca repository','Find repositories'));
    const toolbar = el('div','wb-panel-toolbar wb-repository-toolbar');
    toolbar.append(filter,refresh);
    const tree = el('div','wb-repositories');
    const status = el('section','git-section git-repository');
    const reload = el('button','',t('Aggiorna stato','Refresh status'));
    reload.type = 'button';
    const details = el('div','desktop-git-details');
    const feedback = note('');
    feedback.setAttribute('role','status');
    status.append(workspaceHeading(doc,'git',t('Repository Git','Git repository'),[[reload,'refresh']]),details,feedback);
    let result: DesktopRepositories | undefined, selected: string | undefined;
    const label = (repo: DesktopRepository) => repo.relativePath === '.' ? repo.name : repo.relativePath;
    const changes = (count: number) => count === 0 ? t('Nessuna modifica','No changes') :
        count === 1 ? t('1 file modificato','1 file changed') : t(count+' file modificati',count+' files changed');
    const projects=repositoryFilter(toolbar,tree,t,list);
    function list() {
        if (!result) return;
        const focused=tree.contains(doc.activeElement) ? (doc.activeElement as HTMLElement).dataset.repositoryId : undefined;
        const top=tree.scrollTop;
        tree.replaceChildren();
        const query = filter.value.trim().toLocaleLowerCase();
        for (const {entry:repo,parent} of projects.rows(result.entries,label,query,result.rootPath.split(/[\\/]/u).filter(Boolean).at(-1))) {
            const button = el('button','wb-button');
            button.type = 'button';
            button.append(createIcon(doc,'git'),el('span','',label(repo)));
            button.title = label(repo);
            button.dataset.repositoryId = repo.id;
            button.setAttribute('aria-pressed',String(repo.id === selected));
            button.addEventListener('click',()=>{
                if (!button.isConnected) return;
                select(repo);
                showDetails();
            });
            const summary = [repo.branch ?? repo.commit?.slice(0,12),repo.changedFiles === undefined ? undefined : changes(repo.changedFiles)].filter(Boolean).join(' · ');
            parent.append(repositoryRow(button,summary || t('Stato Git non disponibile','Git status unavailable')));
            if(focused===repo.id) button.focus({preventScroll:true});
        }
        tree.scrollTop=top;
        if (!tree.childElementCount && !result.nextCursor) tree.append(el('p','wb-help',query ? t('Nessun repository corrisponde alla ricerca.','No repositories match.') : empty));
        if (result.nextCursor) tree.append(el('p','wb-help',t('Ricerca in corso…','Searching…')));
        else if (result.truncated) tree.append(el('p','wb-help',partial));
    }
    function select(repo: DesktopRepository) {
        if (!result) return;
        selected = repo.id;
        feedback.textContent = '';
        for (const row of tree.querySelectorAll('button')) row.setAttribute('aria-pressed',String(row.dataset.repositoryId === repo.id));
        details.replaceChildren();
        if (result.entries.length > 1) {
            const picker = el('select','');
            picker.setAttribute('aria-label',t('Repository da ispezionare','Repository to inspect'));
            for (const entry of result.entries) {
                const option = el('option','',label(entry));
                option.value = entry.id;
                picker.append(option);
            }
            picker.value = selected;
            prepareSelectLabel(picker);
            picker.addEventListener('change',()=>{
                const next = result?.entries.find(entry=>entry.id===picker.value);
                if (next) {select(next); details.querySelector('select')?.focus();}
            });
            details.append(picker);
        } else details.append(el('strong','git-path',label(repo)));
        const facts = el('dl','git-details');
        function metric(title:string, value:string) {
            const line = el('div','');
            line.append(el('dt','',title),el('dd','',value));
            facts.append(line);
        }
        const root=result.rootPath;
        const separator=!root.startsWith('/') && root.includes('\\') ? '\\' : '/';
        const directory=repo.relativePath==='.' ? root : root.replace(/[\\/]$/u,'')+separator+repo.relativePath.split('/').join(separator);
        metric(t('Cartella','Folder'),directory);
        metric(t('Ramo','Branch'),repo.branch ?? (repo.commit ? t('HEAD scollegato','Detached HEAD') : t('Non disponibile','Unavailable')));
        if (repo.commit) metric(t('Commit locale','Local commit'),repo.commit.slice(0,12));
        if (repo.changedFiles !== undefined) metric(t('File locali','Local files'),changes(repo.changedFiles));
        if (repo.ahead !== undefined && repo.behind !== undefined)
            metric(t('Rispetto all’ultimo fetch','Compared with last fetch'),t(repo.ahead+' avanti · '+repo.behind+' indietro',repo.ahead+' ahead · '+repo.behind+' behind'));
        details.append(facts);
        if (!result.gitAvailable) details.append(note(t('Abilita Git in VS Code per leggere lo stato dei file.','Enable Git in VS Code to inspect file status.')));
        else if (repo.changedFiles === undefined) details.append(note(t('Apri il repository in VS Code per leggere lo stato dei file.',
            'Open the repository in VS Code to inspect file status.')));
        if (api.openDesktopRepository) {
            const scm = repo.action === 'sourceControl';
            const open = el('button','button subtle full',scm ? t('Apri Controllo codice sorgente','Open Source Control') :
                t('Apri in una nuova finestra di VS Code','Open in a new VS Code window'));
            open.type = 'button';
            open.prepend(createIcon(doc,scm?'git':'folder'));
            open.addEventListener('click',async()=>{
                if (!open.isConnected || open.disabled) return;
                open.disabled = true;
                feedback.textContent = '';
                try {
                    await api.openDesktopRepository!(target,repo.id,repo.action,repo.relativePath);
                    if (scm && open.isConnected) await load();
                } catch (error) {
                    if (open.isConnected) feedback.textContent = error instanceof Error ? error.message : unavailable;
                } finally { open.disabled=false; }
            });
            details.append(open);
        }
    }
    const empty = t('Nessun repository trovato nella cartella selezionata.','No repositories found in the selected folder.');
    const unavailable = t('Git locale non disponibile. Riseleziona la cartella su Questo PC.','Local Git unavailable. Select the folder again on this computer.');
    const partial = t('Alcune cartelle sono cambiate o non sono leggibili.','Some folders changed or could not be read.');
    let active=true;
    let scan:RepositoryPages<DesktopRepositories>;
    async function load(force=true) {
        if (reload.disabled || !active) return;
        refresh.disabled = reload.disabled = true;
        feedback.textContent = '';
        result = undefined;
        projects.reset();
        const loading = t('Cerco i repository su Questo PC…','Finding repositories on this computer…');
        tree.replaceChildren(el('p','wb-help',loading));
        details.replaceChildren(note(loading));
        try {
            let previousCount = 0;
            scan=cache.scan(api,target,chat,force,unavailable);
            scan.display(snapshot=>{
                if (!active) return;
                result = snapshot;
                if (previousCount === result.entries.length && previousCount && result.nextCursor) return;
                previousCount = result.entries.length;
                list();
                const repo = result.entries.find(item=>item.id===selected) ??
                    (selected && result.nextCursor ? undefined : result.entries[0]);
                if (repo) select(repo);
                else if (!result.nextCursor) details.replaceChildren(note(empty));
            });
            await scan.done;
        } catch (error) {
            if (!active) return;
            const message = error instanceof Error ? error.message : unavailable;
            result=undefined;
            projects.reset();
            tree.replaceChildren(el('p','wb-error',message));
            details.replaceChildren(note(message));
        } finally {refresh.disabled = reload.disabled = false;}
    }
    filter.addEventListener('input',list);
    refresh.addEventListener('click',()=>{ void load(); });
    reload.addEventListener('click',()=>{ void load(); });
    const ready=load(false);
    return {target,status,toolbar,tree,ready,
        get scan(){ return scan; },
        dispose(){ active=false; }};
}
