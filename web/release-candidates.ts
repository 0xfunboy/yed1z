import type { Project } from '../src/contracts.ts';
import type { CandidateSummary, ReleaseProfile } from '../src/release-candidates.ts';
import type { ClientApi } from './api.ts';
import { prepareSelectLabel } from './ui/select.ts';
import { workspaceHeading } from './ui/workspace-heading.ts';

export function releaseProfileEditor(doc:Document,en:boolean,project:Project|undefined,projects:Project[]){
    const t=(it:string,english:string)=>en?english:it;
    const root=doc.createElement('details');root.className='advanced rc-profile';
    const title=doc.createElement('summary');title.textContent=t('Versioni candidate, moduli e revisione','Release candidates, modules and review');root.append(title);
    const explanation=doc.createElement('p');explanation.className='fine-print';
    explanation.textContent=t('Una versione candidata al rilascio (RC) collega una revisione del codice ai test e alle prove delle sue missioni. È facoltativa.', 'A release candidate (RC) links a specific revision of the code with its mission tests and evidence. It is optional.');
    root.append(explanation);
    const field=(name:string,control:HTMLElement)=>{const l=doc.createElement('label');l.append(name,control);return l;};
    const check=doc.createElement('input');check.type='checkbox';check.checked=!!project?.releaseProfile;
    root.append(field(t('Condividi la distinta verificata con i membri del progetto','Share the verified manifest with project members'),check));
    const body=doc.createElement('div'),label=doc.createElement('input'),critical=doc.createElement('textarea'),rows=doc.createElement('div');
    label.maxLength=100;label.value=project?.releaseProfile?.label??project?.name??'';
    critical.value=project?.releaseProfile?.reviewPaths.join('\n')??'';
    body.append(field(t('Nome della versione candidata','Release candidate name'),label),field(t('File critici da leggere, uno per riga','Critical files to read, one per line'),critical),rows);
    const button=(text:string,act:()=>void)=>{const b=doc.createElement('button');b.type='button';b.className='button small subtle';b.textContent=text;b.onclick=act;return b;};
    function add(m?:ReleaseProfile['modules'][number]){
        const row=doc.createElement('fieldset'),name=doc.createElement('input'),path=doc.createElement('input'),origin=doc.createElement('select');
        prepareSelectLabel(origin);
        const self=doc.createElement('option');self.textContent=t('Questo progetto','This project');self.value='';origin.append(self);
        for(const p of projects.filter(p=>p.id!==project?.id)){const o=doc.createElement('option');o.value=p.id;o.textContent=p.name;origin.append(o);}
        name.value=m?.name??'';path.value=m?.path??'';origin.value=m?.originProjectId===project?.id?'':m?.originProjectId??'';
        if(m && m.originProjectId!==project?.id && !projects.some(p=>p.id===m.originProjectId)){
            const old=doc.createElement('option');old.value=m.originProjectId;old.textContent=t('Origine non accessibile','Origin unavailable');origin.append(old);origin.value=old.value;
        }
        row.append(field(t('Nome comune del modulo','Shared module name'),name),field(t('Percorso nel repository','Path in repository'),path),
            field(t('Progetto che pubblica il modulo','Module publisher project'),origin),button(t('Rimuovi modulo','Remove module'),()=>row.remove()));rows.append(row);
    }
    project?.releaseProfile?.modules.forEach(add);
    body.append(button(t('Aggiungi modulo','Add module'),()=>add()));
    const hint=doc.createElement('p');hint.className='fine-print';hint.textContent=t('Scegli un worktree Git locale e almeno una ricetta di integrazione. La revisione deve documentare la lettura dei file critici sul candidato.','Choose a local Git worktree and an integration recipe. Reviewers must record reads of the critical files on that candidate.');
    body.append(hint);root.append(body);body.hidden=!check.checked;check.onchange=()=>{body.hidden=!check.checked;};
    return {root,value:()=>check.checked?{label:label.value.trim(),reviewPaths:critical.value.split('\n').map(p=>p.trim()).filter(Boolean),
        modules:[...rows.querySelectorAll('fieldset')].map(row=>{const [name,path]=row.querySelectorAll('input');return {name:name.value.trim(),path:path.value.trim(),originProjectId:row.querySelector('select')!.value};})}:project?.releaseProfile?null:undefined};
}

export function releaseCandidatesPanel(doc:Document,api:Pick<ClientApi,'request'>,project:Project,en:boolean,canPublish:boolean){
    const t=(it:string,english:string)=>en?english:it,root=doc.createElement('section');root.className='git-section rc-ledger';
    const el=<K extends keyof HTMLElementTagNameMap>(tag:K,text:string)=>{const node=doc.createElement(tag);node.textContent=text;return node;};
    const button=(label:string,act:()=>void)=>{const b=el('button',label);b.className='button small subtle';b.type='button';b.onclick=act;return b;};
    const path='/api/projects/'+encodeURIComponent(project.id)+'/candidates',cards=el('div',''),status=el('p','');status.className='fine-print';status.setAttribute('role','status');
    let serial=0,next:number|null=null;const more=button(t('Altre versioni candidate','More candidates'),()=>void load(true));
    function card(item:CandidateSummary){
        const b=item.bill,node=el('article','');node.className='git-section';
        node.append(el('h4',b.label),el('p',t('Base','Base')+' '+b.baseCommit.slice(0,12)+' → '+b.candidateCommit.slice(0,12)),
            el('p',t('Artefatto verificato','Verified artifact')+' · '+b.artifactDigest),el('p',b.integrationTests.map(test=>test.recipeId).join(' · ')+' · '+item.verifiedAt));
        for(const m of b.modules){
            const state=item.moduleStates.find(s=>s.module===m.name)!;
            const text=state.state==='tested'?t('Testato','Tested'):state.state==='update-available'?t('Nuova versione da integrare','New version pending integration'):t('Origine non accessibile','Origin unavailable');
            const row=el('div','');row.className='rc-module';
            row.append(el('p',m.name+' · '+m.path+' · '+m.objectId.slice(0,12)+' · '+text));
            if(canPublish && item.promotedRef && m.originProjectId===project.id){
                const action=button(t('Pubblica versione modulo','Publish module version'),async()=>{
                    action.disabled=true;
                    try {const response=await api.request<{impacted:Array<{label:string;state:string}>}>('POST',path,{module:m.name,runId:b.runId,billDigest:b.digest,expectedRevision:state.currentRevision});
                        await load(false);status.textContent=t('Versioni candidate interessate','Affected candidates')+' · '+response.impacted.map(rc=>rc.label+' ('+(rc.state==='tested'?t('testata','tested'):t('verifica pendente','pending verification'))+')').join(', ');
                    }catch(e){status.textContent=e instanceof Error?e.message:String(e);}finally{action.disabled=false;}
                });row.append(action);
            }
            node.append(row);
        }
        const details=el('details','');details.append(el('summary',t('Distinta, commit e prove','Manifest, commits and evidence')),el('pre',JSON.stringify(b,null,2)));node.append(details);return node;
    }
    async function load(append:boolean){
        const token=++serial;
        try{
            const result=await api.request<{items:CandidateSummary[];nextCursor:number|null}>('GET',path+(append&&next?'?before='+next:''));
            if(token!==serial)return;
            if(!append)cards.replaceChildren();
            cards.append(...result.items.map(card));next=result.nextCursor;more.hidden=!next;
            status.textContent=cards.childElementCount?'':t('Nessun candidato verificato. Puoi configurare una versione candidata nelle impostazioni del progetto.','No verified candidates. You can configure a release candidate in project settings.');
        }catch(e){if(token===serial)status.textContent=e instanceof Error?e.message:String(e);}
    }
    const heading=workspaceHeading(doc,'layers',t('Candidati e moduli condivisi','Candidates and shared modules'),
        [[button(t('Aggiorna candidati','Refresh candidates'),()=>void load(false)),'refresh']]);
    more.hidden=true;
    root.append(heading,cards,more,status);
    return Object.assign(root,{ready:load(false)});
}
