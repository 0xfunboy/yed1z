import type { Approval, ChatMessageAction, Run } from '../../src/contracts.ts';
import { activeRunStatuses } from '../agents/status.ts';
import type { ViewControls } from '../ui/controls.ts';
import { describeAction, selectors } from './action-description.ts';
import { withReconciliations } from './operation-summary.ts';

type Controls = Pick<ViewControls,'el'|'time'|'document'>;

// Deliberately narrow. Never swallow a request to check, change, retry or resume.
export function asksForWorkStatus(text:string) {
    if(text.length>100) return false;
    const request=text.trim().replace(/\s+/gu,' ').replace(/ +([?!.])/gu,'$1');
    return /^(?:(?:adesso|ora) )?(?:(?:come (?:va|procede)(?: |[,?!.]+ ?))?(?:hai|ha|avete) finito|a che punto (?:siamo|sei|è)|quanto manca|(?:stato|avanzamento) (?:del lavoro|dei download|del download|della build)|come (?:va|procede)|are you done|is it done|how far along are you|how is it going|download status|work status)(?: adesso| ora)?[?!.]*$/iu.test(request);
}

const isDownload=(a:ChatMessageAction)=>a.kind==='tool' && describeAction(a,true).tool==='download_file';

// An old turn can't answer a fresh question about an external script. Only
// offer the download snapshot if the coordinator actually recorded that tool.
export function hasWorkStatus(text:string,run:Run) {
    if (/\bdownload\b/iu.test(text)) return run.tasks.some(task=>task.actions?.some(isDownload));
    return activeRunStatuses.has(run.status);
}

function executionNotice(run:Run,en:boolean,transferring:boolean) {
    const spec=run.spec;
    if (spec?.editorWorkspace || spec?.editorChatFolder) return;
    if (transferring) return en
        ? 'YED1Z downloads continue on the server when you close the terminal, VS Code or the browser. Approvals can expire.'
        : 'I download di YED1Z proseguono sul server se chiudi il terminale, VS Code o il browser. Le conferme possono scadere.';
    if (spec?.terminal) return;
    if (spec?.serverScope || spec?.serverId || spec?.targetId) return en
        ? 'Server · You can close VS Code or the browser. Approvals can expire.'
        : 'Server · Puoi chiudere VS Code o il browser. Le conferme possono scadere.';
}

// Only display a bounded runner measurement for an identified, live operation.
// A rounded percentage is never used to infer success or publication.
const MiB=1024**2;
const size=(bytes:number)=>bytes<1024 ? bytes+' B' : bytes<MiB ? (bytes/1024).toFixed(1)+' KiB'
    : bytes<1024*MiB ? (bytes/MiB).toFixed(1)+' MiB' : (bytes/(1024*MiB)).toFixed(2)+' GiB';
type Sample={read:number,total?:number,speed?:number,phase?:'verification'|'resume'|'retry',wait?:number};
function downloadMeasurement(a:ChatMessageAction):Sample|undefined {
    if (!a.output || a.status!=='running' || describeAction(a,true).tool!=='download_file') return;
    const retry=/^Download .+ · nuovo tentativo tra (\d{1,5}) s · (\d{1,12}) byte ricevuti$/u.exec(a.output);
    if(retry) return {phase:'retry',read:Number(retry[2]),wait:Number(retry[1])};
    const prefix=/^Download .+ · (\d{1,12})(?: \/ (\d{1,12}))? byte (?:ricevuti|confermati)(?: · [<>]?\d{1,3}\.\d%)?(?: · (\d{1,9}\.\d\d) MiB\/s)?$/u.exec(a.output);
    if(prefix) {
        const read=Number(prefix[1]),total=Number(prefix[2]);
        if(read>total)return;
        return {read,total,speed:Number(prefix[3])};
    }
    const check=/^Download .+ · verifica SHA-256 su disco · (\d{1,12}) byte$/u.exec(a.output);
    if(check) return {phase:'verification',read:Number(check[1])};
    const resume=/^Download .+ · verifica di (\d{1,12}) byte prima della ripresa$/u.exec(a.output);
    if(resume) return {phase:'resume',read:Number(resume[1])};
    const match=/^Download .+ · (\d{1,9}\.\d) MiB(?: \/ (\d{1,9}\.\d) MiB · (\d{1,3}\.\d)%)?(?: · (\d{1,9}\.\d\d) MiB\/s)?$/u.exec(a.output);
    if (!match) return;
    const [,read,total,percent,speed]=match;
    if (total && (Number(read)>Number(total) || Number(percent)>100)) return;
    return {read:Number(read)*MiB,total:Number(total)*MiB,speed:Number(speed)};
}

export function transferSample(a:ChatMessageAction,en=false,now=Date.now()) {
    if (!a.output || a.status!=='running') return;
    const elapsed=now-Date.parse(a.measuredAt??'');
    const fresh=elapsed>=0 && elapsed<45_000;
    const stale=elapsed>=45_000 ? ' · '+(en?'last reading ':'ultimo dato ')+Math.floor(elapsed/1000)+(en?' s ago':' s fa') : '';
    const tool=describeAction(a,true).tool;
    if (tool==='inspect_file' || tool==='download_file' && a.output.startsWith('SHA-256 · ')) {
        const hash=/^SHA-256 · (\d{1,12}) \/ (\d{1,12}) byte$/u.exec(a.output);
        if(hash && Number(hash[1])<=Number(hash[2])) return 'SHA-256 · '+size(Number(hash[1]))+' / '+size(Number(hash[2]))+stale;
        return;
    }
    if (tool==='download_file' && a.output.endsWith(' · in attesa di uno spazio libero'))
        return en?'Waiting for a transfer slot':'In attesa di uno slot di trasferimento';
    const sample=downloadMeasurement(a);
    if (!sample) return;
    const {read,total,speed=0,phase,wait}=sample;
    if(phase==='verification') return (en?'Verifying SHA-256 on disk':'Verifica SHA-256 su disco')+' · '+size(read)+stale;
    if(phase==='resume') return (en?'Checking partial file before resuming':'Verifica del parziale prima della ripresa')+' · '+size(read)+stale;
    if(phase==='retry') {
        const left=fresh && wait ? wait-Math.floor(elapsed/1000) : 0;
        return (en?'Retry scheduled':'Nuovo tentativo previsto')+(left>0?(en?' in ':' tra ')+left+' s':'')+' · '+size(read)+stale;
    }
    const ratio=total ? 100*read/total : 0;
    const percent=ratio>0 && ratio<0.1 ? '<0.1' : ratio>99.9 && ratio<100 ? '>99.9' : ratio.toFixed(1);
    const eta=total && speed>0 && read<total ? Math.ceil((total-read)/(speed*MiB)) : 0;
    const rate=fresh && speed>0 ? ' · '+speed.toFixed(2)+' MiB/s'+(eta?' · ≈ '+(eta>=120?Math.ceil(eta/60)+' min':eta+' s'):'') : '';
    return size(read)+(total?' / '+size(total)+' · '+percent+'%':'')+rate+stale;
}

function totals(files:ChatMessageAction[],en:boolean,active:boolean) {
    let checked=0,received=0,published=0,known=true;
    for(const a of files) {
        const bytes=a.observation?.fileBytes;
        if (bytes && a.evidenceId && ['succeeded','completed'].includes(a.status??'')) {
            if (a.observation?.checksumVerified) checked+=bytes;
            if (a.observation?.fileChange==='created') published+=bytes;
        } else if (a.status==='succeeded' || a.status==='completed') known=false;
        else if (active) received+=downloadMeasurement(a)?.read??0;
    }
    if (!checked && !received && !published) return;
    return [!known && (en?'Known samples':'Dati disponibili'),
        received>0 && (en?'In progress':'In corso')+' ≈ '+size(received),
        published>0 && (en?'Saved':'Salvati')+' '+size(published),
        checked>0 && (en?'SHA-256 verified':'SHA-256 verificato')+' · '+size(checked)
    ].filter(Boolean).join(' · ');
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
    const title=deliveryLabel(run,en);
    const recorded=withReconciliations(run.tasks.flatMap(t=>t.actions??[]),run)??[];
    const files=recorded.filter(isDownload);
    const notice=active && executionNotice(run,en,files.some(a=>a.status==='running'));
    const done=files.filter(a=>a.evidenceId&&(a.status==='succeeded'||a.status==='completed')).length;
    const expired=files.filter(a=>a.status==='expired').length;
    const text=files.length ? (en?'Completed downloads':'Download completati')+' · '+done+'/'+files.length :
        active ? (en?'In progress':'In corso') : run.status==='succeeded' ? (en?'Turn ended':'Turno concluso') : (en?'Turn interrupted':'Turno interrotto');
    box.append(ui.el('strong','',text));
    const bytes=totals(files,en,active);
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
