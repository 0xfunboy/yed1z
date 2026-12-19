import type { Approval, Run } from '../../src/contracts.ts';
import { ApiError } from '../api.ts';
import type { ViewControls } from '../ui/controls.ts';
import { openDialog } from '../ui/dialog.ts';

type Download = NonNullable<Approval['download']> & {
  id:string; runId:string; operationId:string; digest:string; destination:string; expiresAt:string;
};

// Only the coordinator can designate an approval as a pinned download. A tool
// caption, model text or an old untyped approval never grants this shortcut.
export function pendingDownload(a:Approval, run?:Run):Download | undefined {
  const d=a.download;
  if (!d || a.status!=='pending' || a.kind!=='write' || !a.digest || !a.operationId ||
      !(Date.parse(a.expiresAt)>Date.now()) || !/^[a-f0-9]{64}$/i.test(d.sha256) ||
      !run || run.mode!=='chat' || run.id!==a.runId || run.projectId!==a.projectId || run.ownerId!==a.ownerId ||
      run.spec?.targetId!==d.targetId) return;
  try {
    const source=new URL(d.url);
    if (source.protocol!=='https:' || source.username || source.password || source.search || source.hash) return;
  } catch { return; }
  const op=run.operations?.find(item=>item.id===a.operationId);
  const destination=op?.resource?.path;
  if (!op || op.state!=='awaiting_approval' || op.kind!=='write' || op.taskId!==a.taskId ||
      !op.approvalIds?.includes(a.id) || !destination?.endsWith('/'+d.workspace+'/'+d.path)) return;
  return {id:a.id,runId:a.runId,operationId:op.id,digest:a.digest,destination,expiresAt:a.expiresAt,
    targetId:d.targetId,workspace:d.workspace,path:d.path,url:d.url,sha256:d.sha256};
}

export function downloadGroups(files:Download[]):Download[][] {
  const groups=new Map<string,Download[]>();
  for (const file of files) {
    const group=groups.get(file.runId) ?? [];
    group.push(file);
    groups.set(file.runId,group);
  }
  return [...groups.values()].filter(group=>group.length>1 &&
    new Set(group.map(d=>d.destination)).size===group.length &&
    new Set(group.map(d=>d.id)).size===group.length &&
    new Set(group.map(d=>d.operationId)).size===group.length);
}

export function downloadCapacityNote(en:boolean) {
  return en ? 'Size is checked after approval when the source reports it. Up to 256 GiB per file. The runner keeps 4 GiB free and checks reservations for concurrent resumable transfers.'
    : 'La dimensione si verifica dopo il consenso, se comunicata dalla fonte. Massimo 256 GiB per file. Il runner mantiene liberi 4 GiB e controlla le prenotazioni dei trasferimenti riprendibili simultanei.';
}

interface Review {
  root:HTMLElement;
  ui:ViewControls;
  files:Download[];
  server:string;
  current:(id:string)=>Download | undefined;
  approve:(id:string)=>Promise<Approval | undefined>;
  refresh:(confirmation?:string)=>Promise<void>;
}

// Snapshot the visible files. Refreshes can invalidate entries but must never
// extend the user's decision to later requests, even in the same turn.
export function downloadReviewButton({root,ui,files,server,current,approve,refresh}:Review) {
  const {el,button,t}=ui;
  const en=ui.document.documentElement.lang==='en';
  const review=button(en ? 'Review '+files.length+' downloads' : 'Rivedi '+files.length+' download',()=>{
    if (!review.isConnected) return;
    const {dialog,body}=openDialog(root,{
      title:en?'Review '+files.length+' downloads':'Verifica '+files.length+' download',
      description:en?'Only the files listed here. Each file must match its expected SHA-256. No files will be executed.'
        :'Solo i file elencati qui. Ogni file deve corrispondere al suo SHA-256 atteso. Nessun file verrà eseguito.',
      closeLabel:t('Chiudi'), className:'download-review-dialog',
    });
    const target=el('strong','download-review-server',server);
    target.prepend(ui.icon('server'));
    const list=el('ol','download-review-files');
    const rows=files.map(file=>{
      const row=el('li');
      const heading=el('div','inline-approval-heading');
      const status=el('span','fine-print',(en?'Expires ':'Scade ')+ui.dateTime(file.expiresAt));
      const label=el('label','download-review-select');
      const include=el('input');
      include.type='checkbox'; include.checked=true;
      include.setAttribute('aria-label',(en?'Include ':'Includi ')+file.destination);
      label.append(include,el('bdi','',file.path.split('/').at(-1)));
      heading.append(label,status);
      const folder=el('div','download-review-folder');
      folder.append(ui.icon('folder'),el('bdi','',file.destination.slice(0,file.destination.lastIndexOf('/')+1)));
      folder.title=file.destination;
      const details=el('details','inline-approval-preview');
      const summary=el('summary','fine-print',(en?'Source':'Origine')+' · '+new URL(file.url).hostname+' · SHA-256');
      const fields=el('dl');
      for (const [label,value] of [['URL',file.url],['SHA-256',file.sha256]]) {
        const valueNode=el('dd','',value);
        valueNode.dir='ltr';
        fields.append(el('dt','fine-print',label),valueNode);
      }
      details.append(summary,fields);
      row.append(heading,folder,details);
      list.append(row);
      return {file,status,include};
    });
    const result=el('p','fine-print');
    result.setAttribute('role','status');
    result.textContent=en?'New requests will require a separate decision.'
      :'Le nuove richieste richiederanno una decisione separata.';
    const footer=el('footer','download-review-footer');
    const actions=el('div','dialog-actions');
    const cancel=button(t('Annulla'),()=>dialog.close(),{className:'button subtle'});
    const confirm=button(en?'Approve '+files.length+' downloads':'Approva '+files.length+' download',async()=>{
      if (!dialog.open || !confirm.isConnected) return;
      const selected=rows.filter(row=>row.include.checked);
      if(!selected.length) return;
      for(const row of rows) row.include.disabled=true;
      confirm.remove();
      cancel.textContent=t('Chiudi');
      cancel.focus();
      result.textContent=en?'Sending decisions…':'Invio delle decisioni…';
      const expired=en?'Expired':'Scaduta';
      const unavailable=en?'No longer available':'Non più disponibile';
      const unknown=en?'Decision unconfirmed':'Decisione non confermata';
      const decisions=await Promise.all(selected.map(async({file,status})=>{
        status.className='inline-approval-status';
        if (Date.parse(file.expiresAt)<=Date.now()) { status.textContent=expired; return false; }
        if (JSON.stringify(file)!==JSON.stringify(current(file.id))) { status.textContent=unavailable; return false; }
        status.textContent=en?'Sending…':'Invio…';
        try {
          const receipt=await approve(file.id);
          if (receipt?.status==='approved' && receipt.id===file.id && receipt.operationId===file.operationId &&
              receipt.runId===file.runId && receipt.digest===file.digest) {
            status.className='fine-print';
            status.textContent=en?'Approved':'Approvata';
            return true;
          }
          status.textContent=unknown;
        } catch (error) {
          status.textContent=error instanceof ApiError && error.code==='EXPIRED' ? (en?'Closed or expired':'Chiusa o scaduta') : unknown;
        }
        return false;
      }));
      const count=decisions.filter(Boolean).length;
      const message=en?'Approvals confirmed · '+count+' of '+selected.length:'Approvazioni confermate · '+count+' su '+selected.length;
      if (count===selected.length) dialog.close();
      else {
        result.textContent=message+(en?'. Check remaining requests in chat.':'. Controlla in chat le richieste rimaste.');
        dialog.scrollTop=body.scrollTop=0;
      }
      await refresh(dialog.open ? undefined : message);
    },{className:'button primary'});
    for(const {include} of rows) include.onchange=()=>{
      const count=rows.filter(row=>row.include.checked).length;
      confirm.disabled=!count;
      confirm.textContent=en?'Approve '+count+(count===1?' download':' downloads'):'Approva '+count+' download';
      result.textContent=(en?'Selected · ':'Selezionati · ')+count+'/'+rows.length+
        (en?'. Excluded files stay pending.':'. I file esclusi restano in attesa.');
    };
    actions.append(cancel,confirm);
    body.append(target,el('p','fine-print',downloadCapacityNote(en)),list);
    footer.append(result,actions);
    dialog.append(footer);
  },{className:'button subtle download-review',icon:'download'});
  review.setAttribute('aria-haspopup','dialog');
  review.append(el('span','fine-print',server+' · SHA-256'));
  return review;
}
