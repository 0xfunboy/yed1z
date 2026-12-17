import type { ClientApi } from '../api.ts';

interface Studio {
  recipes: {id:string; title:string; entry:string; genre:string; engine:string}[];
  nodes: {name:string; backend:string; profileGpu?:string; profileCpu?:string; gpu?:string; status:string; ramGiB?:number; freeRamGiB?:number; vramGiB?:number; freeVramGiB?:number}[];
  inference: {name:string; source:string; nodes?:string[]; capabilities:string[]; status:string; resident?:boolean; queued?:number}[];
  media: {modelId:string; name?:string; types:string[]; node?:string; busy?:boolean; queued?:number}[];
  mcp:string[];
}

export function showStudio(dialog:HTMLDialogElement, body:HTMLElement, api:ClientApi, english:boolean, current:()=>boolean) {
  const t=(it:string,en:string)=>english?en:it;
  const live=()=>dialog.open && current();
  const add=<K extends keyof HTMLElementTagNameMap>(parent:HTMLElement, tag:K, value='', cls='')=>{
    const child=body.ownerDocument.createElement(tag);
    child.className=cls;
    child.textContent=value;
    parent.append(child);
    return child;
  };
  const top=add(body,'div','','studio-top');
  add(top,'strong',t('Progetti iniziali','Starter projects'));
  const refresh=add(top,'button',t('Aggiorna','Refresh'),'button subtle');
  refresh.dataset.studioRefresh='';
  const notice=add(body,'p','','studio-note');
  notice.setAttribute('role','status');
  const content=add(body,'div','','studio-content');
  const labels:Record<string,string>=english?{}:{busy:'occupato',available:'disponibile',stale:'dati scaduti',
    unknown:'da verificare',unavailable:'non disponibile',cooldown:'in pausa',local:'locale'};
  const render=(data:Studio)=>{
    content.replaceChildren();
    const recipes=add(content,'div','','studio-recipes');
    for (const r of data.recipes) {
      const button=add(recipes,'button');
      add(button,'strong',r.title);
      add(button,'small',[r.engine,r.genre,r.entry].join(' · '));
      add(button,'span',t('Scarica ZIP','Download ZIP'));
      button.disabled=!api.downloadFile;
      button.onclick=async()=>{
        if (!live() || !api.downloadFile) return;
        button.disabled=true;
        try { await api.downloadFile('/api/studio/'+r.id+'/download','yed1z-'+r.id+'.zip'); }
        catch { if(live())notice.textContent=t('Download non riuscito. Riprova.','Download failed. Try again.'); }
        finally {button.disabled=false;}
      };
    }
    add(content,'p',t('Estrai lo ZIP e apri il file indicato. Puoi anche chiedere in chat di creare il progetto in una cartella nuova.',
      'Unzip and open the file shown. Or ask in chat to create the project in a new folder.'),'studio-note');
    add(content,'strong',t('Nodi di inferenza','Inference nodes'));
    const nodes=add(content,'div','','studio-nodes');
    if (!data.nodes.length) add(nodes,'small',t('Nessun nodo locale associato.','No local node assigned.'));
    for(const n of data.nodes) {
      const card=add(nodes,'div');
      add(card,'strong',n.name);
      add(card,'small',[n.backend,labels[n.status]??n.status].join(' · '));
      if(n.profileCpu) add(card,'small',t('Profilo ','Profile ')+[n.profileCpu,n.gpu||n.profileGpu].filter(Boolean).join(' · '));
      else if(n.gpu) add(card,'small',n.gpu);
      const memory=(label:string,total?:number,free?:number)=>{
        if(total) add(card,'small',label+' '+total+' GiB'+(free===undefined?'':' · '+free+' '+t('liberi','free')));
      };
      memory('RAM',n.ramGiB,n.freeRamGiB);
      memory('VRAM',n.vramGiB,n.freeVramGiB);
    }
    const models=add(content,'div','','studio-models');
    function group(title:string, count:number, open:boolean) {
      const details=add(models,'details');
      details.open=open;
      add(details,'summary',title+' · '+count);
      return details;
    }
    for (const local of [true,false]){
      const entries=data.inference.filter(r=>(r.source==='local')===local);
      if(!entries.length)continue;
      const section=group(local?t('Modelli locali','Local models'):'Cloud',entries.length,local);
      for(const row of entries){
        const item=add(section,'div','','studio-model');
        add(item,'strong',row.name);
        add(item,'small',[row.nodes?.join(' + ')||labels[row.source]||row.source,row.capabilities.join(', '),
          labels[row.status]??row.status,row.resident?t('in memoria','loaded'):'',
          row.queued?row.queued+t(' in coda',' queued'):''].filter(Boolean).join(' · '));
      }
    }
    if(data.media.length){
      const section=group(t('Multimediali locali','Local media'),data.media.length,true);
      for(const row of data.media){
        const item=add(section,'div','','studio-model');
        add(item,'strong',row.name||row.modelId);
        add(item,'small',[row.node,row.types.join(', '),row.busy?t('occupato','busy'):'',
          row.queued?row.queued+t(' in coda',' queued'):''].filter(Boolean).join(' · '));
      }
    }
    add(content,'small',['MCP',...data.mcp].join(' · '));
    add(content,'p',t('Le disponibilità possono cambiare. Usa /status per le code e le quote.',
      'Availability can change. Use /status for queues and quotas.'),'studio-note');
  };
  async function load(){
    if(!live() || refresh.disabled)return;
    refresh.disabled=true;
    notice.textContent=t('Aggiornamento in corso…','Refreshing…');
    try {
      const data=await api.request<Studio>('GET','/api/studio');
      if(!live()) return;
      notice.textContent='';
      render(data);
    } catch {
      if(live()){
        content.replaceChildren();
        notice.textContent=t('Catalogo non disponibile. Riprova con Aggiorna.','Catalogue unavailable. Try Refresh.');
      }
    } finally {refresh.disabled=false;}
  }
  refresh.onclick=load;
  void load();
}
