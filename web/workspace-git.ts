import type { ClientApi } from './api.ts';
import type { Project, GitProfile, WorkspaceGitState, ProjectExecutionContext } from '../src/contracts.ts';
import type { DesktopGitView } from './local-git.ts';
import type { Language } from './language.ts';
import { prepareSelectLabel } from './ui/select.ts';
import { createIcon } from './ui/icons.ts';
import { workspaceHeading, type WorkspaceAction } from './ui/workspace-heading.ts';

type Options = {project?: Project; language: Language;
    home?: {kind:'ssh'|'local'|'desktop'; root?:string; directory?:string; inspection?:string; notice?:string; onRoot?:()=>void};
    gitAccount?: HTMLButtonElement;
    desktopGit?: DesktopGitView; conversationId?: string; chatPath?: string; expectedWorkspace?: string; scoped?: boolean;
    execution?: ProjectExecutionContext; serverLabel?: string; onOpenServers?: () => void; onBrowseRepositories?: () => void};
type Observation = {head: string; remoteHead: string; repository: string; branch: string; profileId: string};
/** The panel stays mounted while editing, even when unrelated telemetry updates. */
export function workspaceGitPanel(doc: Document, api: ClientApi, options: Options) {
    const t = (it: string,en: string) => options.language === 'en' ? en : it;
    function el<K extends keyof HTMLElementTagNameMap>(tag:K, text?: string, cls?:string) {
        const node = doc.createElement(tag);
        if (text !== undefined) node.textContent = text;
        if (cls) node.className = cls;
        if (tag === 'select') prepareSelectLabel(node as HTMLSelectElement);
        return node;
    }
    const panel=el('section',undefined,'workspace-git');
    const execution=el('section',undefined,'git-section workspace-execution'), info=el('section',undefined,'git-section git-repository'), feedback=el('p','', 'git-note');
    const overview=el('div',undefined,'git-overview');
    overview.append(execution,info);
    feedback.setAttribute('role','status'); feedback.setAttribute('aria-live','polite');
    panel.append(overview,feedback);
    if (options.gitAccount) panel.append(options.gitAccount);
    const {project,home}=options;
    if(home)panel.dataset.gitHome=home.kind;
    const chat = options.conversationId !== undefined || options.chatPath !== undefined ||
        options.expectedWorkspace !== undefined || options.scoped !== undefined;
    const path = chat ? '/api/conversations/'+encodeURIComponent(options.conversationId ?? '')+'/git'
        : '/api/projects/'+encodeURIComponent(project?.id ?? '')+'/git';
    const post = <T>(action:'state'|'profile'|'sync',body:Record<string,unknown>={}) =>
        api.request<T>('POST',path+'/'+action,chat ? {...body,expectedWorkspace:options.expectedWorkspace} : body);
    let state:WorkspaceGitState|undefined, observation:Observation|undefined;
    function button(label:string,click:()=>void|Promise<void>) {
        const node=el('button',label,'button subtle');node.type='button';
        node.addEventListener('click',async()=>{
            if(node.disabled)return;node.disabled=true; feedback.textContent='';
            try{await click();}catch(e){feedback.textContent=e instanceof Error?e.message:t('Operazione non riuscita.','Operation failed.');}
            finally{node.disabled=false;}
        });return node;
    }
    function field(label:string,type='text',value='') {
        const wrap=el('label');const input=el('input');input.type=type;input.value=value;
        if(type==='password')input.autocomplete='new-password';
        wrap.append(el('span',label),input);return {wrap,input};
    }
    const message=(text:string)=>el('p',text,'git-note');
    const repositoryHeading = (actions: WorkspaceAction[] = []) => {
        if(home?.onRoot)actions.unshift([button(t('Torna alla cartella iniziale','Back to starting folder'),home.onRoot),'back']);
        return workspaceHeading(doc, 'git', t('Repository Git','Git repository'), actions);
    };
    function renderExecution(){
        execution.hidden=!project&&!home;if(!project&&!home)return;
        const context=options.execution?.projectId===project?.id ? options.execution : undefined, target=context?.target;
        const local = home?.kind==='desktop' || !!options.desktopGit;
        const heading=workspaceHeading(doc,local ? 'remote' : 'server',local
            ? t('PC e cartella di lavoro','Computer and working folder')
            : t('Server e cartella di lavoro','Execution server and working folder'),
            !local && options.onOpenServers ? [[button(t('Apri server','Open servers'),options.onOpenServers),'arrow']] : []);
        const list=el('dl',undefined,'git-details');
        function metric(label:string,value:string,cls?:string){const box=el('div'),valueNode=el('dd',value,cls);valueNode.title=value;box.append(el('dt',label),valueNode);list.append(box);}
        const label = options.serverLabel ?? (target ? [target.label,target.host].filter(Boolean).join(' · ')
            : !context ? project?.targetId : undefined);
        metric(local ? 'Computer' : 'Server',label ?? t('Non configurato','Not configured'));
        if(home)metric(t('Cartella iniziale','Starting folder'),home.root || '—','git-path');
        else if(chat)metric(t('Cartella della chat','Chat folder'),options.chatPath || '—','git-path');
        else metric(t('Cartella configurata','Configured directory'),context?.directory ?? context?.relativeDirectory ?? project?.workspace ?? (project?.targetId ? '.' : t('Non configurata','Not configured')),'git-path');
        if(local)metric(t('Collegamento','Connection'),'VS Code');
        else if((target?.kind??home?.kind)==='local')metric(t('Collegamento','Connection'),t('Esecuzione sul coordinator','Execution on the coordinator'));
        else if((target?.kind??home?.kind)==='ssh'){
            const observation=target && context?.inspection?.targetId===target.id ? context.inspection : undefined;
            const status=!observation ? t('SSH non ancora verificato','SSH has not been checked yet') :
                (observation.issue ? t('Verifica SSH non riuscita','SSH check failed') : t('Runner SSH raggiunto','SSH runner reached'))+
                ' · '+new Date(observation.checkedAt).toLocaleString(options.language)+' · '+observation.durationMs+' ms';
            metric(observation ? t('Ultima verifica','Last connection check') : t('Collegamento','Connection'),status);
        }
        execution.append(heading,list);
        if(!chat && !home && target?.kind==='ssh')execution.append(message(t('Gli agenti usano la connessione SSH del coordinator verso questo server. La cartella indicata è quella configurata; la verifica SSH non certifica accesso ai file o permessi di scrittura.',
            'Agents use the coordinator SSH connection to this server. The directory shown is configured; an SSH check does not certify file access or write permissions.')));
        if(context && !options.scoped){
            const commands=el('details');commands.append(el('summary',t('Comandi autorizzati','Authorized commands')+' · '+context.commands.length));
            if(context.commands.length){const items=el('ul');for(const command of context.commands)items.append(el('li',command.label+(command.verification ? ' · '+t('Ricetta di verifica','Verification recipe') : '')));commands.append(items);}
            else commands.append(message(t('Nessun comando o ricetta di verifica configurato per questo server.','No commands or verification recipes are configured for this server.')));
            execution.append(commands);
        }
    }
    function profileForm(profile?:GitProfile) {
        const details=el('details');
        details.append(el('summary',profile ? t('Modifica o rimuovi il profilo','Edit or remove profile') : t('Aggiungi un account Git','Add Git account')));
        const form=el('form',undefined,'git-profile-form'), label=field(t('Nome del profilo','Profile name'),'text',profile?.label),
            username=field(t('Username Git','Git username'),'text',profile?.username),
            password=field(profile?.hasCredential ? t('Sostituisci il token','Replace token') : t('Token personale','Personal access token'),'password');
        password.wrap.className='git-profile-token';
        // Native credentials are collected by the extension host, never by its webview.
        const credential=el('select'),credentialLabel=el('label');
        const modes=profile
            ? [['keep',t('Conserva la credenziale attuale','Keep current credential')],['replace',t('Imposta un nuovo token','Set a new token')],['remove',t('Rimuovi il token salvato','Remove saved token')]]
            : [['replace',t('Usa un token personale','Use a personal access token')],['public',t('Senza token · repository pubblici','No token · public repositories')]];
        for(const [value,text] of modes){const option=el('option',text);option.value=value!;credential.append(option);}
        credentialLabel.append(el('span',t('Credenziale Git','Git credential')),credential);
        const nativeHint=message(t('VS Code chiederà il token in un campo protetto. Il pannello non riceve la credenziale.','VS Code will ask for the token in a protected input. The panel does not receive the credential.'));
        const syncCredential=()=>{password.wrap.hidden=api.native||credential.value!=='replace';password.input.disabled=password.wrap.hidden;password.input.required=!api.native&&credential.value==='replace';nativeHint.hidden=!api.native||credential.value!=='replace';if(credential.value!=='replace')password.input.value='';};
        credential.addEventListener('change',syncCredential);syncCredential();
        const origin=el('select');for (const value of state!.origins) {const option=el('option',value);option.value=value;origin.append(option);}
        if(profile){origin.value=profile.origin;origin.disabled=true;}
        const host=el('label');host.append(el('span',t('Servizio Git','Git service')),origin);
        label.input.required=true;username.input.required=true;
        const actions=el('div',undefined,'git-profile-actions');
        const save=el('button',t('Salva profilo','Save profile'),'button primary');save.type='submit';
        save.prepend(createIcon(doc,'check'));
        actions.append(save);
        form.addEventListener('submit',async e=>{
            e.preventDefault();if(save.disabled)return;save.disabled=true;feedback.textContent='';
            const token=password.input.value;
            password.input.value='';
            try{
                const data=await api.request<GitProfile>(profile?'PATCH':'POST',profile?'/api/git-profiles/'+profile.id:'/api/git-profiles',
                    {label:label.input.value,username:username.input.value,origin:origin.value,
                        ...(credential.value==='remove'?{token:''}:credential.value==='replace'?api.native?{requestSecret:true}:{token}:{})});
                if(!profile)await post('profile',{profileId:data.id});
                observation=undefined;await load();feedback.textContent=t('Profilo Git salvato.','Git profile saved.');
            }catch(error){feedback.textContent=error instanceof Error?error.message:t('Errore profilo.','Profile error.');}finally{save.disabled=false;}
        });
        form.append(label.wrap,host,username.wrap,credentialLabel,...(!api.native?[password.wrap]:[]),nativeHint,actions);details.append(form);
        if(profile){
            const removalButton=(title:string,action:()=>void|Promise<void>)=>{
                const control=button(title,action);
                control.classList.replace('subtle','danger');
                control.prepend(createIcon(doc,'trash'));
                return control;
            };
            const remove=removalButton(t('Rimuovi questo profilo','Remove this profile'),()=>{
                const confirm=removalButton(t('Conferma rimozione','Confirm removal'),async()=>{await api.request('DELETE','/api/git-profiles/'+profile.id);observation=undefined;await load();});
                remove.replaceWith(confirm);confirm.focus();
            });actions.append(remove);
        }
        return details;
    }
    const reasons:Record<string,[string,string]>={
        'ambiguous-target':['Un alias del target può raggiungere la stessa macchina con una radice diversa. Verifica le identità fisiche e i percorsi con l’amministratore.','A target alias may reach the same machine with a different root. Ask the administrator to verify the physical identities and paths.'],
        'ssh-target':['Il workspace è su un nodo SSH. Configura un runner compatibile per sincronizzarlo.','This workspace is on an SSH node. Configure a compatible runner to synchronize it.'],
        'GIT_MACHINE':['Verifica l’identità fisica del server prima di usare Git remoto.','Verify the server machine identity before using remote Git.'],
        'GIT_MAPPING':['Il runner e il coordinator non concordano su macchina o cartella. Verifica il collegamento del server.','Runner and coordinator disagree on the machine or directory. Verify the server connection.'],
        'RUNNER_PROTOCOL_REQUIRED':['Aggiorna il runner del server per abilitare Git remoto.','Update the server runner to enable remote Git.'],
        'ssh-unreachable':['Il server SSH non è raggiungibile. Verifica il collegamento e riprova.','The SSH server is unreachable. Check the connection and retry.'],
        'workspace-required':['Assegna un target e un percorso al progetto.','Assign a target and a directory to this project.'],
        'not-repository':['Questa cartella contiene file e non è un checkout Git. Seleziona un checkout oppure una cartella vuota per clonare.','This directory contains files and has no Git checkout. Choose a checkout or an empty directory for cloning.'],
        'linked-worktree':['I worktree collegati si gestiscono nella missione. Per il sync seleziona il checkout principale.','Manage linked worktrees in the mission. Select the primary checkout for synchronization.'],
        'custom-git-config':['La configurazione Git contiene opzioni personalizzate. Per il sync guidato scegli un checkout con configurazione standard.','This repository uses custom Git settings. Choose a checkout with standard configuration for guided sync.'],
        'operator-required':['La gestione Git richiede il ruolo operatore.','Git management requires the operator role.'],
        'workspace-unreadable':['Il coordinator non riesce a leggere la cartella assegnata.','The coordinator cannot read the assigned directory.']
    };
    async function load(){
        if(home?.notice) {
            info.replaceChildren(repositoryHeading(),message(home.notice));
            return;
        }
        if(home?.kind==='desktop') {
            const local=options.desktopGit;
            if(api.native && local && local.target.choiceId && !local.target.conversationId && local.target.path===home.root)
                info.replaceWith(local.status);
            else info.replaceChildren(repositoryHeading(),message(t('Seleziona una cartella su Questo PC in VS Code.','Select a folder on this computer in VS Code.')));
            return;
        }
        if(!project && !home?.inspection){ info.replaceChildren(repositoryHeading(),message(t('Seleziona o crea un progetto per il workspace.','Select or create a project to configure its workspace.')));return; }
        if(chat && (!options.conversationId || !options.expectedWorkspace || !options.chatPath)){
            info.replaceChildren(repositoryHeading(),message(t('Riapri la conversazione per verificare la cartella di lavoro.','Reopen the conversation to verify its working folder.')));
            return;
        }
        if(chat && project && !project.targetId){
            const local = options.desktopGit;
            if (api.native && local && local.target.conversationId===options.conversationId &&
                local.target.path===options.chatPath && local.target.userId===project.ownerId && project.editorFolder?.deviceRoot) {
                info.replaceWith(local.status);
                return;
            }
            info.replaceChildren(repositoryHeading(),message(t('Per questa cartella usa il controllo del codice sorgente di VS Code.','Use VS Code Source Control for this folder.')));
            return;
        }
        try {
            const s = chat ? await post<WorkspaceGitState>('state') : await api.request<WorkspaceGitState>('GET',home?.inspection ?? path);
            state = options.scoped || home?.inspection ? {checkout:s.checkout,canSync:false,profiles:[],origins:[],operations:[]} : s;
            render(state);
        } catch(error) {
            // A refresh may have lost the folder or the right to see it.
            state=undefined;observation=undefined;
            info.replaceChildren(repositoryHeading([[button(t('Riprova','Retry'),load),'refresh']]));
            throw error;
        }
    }
    function render(s:WorkspaceGitState){
        const c=s.checkout;
        const toolbar: WorkspaceAction[] = [];
        if(!options.scoped && (home || c.state!=='repository') && options.onBrowseRepositories)
            toolbar.push([button(t('Sfoglia repository','Browse repositories'),options.onBrowseRepositories),'folder']);
        toolbar.push([button(t('Aggiorna stato','Refresh status'),async()=>{observation=undefined;await load();}),'refresh']);
        const heading=repositoryHeading(toolbar);
        const list=el('dl',undefined,'git-details');
        function metric(label:string,value?:string){const box=el('div');box.append(el('dt',label),el('dd',value||'—'));list.append(box);}
        if(home?.directory){
            const folder=el('div'), value=el('dd',home.directory,'git-path');
            value.title=home.directory;
            folder.append(el('dt',t('Cartella','Folder')),value);
            list.append(folder);
        }
        if(c.state==='repository'){
            metric(t('Ramo','Branch'),c.branch);
            metric(t('Commit locale','Local commit'),c.head?.slice(0,12));
            metric(t('Ultimo riferimento origin','Last origin reference'),c.trackingHead?.slice(0,12));
            metric(t('File locali','Local files'),c.dirty ? (c.changedFiles ? t(`${c.changedFiles} modificati`,`${c.changedFiles} changed`) : t('Modifiche presenti','Local changes')) : t('Puliti','Clean'));
            if(c.ahead!==undefined && c.behind!==undefined)metric(t('Rispetto all’ultimo fetch','Compared with last fetch'),t(`${c.ahead} avanti · ${c.behind} indietro`,`${c.ahead} ahead · ${c.behind} behind`));
        }
        const accountsOpen=!!info.querySelector('.git-accounts > details[open]');
        info.replaceChildren(heading,list);
        if(c.repository)info.append(message(c.repository));
        const accounts=el('div',undefined,'git-accounts');
        const selected=s.profiles.find(p=>p.id===s.selectedProfileId);
        if(s.canSync){
            const settings=el('details'); settings.append(el('summary',t('Account per la sincronizzazione','Accounts for Git sync'))); settings.open=accountsOpen;
            const wrap=el('label'),sel=el('select');const empty=el('option',t('Scegli un profilo','Choose a profile'));empty.value='';sel.append(empty);
            for(const p of s.profiles){const o=el('option',p.label+' · '+p.username+' · '+new URL(p.origin).host);o.value=p.id;sel.append(o);}
            sel.value=selected?.id??'';sel.addEventListener('change',async()=>{sel.disabled=true;
                try{await post('profile',{profileId:sel.value});observation=undefined;await load();}
                catch(e){feedback.textContent=e instanceof Error?e.message:t('Errore profilo.','Profile error.');sel.value=selected?.id??'';}finally{sel.disabled=false;}});
            wrap.append(el('span',t('Profilo personale per questa cartella','Your profile for this folder')),sel);
            settings.append(wrap,profileForm());if(selected)settings.append(profileForm(selected));accounts.append(settings);
        }
        if(home?.inspection && c.state==='repository')info.append(message(t('Sola lettura. La sincronizzazione richiede una cartella associata a un progetto.',
            'Read only. Synchronization requires a folder linked to a project.')));
        if(home?.inspection && c.reason==='not-repository')info.append(message(t('La cartella non è un repository Git. Scegli un repository dalla barra laterale.',
            'This folder is not a Git repository. Select a repository from the sidebar.')));
        if(options.scoped) {
            info.append(message(t('Git è in sola lettura in questa sottocartella. La sincronizzazione è disponibile nella cartella iniziale del server.',
                'Git is read-only in this subfolder. Sync is available in the server’s starting folder.')));
            if(c.state==='empty' || c.reason==='not-repository')info.append(message(t('La cartella della chat non contiene un repository Git.','The chat folder does not contain a Git repository.')));
        }
        if(c.reason && !((options.scoped || home?.inspection) && c.reason==='not-repository')){const reason=reasons[c.reason];info.append(message(reason?t(...reason):t('Lettura Git non disponibile. Verifica il server, il runner e la cartella, poi aggiorna lo stato.','Git inspection unavailable. Check the server, runner and directory, then refresh status.')));}
        const tools=el('div',undefined,'git-operations');
        const run=async(action:string,body:Record<string,unknown>={})=>{
            const response=await post<{status:string;head?:string}>('sync',{action,profileId:selected?.id,branch:c.branch,expectedHead:c.head,repository:c.repository,...body});
            observation=undefined;await load();feedback.textContent=(response.status==='up-to-date'? t('Già aggiornato','Already up to date'):t('Operazione completata','Operation completed'))+(response.head?' · '+response.head.slice(0,12):'');
        };
        if(!options.scoped && c.state==='empty' && !c.reason)
            info.append(message(t('La cartella è vuota.','This folder is empty.')));
        if(selected && c.state==='empty'){
            const url=field(t('URL HTTPS del repository','Repository HTTPS URL'),'url'),branch=field(t('Ramo esistente','Existing branch'),'text','main');
            const clone=el('details'), fields=el('div',undefined,'git-clone');
            fields.append(url.wrap,branch.wrap,button(t('Clona nella cartella vuota','Clone into empty directory'),()=>run('clone',{repository:url.input.value,branch:branch.input.value})));
            clone.append(el('summary',t('Clona un nuovo repository','Clone a new repository')),fields);
            tools.append(clone);
        } else if(s.canSync && c.state==='repository' && !c.repository) info.append(message(t('Configura un origin HTTPS abilitato nel checkout.','Configure an allowed HTTPS origin in the checkout.')));
        else if(selected && c.state==='repository' && c.repository){
            const check=button(t('Verifica remoto','Check remote'),async()=>{
                observation=await post<Observation>('sync',{action:'inspect',profileId:selected.id});
                await load();feedback.textContent=t('Remoto osservato','Remote observed')+' · '+(observation.remoteHead.slice(0,12)||t('ramo assente','branch missing'));
            });
            tools.append(check,button(t('Fetch · aggiorna riferimenti','Fetch · update references'),()=>run('fetch')));
            if(observation?.profileId===selected.id && observation.head===c.head && observation.branch===c.branch && observation.repository===c.repository) {
                const remoteHead=observation.remoteHead;
                const pull=button(t('Ricevi · fast-forward','Pull · fast-forward'),()=>run('pull'));
                const push=button(t('Pubblica commit…','Push commit…'),()=>{
                    const box=el('div',undefined,'git-confirm');
                    const confirm=button(t('Conferma push','Confirm push'),()=>run('push',{expectedRemoteHead:remoteHead,confirm:true}));
                    const cancel=button(t('Annulla','Cancel'),()=>{box.replaceWith(push);push.focus();});
                    const directory=home?.directory ?? (chat ? options.chatPath :
                        options.execution?.projectId===project?.id ? options.execution?.directory : undefined);
                    if (directory) box.append(el('div',directory,'git-path'));
                    box.append(message(selected.label+' · '+c.repository+' · '+c.branch+' · '+(remoteHead.slice(0,12)||t('Nuovo ramo remoto','New remote branch'))+' → '+c.head?.slice(0,12)),cancel,confirm);
                    push.replaceWith(box);
                    cancel.focus();
                });
                pull.disabled=!!c.dirty||!remoteHead||remoteHead===c.head;push.disabled=!!c.dirty||remoteHead===c.head||!!c.splitPushUrl;tools.append(pull,push);
                if(c.splitPushUrl)info.append(message(t('La destinazione push configurata è diversa da origin. Per questa configurazione pubblica dall’editor.','Push and fetch destinations differ. Publish this configuration from the editor.')));
            }
        }
        if(c.recentCommits?.length){
            const history=el('details',undefined,'git-commits'),rows=el('ol');
            history.append(el('summary',t('Commit recenti','Recent commits')+' · '+c.recentCommits.length),rows);
            for(const commit of c.recentCommits){
                const row=el('li');
                row.append(el('code',commit.id.slice(0,10)),el('span',commit.subject),el('time',new Date(commit.date).toLocaleDateString(options.language)));
                rows.append(row);
            }
            info.append(history);
        }
        if(s.operations.length) {
            const history=el('details'),rows=el('ol');history.append(el('summary',t('Ricevute di sincronizzazione','Sync receipts')),rows);
            for(const op of s.operations){const row=el('li',op.action+' · '+op.branch+' · '+op.status+' · '+op.expected.slice(0,12));
                if(op.status==='uncertain' && selected){
                    const note=field(t('Evidenza dell’ispezione','Inspection evidence'));
                    const actions=el('div',undefined,'git-reconcile');
                    actions.append(note.wrap,button(t('Conferma arresto e verifica commit','Confirm executor stopped and check commit'),()=>run('reconcile',{operationId:op.id,executorStopped:true,note:note.input.value})));
                    row.append(actions);
                }
                rows.append(row);}
            info.append(history);
        }
        if(tools.childElementCount)info.append(tools);
        if(s.canSync)info.append(accounts);
    }
    renderExecution();info.append(repositoryHeading(),message(t('Lettura del workspace…','Reading workspace…')));
    const ready = load().catch(error=>{feedback.textContent=error instanceof Error ? error.message : t('Workspace non disponibile.','Workspace unavailable.');});
    return Object.assign(panel,{ready});
}
