import type { ClientApi } from '../api.ts';

interface Studio {
  recipes: {id:string; title:string; entry:string; genre:string; engine:string}[];
  nodes: {name:string; backend:string; profileGpu?:string; profileCpu?:string; gpu?:string; status:string; ramGiB?:number; freeRamGiB?:number; vramGiB?:number; freeVramGiB?:number}[];
  inference: {name:string; source:string; origin?:string; nodes?:string[]; device?:string; capabilities:string[]; status:string; resident?:boolean; queued?:number}[];
  media: {modelId:string; name?:string; types:string[]; node?:string; busy?:boolean; queued?:number}[];
  mcp:string[];
}

interface Destination {
  kind:string;
  path?:string;
  machine?:string;
  notice?:string;
  text?:string;
}

export function showStudio(dialog:HTMLDialogElement, body:HTMLElement, api:ClientApi, english:boolean, current:()=>boolean, destination?:Destination) {
  const t=(it:string,en:string)=>english?en:it;
  const live=()=>dialog.open && current();
  const add=<K extends keyof HTMLElementTagNameMap>(parent:HTMLElement, tag:K, value='', cls='')=>{
    const child=body.ownerDocument.createElement(tag);
    child.className=cls;
    child.textContent=value;
    parent.append(child);
    return child;
  };
  const workspace=add(body,'div','','studio-workspace');
  const folder=destination?.kind==='missing'?undefined:destination?.path;
  const host=destination?.kind==='editor' && folder && /^[a-z]:[\\/]/i.test(folder) ? 'VS Code · Windows'
    : destination?.kind==='editor'?'VS Code':destination?.kind==='ssh'?'SSH':'';
  add(workspace,'strong',[t('File e comandi','Files and commands'),host,destination?.machine].filter(Boolean).join(' · '));
  if(folder) add(workspace,'code',folder);
  else add(workspace,'small',destination?.notice || destination?.text || t('Nessuna cartella collegata','No folder connected'));
  add(workspace,'p',t('Puoi usare i modelli locali sui nodi Linux anche da Windows. File e comandi seguono la cartella della chat.',
    'You can use local models on Linux nodes from Windows. Files and commands use the chat folder.'),'studio-note studio-inference-note');
  let query='';
  const openGroups=new Map<string,boolean>();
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
    const filter=add(content,'input');
    filter.type='search';
    filter.id='studio-filter';
    filter.placeholder=t('Cerca per modello, nodo o capacità…','Search by model, node or capability…');
    filter.setAttribute('aria-label',filter.placeholder);
    filter.value=query;
    const models=add(content,'div','','studio-models');
    const groups=new Map<HTMLDetailsElement,string>();
    function group(title:string, count:number, open:boolean) {
      const details=add(models,'details');
      groups.set(details,title);
      if(!openGroups.has(title)) openGroups.set(title,open);
      details.open=openGroups.get(title)!;
      details.ontoggle=()=>{if(!query.trim() && details.isConnected) openGroups.set(title,details.open);};
      add(details,'summary',title+' · '+count);
      return details;
    }
    const hardware=new Map(data.nodes.map(n=>[n.name,[n.backend,n.profileCpu,n.gpu||n.profileGpu].filter(Boolean).join(' ')]));
    const searchIndex=new Map<HTMLElement,string>();
    for (const origin of ['local','cloud','endpoint']){
      const entries=data.inference.filter(r=>(r.origin??(r.source==='local'?'local':'cloud'))===origin);
      if(!entries.length)continue;
      const section=group(origin==='local'?t('Modelli locali','Local models'):origin==='cloud'?'Cloud':'Endpoint',entries.length,origin==='local');
      for(const row of entries){
        const item=add(section,'div','','studio-model');
        searchIndex.set(item,(row.nodes??[]).map(name=>hardware.get(name)).join(' '));
        add(item,'strong',row.name);
        add(item,'small',[row.nodes?.join(' + ')||labels[row.source]||row.source,row.device,row.capabilities.join(', '),
          labels[row.status]??row.status,row.resident?t('in memoria','loaded'):'',
          row.queued?row.queued+t(' in coda',' queued'):''].filter(Boolean).join(' · '));
      }
    }
    if(data.media.length){
      const section=group(t('Multimediali locali','Local media'),data.media.length,true);
      for(const row of data.media){
        const item=add(section,'div','','studio-model');
        item.dataset.modelId=row.modelId;
        if(row.node) searchIndex.set(item,hardware.get(row.node)??'');
        add(item,'strong',row.name||row.modelId);
        add(item,'small',[row.node,row.types.join(', '),row.busy?t('occupato','busy'):'',
          row.queued?row.queued+t(' in coda',' queued'):''].filter(Boolean).join(' · '));
      }
    }
    const matches=add(content,'p','','studio-note');
    matches.setAttribute('role','status');
    const search=()=>{
      query=filter.value;
      const terms=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
      let total=0;
      for(const [section,title] of groups){
        let count=0;
        for(const item of section.querySelectorAll<HTMLElement>('.studio-model')){
          const text=[title,item.dataset.modelId,searchIndex.get(item),item.firstElementChild?.textContent,item.lastElementChild?.textContent].join(' ').toLowerCase();
          item.hidden=!terms.every(term=>text.includes(term));
          if(!item.hidden) count++;
        }
        total+=count;
        section.hidden=!count;
        section.querySelector('summary')!.textContent=title+' · '+count;
        if(terms.length) section.open=!!count;
        else section.open=openGroups.get(title)!;
      }
      matches.textContent=total?'':t('Nessun modello corrispondente','No matching models');
    };
    filter.oninput=()=>{
      if(!query.trim()) for(const [section,title] of groups) openGroups.set(title,section.open);
      search();
    };
    if(query || !groups.size) search();
    if(data.mcp.length) add(content,'small',[t('MCP in sola lettura','Read-only MCP'),...data.mcp].join(' · '));
    add(content,'p',t('Chiedi «Quali strumenti hai?» in chat per vedere quelli attivi. Usa /status per le code e le quote.',
      'Ask “What tools can you use?” in chat to see active tools. Use /status for queues and quotas.'),'studio-note');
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
