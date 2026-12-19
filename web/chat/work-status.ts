import type { Approval, ChatMessageAction, Run } from '../../src/contracts.ts';
import { activeRunStatuses } from '../agents/status.ts';
import type { ViewControls } from '../ui/controls.ts';
import { describeAction, selectors } from './action-description.ts';
import { withReconciliations } from './operation-summary.ts';

type Controls = Pick<ViewControls,'el'|'time'|'document'>;

// Deliberately narrow. Never swallow a request to check, change, retry or resume.
export function asksForWorkStatus(text:string) {
    return text.length<=100 && /^(?:(?:adesso|ora) )?(?:(?:hai|ha|avete) finito|a che punto (?:siamo|sei|è)|quanto manca|(?:stato|avanzamento) (?:del lavoro|dei download|del download|della build)|come procede|are you done|is it done|how far along are you|how is it going|download status|work status)(?: adesso| ora)?[?!.]*$/iu.test(text.trim().replace(/\s+/gu,' ').replace(/ +([?!.])/gu,'$1'));
}

export function executionNotice(run:Run,en:boolean) {
    const spec=run.spec;
    if (spec?.editorWorkspace || spec?.editorChatFolder) return en
        ? 'This PC · Keep VS Code open for local tools'
        : 'Questo PC · Tieni aperto VS Code per gli strumenti locali';
    if (spec?.serverScope || spec?.serverId || spec?.targetId) return en
        ? 'Server · You can close VS Code or the browser. Approvals can expire.'
        : 'Server · Puoi chiudere VS Code o il browser. Le conferme possono scadere.';
}

// Only display a bounded runner measurement for an identified, live operation.
// A rounded percentage is never used to infer success or publication.
const MiB=1024**2;
const size=(bytes:number)=>(bytes/MiB).toFixed(1)+' MiB';
function downloadMeasurement(a:ChatMessageAction) {
    if (!a.output || a.status!=='running' || describeAction(a,true).tool!=='download_file') return;
    const prefix=/^Download .+ · (\d{1,12})(?: \/ (\d{1,12}))? byte confermati(?: · (\d{1,9}\.\d\d) MiB\/s)?$/u.exec(a.output);
    if(prefix) {
        const read=Number(prefix[1])/MiB,total=Number(prefix[2])/MiB;
        if(total && read>total)return;
        return {read,total,percent:total?(100*read/total).toFixed(1):undefined,speed:Number(prefix[3])};
    }
    const match=/^Download .+ · (\d{1,9}\.\d) MiB(?: \/ (\d{1,9}\.\d) MiB · (\d{1,3}\.\d)%)?(?: · (\d{1,9}\.\d\d) MiB\/s)?$/u.exec(a.output);
    if (!match) return;
    const [,read,total,percent,speed]=match;
    if (total && (Number(read)>Number(total) || Number(percent)>100)) return;
    return {read:Number(read),total:Number(total),percent,speed:Number(speed)};
}

export function transferSample(a:ChatMessageAction,en=false,now=Date.now()) {
    if (!a.output || a.status!=='running') return;
    const elapsed=now-Date.parse(a.measuredAt??'');
    const fresh=elapsed>=0 && elapsed<45_000;
    const stale=elapsed>=45_000 ? ' · '+(en?'last reading ':'ultimo dato ')+Math.floor(elapsed/1000)+(en?' s ago':' s fa') : '';
    if (describeAction(a,true).tool==='inspect_file') {
        const hash=/^SHA-256 · (\d{1,12}) \/ (\d{1,12}) byte$/u.exec(a.output);
        if(hash && Number(hash[1])<=Number(hash[2])) return 'SHA-256 · '+size(Number(hash[1]))+' / '+size(Number(hash[2]))+stale;
        return;
    }
    if (describeAction(a,true).tool==='download_file' && a.output.endsWith(' · in attesa di uno spazio libero'))
        return en?'Waiting for a transfer slot':'In attesa di uno slot di trasferimento';
    const sample=downloadMeasurement(a);
    if (!sample) return;
    const {read,total,percent,speed}=sample;
    const eta=total && speed>0 && read<total ? Math.ceil((total-read)/speed) : 0;
    const rate=fresh && speed>0 ? ' · '+speed.toFixed(2)+' MiB/s'+(eta?' · ≈ '+(eta>=120?Math.ceil(eta/60)+' min':eta+' s'):'') : '';
    return read.toFixed(1)+' MiB'+(percent?' / '+total.toFixed(1)+' MiB · '+percent+'%':'')+rate+stale;
}

function totals(files:ChatMessageAction[],en:boolean) {
    let checked=0,received=0,known=true;
    for(const a of files) {
        const bytes=a.observation?.fileBytes;
        if (bytes && a.evidenceId && ['succeeded','completed'].includes(a.status??'')) {
            if (a.observation?.checksumVerified) checked+=bytes;
            if (a.observation?.fileChange==='created') received+=bytes;
        } else if (a.status==='succeeded' || a.status==='completed') known=false;
        else received+=(downloadMeasurement(a)?.read??0)*MiB;
    }
    if (!checked && !received) return;
    return (!known ? (en?'Known samples · ':'Dati disponibili · '):'')+(en?'Received':'Ricevuti')+' ≈ '+size(received)+(checked || known ? ' · '+(en?'Verified':'Verificati')+' '+size(checked) : '');
}

export function deliveryLabel(run:Run,en:boolean) {
    const delivery=run.delivery;
    if (!delivery || !delivery.expected) return;
    const label=delivery.status==='verified' ? (en?'Delivery verified':'Consegna verificata')
        : delivery.status==='blocked' ? (en?'Action required':'Intervento richiesto')
        : delivery.status==='partial' ? (en?'Partial delivery':'Consegna parziale')
        : (en?'Verified results':'Risultati verificati');
    return label+' · '+delivery.verified+'/'+delivery.expected;
}

// Draft suggestions only. Never infer a download from model text or reuse an
// approval. A later proposal, refusal or effect for the same path wins.
export function expiredDownloadPaths(run:Run, approvals:readonly Approval[], history:readonly Run[]) {
    const wanted=new Set<string>(), excluded=new Set<string>();
    for(const entry of [run,...history]) {
        if(entry!==run && (entry.id===run.id || entry.ownerId!==run.ownerId || entry.projectId!==run.projectId ||
            entry.conversationId!==run.conversationId || entry.createdAt<run.createdAt)) continue;
        const actions=withReconciliations(entry.tasks.flatMap(task=>task.actions??[]),entry,approvals) ?? [];
        for(const action of actions) {
            if(action.kind!=='tool' || describeAction(action,false).tool!=='download_file') continue;
            const path=selectors(action.invocation).get('path');
            if(typeof path!=='string' || !path || /[\p{Cc}\p{Cf}…]|\[redacted\]/iu.test(path) ||
                path.split(/[\\/]/u).some(part=>!part || part==='.' || part==='..')) continue;
            if(entry===run && action.status==='expired') wanted.add(path);
            else excluded.add(path);
        }
    }
    for(const a of approvals) {
        if(a.runId===run.id && a.status!=='expired' && a.download) excluded.add(a.download.path);
    }
    return [...wanted].filter(path=>!excluded.has(path));
}

export function workStatus(ui:Controls,run:Run,en:boolean,review?:()=>void) {
    const box=ui.el('section','work-snapshot');
    const active=activeRunStatuses.has(run.status);
    const notice=active && executionNotice(run,en);
    const title=deliveryLabel(run,en);
    const recorded=withReconciliations(run.tasks.flatMap(t=>t.actions??[]),run)??[];
    const files=recorded.filter(a=>describeAction(a,active).tool==='download_file'&&a.kind==='tool');
    const done=files.filter(a=>a.evidenceId&&(a.status==='succeeded'||a.status==='completed')).length;
    const expired=files.filter(a=>a.status==='expired').length;
    const text=files.length ? (en?'Completed downloads':'Download completati')+' · '+done+'/'+files.length :
        active ? (en?'In progress':'In corso') : run.status==='succeeded' ? (en?'Turn ended':'Turno concluso') : (en?'Turn interrupted':'Turno interrotto');
    box.append(ui.el('strong','',text));
    const bytes=totals(files,en);
    if (bytes) box.append(ui.el('p','transfer-sample',bytes));
    if(title)box.append(ui.el('p','',title));
    if(notice)box.append(ui.el('p','work-location',notice));
    if(expired)box.append(ui.el('p','work-warning',(en?'Expired approvals':'Conferme scadute')+' · '+expired+'. '+(en?'These files need fresh approval.':'Per questi file serve una nuova autorizzazione.')));
    if(review) {
        const button=ui.el('button','button small subtle review-expired',en?'Review missing files':'Rivedi i mancanti');
        button.type='button';
        button.onclick=review;
        box.append(button,ui.el('small','fine-print',en?'Prepare a draft for expired requests only. Review it before sending.'
            :'Prepara una bozza per le sole richieste scadute. Potrai modificarla prima di inviarla.'));
    }
    const items=ui.el('ul');
    for (const a of recorded) {
        const isFile=files.includes(a);
        if (!isFile && (!active || !['running','inProgress','awaiting_approval','dispatched','pending'].includes(a.status??''))) continue;
        const line=ui.el('li');
        const file=isFile && selectors(a.invocation).get('path');
        const state=a.status??'';
        const labels:Record<string,string> = en
            ? {succeeded:'Completed',completed:'Completed',expired:'Expired',failed:'Failed',denied:'Denied',awaiting_approval:'Awaiting approval',pending:'Queued',running:'Running',dispatched:'Dispatched',inProgress:'Running'}
            : {succeeded:'Completato',completed:'Completato',expired:'Scaduta',failed:'Errore',denied:'Rifiutato',awaiting_approval:'Da approvare',pending:'In coda',running:'In corso',dispatched:'Inviato',inProgress:'In corso'};
        const status=(!active && ['running','inProgress','pending','awaiting_approval','dispatched'].includes(state))||!Object.hasOwn(labels,state)
            ? (en?'Check outcome':'Da verificare') : labels[state];
        line.append(ui.el('code','',file ? String(file) : a.title),ui.el('span','', active && transferSample(a,en) || (isFile && a.observation?.fileBytes ? status+" · "+size(a.observation.fileBytes) : status)));
        items.append(line);
    }
    if(items.childElementCount)box.append(items);
    else if(active)box.append(ui.el('p','',run.phase));
    if(run.delivery?.items.length) {
        const list=ui.el('ul');
        for(const item of run.delivery.items) {
            if(item.kind==='download' && files.length)continue;
            const label=item.status==='verified'?(en?'Verified':'Verificato'):(en?'Not verified':'Da verificare');
            const row=ui.el('li');
            row.append(ui.el('span','',item.label),ui.el('span','',label));
            list.append(row);
        }
        if(list.childElementCount)box.append(list);
    }
    box.append(ui.el('small','fine-print',(en?'Last saved update':'Ultimo aggiornamento registrato')+' · '+new Date(run.updatedAt).toLocaleString(en?'en-GB':'it-IT')));
    return box;
}
