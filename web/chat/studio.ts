import {productionPanel} from './production.ts';
import type {ViewControls} from '../ui/controls.ts';
import type { ClientApi } from '../api.ts';
import type { MediaType } from '../../src/contracts.ts';
import { catalogOrder, catalogProvider, creativeGroups } from '../catalog-groups.ts';
import { catalogHeading } from '../catalog-heading.ts';
import { capabilityLabel } from '../catalog-inventory.ts';
import { mediaTypeLabel } from './media.ts';

interface Studio {
  recipes: {id:string; title:string; entry:string; genre:string; engine:string}[];
  nodes: {name:string; backend:string; profileGpu?:string; profileCpu?:string; gpu?:string; status:string; ramGiB?:number; freeRamGiB?:number; vramGiB?:number; freeVramGiB?:number}[];
  inference: {name:string; source:string; origin?:string; nodes?:string[]; device?:string; capabilities:string[]; context?:number; status:string; resident?:boolean; queued?:number}[];
  media: {modelId:string; name?:string; types:MediaType[]; node?:string; busy?:boolean; queued?:number; procedural?:boolean; description?:string}[];
  mcp:string[];
}

interface Destination {
  kind:string;
  path?:string;
  machine?:string;
  notice?:string;
  text?:string;
}

// /studio exposes public deployment names only, never provider account data.
function inferenceGroups(rows:Studio['inference'], hardware:Map<string,Studio['nodes'][number]>, english:boolean) {
  const groups=new Map<string,{id:string;title:string;order:number;origin:string;items:Studio['inference']}>();
  for (const row of rows) {
    const origin=row.origin??(row.source==='local'?'local':'cloud');
    let title=catalogProvider(row.source)??(row.source==='cloud'?'Cloud':row.source);
    if(origin==='local') {
      const nodes=row.nodes??[];
      const dual=nodes.length===2 && nodes.every(name=>/^strix\b/i.test(hardware.get(name)?.backend??''));
      title=dual?'Dual Strix':nodes.join(' + ')||(english?'Unassigned machine':'Macchina non indicata');
    } else if(origin==='endpoint') title='Endpoint';
    const id=JSON.stringify([origin,origin==='local'?row.nodes??[]:title]);
    const group=groups.get(id)??{id,title,origin,items:[],order:catalogOrder(title,origin==='local'?origin:row.source)};
    group.items.push(row);
    groups.set(id,group);
  }
  return [...groups.values()].sort((a,b)=>a.order-b.order||a.title.localeCompare(b.title,english?'en':'it'));
}

export function showStudio(dialog:HTMLDialogElement, body:HTMLElement, api:ClientApi, english:boolean, current:()=>boolean, destination?:Destination, conversation?:string, ui?:ViewControls) {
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
  const production=add(body,'div','','studio-production');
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
    production.replaceChildren();
    if(conversation && ui && data.media.some(m=>m.node==='Studio CPU')){
      const panel=add(production,'section');
      productionPanel(panel,conversation,data.media,api,ui,english,live);
    }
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
    const groups=new Map<HTMLDetailsElement,{id:string;title:string;heading:HTMLElement;count:HTMLElement;activity:HTMLElement}>();
    function group(heading:HTMLElement, id:string, title:string) {
      const details=add(models,'details');
      const summary=add(details,'summary');
      const label=add(summary,'span',title);
      const activity=add(label,'span','','model-group-nodes');
      const count=add(summary,'span','','model-group-count');
      groups.set(details,{id,title,heading,count,activity});
      details.open=openGroups.get(id)??false;
      details.ontoggle=()=>{if(!query.trim() && details.isConnected) openGroups.set(id,details.open);};
      return details;
    }
    const hardware=new Map(data.nodes.map(n=>[n.name,n]));
    const hardwareTerms=(name:string)=>{
      const n=hardware.get(name);
      const evo=name.match(/^(\d+)-COMPUTE$/i)?.[1];
      return [n?.backend,n?.profileCpu,n?.gpu||n?.profileGpu,evo && 'EVO'+evo,evo && 'strix'+evo].join(' ');
    };
    const searchIndex=new Map<HTMLElement,{text:string;busy:boolean;queued:boolean}>();
    function model(section:HTMLElement, name:string, detail:(string|undefined)[], terms:(string|undefined)[], busy:boolean, queued?:number, modelId?:string) {
      const item=add(section,'div','','studio-model');
      if(modelId) item.dataset.modelId=modelId;
      add(item,'strong',name);
      if(queued) detail.push(queued+t(' in coda',' queued'));
      add(item,'small',detail.filter(Boolean).join(' · '));
      searchIndex.set(item,{text:[name,modelId,...terms,...detail].join(' ').toLowerCase(),busy,queued:!!queued});
    }
    const chat=catalogHeading(body.ownerDocument,'chat',english);
    models.append(chat);
    for (const entry of inferenceGroups(data.inference,hardware,english)) {
      const origin=entry.origin==='local'?t('Locale','Local'):entry.origin==='cloud'?'Cloud':'Endpoint';
      const title=origin===entry.title ? origin : entry.title+' · '+origin;
      const section=group(chat,entry.id,title);
      for(const row of entry.items){
        model(section,row.name,[row.nodes?.join(' + ') || (entry.origin==='endpoint'?row.source:''),row.device,
          row.context ? row.context.toLocaleString(english?'en':'it')+t(' token di contesto',' context tokens') : undefined,
          row.capabilities.map(key=>capabilityLabel(key,english)).join(', '),
          labels[row.status]??row.status,row.resident?t('in memoria','loaded'):''],
          [row.source,row.context?.toString(),...row.capabilities,...(row.nodes??[]).map(hardwareTerms)],row.status==='busy',row.queued);
      }
    }
    const creative=catalogHeading(body.ownerDocument,'creative',english);
    models.append(creative);
    for (const {id,title,items} of creativeGroups(data.media,english)){
      const machines=[...new Set(items.map(item=>item.node).filter(Boolean))].join(' · ');
      const section=group(creative,id,title+' · '+(machines||t('Locale','Local')));
      for(const row of items){
        model(section,row.name||row.modelId,[row.node,row.procedural?t('Strumento procedurale CPU','Procedural CPU tool'):'',
          row.types.map(type=>mediaTypeLabel(type,english)).join(', '),row.description,row.busy?t('occupato','busy'):''],
          ['locale local grafica graphics multimediali media',...row.types,row.node && hardwareTerms(row.node)],!!row.busy,row.queued,row.modelId);
      }
    }
    const matches=add(content,'p','','studio-note');
    matches.setAttribute('role','status');
    const search=()=>{
      query=filter.value;
      const terms=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
      let total=0;
      chat.hidden=creative.hidden=true;
      for(const [section,{id,title,heading,count:counter,activity}] of groups){
        let count=0, busy=0, queued=false;
        const label=(heading.textContent+' '+title).toLowerCase();
        for(const item of section.querySelectorAll<HTMLElement>('.studio-model')){
          const entry=searchIndex.get(item)!;
          item.hidden=!terms.every(term=>label.includes(term)||entry.text.includes(term));
          if(item.hidden) continue;
          count++;
          if(entry.busy) busy++;
          queued ||= entry.queued;
        }
        total+=count;
        section.hidden=!count;
        if(count) heading.hidden=false;
        counter.textContent=String(count);
        counter.title=count+t(count===1?' modello':' modelli',count===1?' model':' models');
        activity.textContent=[busy?busy+t(busy===1?' occupato':' occupati',' busy'):'',queued?t('In coda','Queued'):''].filter(Boolean).join(' · ');
        section.open=terms.length ? !!count : openGroups.get(id)??false;
      }
      matches.textContent=total?'':t('Nessun modello corrispondente','No matching models');
    };
    filter.oninput=()=>{
      if(!query.trim()) for(const [section,{id}] of groups) openGroups.set(id,section.open);
      search();
    };
    search();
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
