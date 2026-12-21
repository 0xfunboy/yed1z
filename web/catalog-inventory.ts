import type { Bootstrap, MediaModel, ModelRoute } from '../src/contracts.ts';
import { serverNames } from '../src/shared/server-groups.ts';
import { catalogTitles, catalogOrder } from './catalog-groups.ts';
import type { ModelSection } from './catalog-source.ts';
import { mediaChoices, mediaTitle, mediaTypeLabel } from './chat/media.ts';
import type { ViewControls } from './ui/controls.ts';

const labels: Record<string, [string,string]> = {
  chat: ['Chat', 'Chat'], vision: ['Analisi immagini', 'Image analysis'],
  tools: ['Uso di strumenti', 'Tool use'], embedding: ['Embedding', 'Embeddings'],
};
export function capabilityLabel(key:string, english:boolean) {
  return Object.hasOwn(labels,key) ? labels[key]![Number(english)]! : key;
}

export function routeTerms(section:ModelSection, model:ModelRoute, english:boolean) {
  const caps = model.effectiveCapabilities ?? model.capabilities;
  const nodes = section.id.startsWith('machine:') ? section.id.slice(8).split('+') : [];
  return [catalogTitles(english).chat,section.title,section.detail,...section.aliases ?? [],...nodes,
    ...nodes.map(node=>node.replace(/^strix(\d+)$/,'EVO$1')),model.model,model.id,...model.searchAliases ?? [],
    model.contextWindow, model.contextWindow?.toLocaleString(english?'en':'it'),
    ...caps,...caps.map(cap=>capabilityLabel(cap,english))].join(' ');
}

// Use a machine's existing group only for a declared single-node placement.
// A generator on EVO02 does not reserve the entire Dual Strix group.
export function catalogInventory(data:Bootstrap, routes: ModelRoute[], sections:ModelSection[], english:boolean) {
  const media = data.user.id === 'guest' || data.user.role === 'viewer' ? [] : data.mediaModels ?? [];
  const names = serverNames(data, english ? 'en' : 'it');
  const families = new Map(sections.map(section=>[section.id,section]));
  const byHost = new Map<string, MediaModel[]>();
  for (const model of media) {
    const nodeId = model.node === 'EVO02' ? 'strix02' : model.node;
    const node = data.nodes.find(n=>n.id===nodeId);
    const id = 'machine:' + encodeURIComponent(nodeId);
    const title = node && names.node(node.id) || model.node;
    if (!families.has(id)) families.set(id, {id,title,order:catalogOrder(title,'local')});
    const group = byHost.get(id) ?? [];
    group.push(model);
    byHost.set(id, group);
  }
  const capabilities = new Set(routes.flatMap(route=>route.effectiveCapabilities ?? route.capabilities));
  const types = new Set(media.flatMap(model=>model.types));
  const kinds = [
    {value:'', label:english ? 'All types' : 'Tutti i tipi'},
    {value:'inference',label:catalogTitles(english).chat},
    ...[...capabilities].map(key=>({value:'cap:'+key,label:capabilityLabel(key,english)})),
    ...(media.length ? [{value:'media',label:mediaTitle(english)}] : []),
    ...[...types].map(type=>({value:type,label:mediaTypeLabel(type,english)})),
  ];
  function selectMedia(words:string[],kind:string,source:string) {
    const result = new Map<string,MediaModel[]>();
    for (const [id,models] of byHost) {
      if (source && id !== source) continue;
      const section = families.get(id)!;
      const host = [section.title,section.detail,...section.aliases ?? []].join(' ').toLocaleLowerCase();
      const matches = mediaChoices(models, words.filter(word=>!host.includes(word)), english)
        .filter(m=>!kind || kind==='media' || m.types.some(type=>type===kind));
      if (matches.length) result.set(id,matches);
    }
    return result;
  }
  return {kinds, families:[...families.values()].sort((a,b)=>a.order-b.order || a.title.localeCompare(b.title)), selectMedia};
}

export function mediaRows(ui:ViewControls, models:MediaModel[], english:boolean, use?: (model:MediaModel)=>HTMLButtonElement) {
  const {el,t,formatNumber} = ui;
  const intro = el('div','catalog-media-intro');
  intro.append(el('span','',t('La scelta vale per il prossimo messaggio. Il modello della chat resta attivo.')));
  return [intro,...models.map(model=>{
    const row = el('article','catalog-route catalog-media');
    row.dataset.catalogMedia = model.id;
    const name = el('div','catalog-name');
    name.append(el('strong','',model.name));
    const facts = el('div','catalog-facts');
    for (const type of model.types) facts.append(el('span','',mediaTypeLabel(type,english)));
    if (model.procedural) facts.append(el('span','',english ? 'Procedural CPU tool' : 'Strumento procedurale CPU'));
    if (model.busy) facts.append(ui.pill('pending',english ? 'Busy' : 'Occupato'));
    else if (!model.queue) facts.append(ui.pill('ready',english ? 'Available' : 'Disponibile'));
    if (model.queue>0) facts.append(el('span','',formatNumber(model.queue)+(english?' queued':' in coda')));
    name.append(facts);
    if (model.description) name.append(el('p','fine-print',model.description));
    name.append(el('small','catalog-provenance',[model.node,model.id,model.license,
      model.vram_mb>0 && (english ? 'Estimated VRAM ' : 'VRAM stimata ')+formatNumber(model.vram_mb)+' MiB'].filter(Boolean).join(' · ')));
    row.append(name);
    if (use) {
      const actions=el('div','catalog-actions');
      actions.append(use(model));
      row.append(actions);
    }
    return row;
  })];
}
