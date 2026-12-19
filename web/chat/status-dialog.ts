import type { ChatStatus, ChatStatusAccount, ChatStatusActivity, ChatStatusModel } from '../../src/chat-status-types.ts';
import { turnOrchestration } from '../status-orchestration.ts';
import type { Bootstrap, Run } from '../../src/contracts.ts';
import type { ChatLimits } from '../../src/team-contracts.ts';
import { quotaWindowLabel } from '../../src/shared/account-routing-policy.ts';
import type { ClientApi } from '../api.ts';
import { catalogOrder, catalogProvider, creativeGroups } from '../catalog-groups.ts';
import { catalogHeading } from '../catalog-heading.ts';
import { modelDirectory } from '../catalog-source.ts';
import { createIcon } from '../ui/icons.ts';
import { activeMedia, mediaDetails, mediaJobPath, mediaState, type MediaSnapshot } from './media.ts';

interface StatusContext {
  language: 'it' | 'en';
  conversationId: string;
  modelId?: string;
  limits?: ChatLimits;
  media?: () => void;
  catalog?: () => Bootstrap | undefined;
  turn?: () => Run | undefined;
  usage?: () => void;
  current(): boolean;
  chatTitle?(id: string): string | undefined;
  openChat?(id: string): void;
}

const activityPresent = (a?: ChatStatusActivity) => !!a &&
  !!(a.mine.length || a.others || a.queued || a.gateway || a.gatewayQueued);

export function quotaNotice(account:ChatStatusAccount, hasData:boolean, t:(it:string,en:string)=>string) {
  const check=account.usageCheck;
  if(check==='verification-required') return t('Completa la verifica di Google in Connessioni.','Complete Google verification in Connections.');
  if(check==='sign-in-required') return t('Verifica l’accesso al profilo in Connessioni.','Check account access in Connections.');
  if(check==='unsupported') return t('Aggiorna la CLI sul coordinatore per leggere le quote.','Update the coordinator CLI to read usage limits.');
  if(check==='unavailable' || check==='invalid-response') return hasData
    ? t('Aggiornamento non riuscito. Vedi gli ultimi dati disponibili.','Refresh failed. Showing the last available data.')
    : t('Lettura quote non riuscita. Il coordinatore riproverà automaticamente.','Usage check failed. The coordinator will retry automatically.');
  if(!hasData && !account.local) return check==='pending'
    ? t('In attesa delle quote del profilo…','Waiting for account usage…')
    : t('Quota non comunicata dal provider','Quota not reported by the provider');
}

/** The coordinator is the sole source of truth. Reading status never sends a prompt. */
export function showChatStatus(dialog: HTMLDialogElement, body: HTMLElement, api: ClientApi, context: StatusContext) {
  const doc = body.ownerDocument;
  const win = doc.defaultView!;
  const english = context.language === 'en';
  const t = (it:string,en:string) => context.language === 'it' ? it : en;
  const fmt = new Intl.NumberFormat(context.language,{maximumFractionDigits:1});
  const date = new Intl.DateTimeFormat(context.language,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  const time = new Intl.DateTimeFormat(context.language,{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const when = (at:string) => Number.isFinite(Date.parse(at)) ? date.format(Date.parse(at)) : t('ora ignota','time unknown');
  function el<K extends keyof HTMLElementTagNameMap>(tag:K, cls = '', text?:string) {
    const node=doc.createElement(tag);
    if (cls) node.className=cls;
    if (text !== undefined) node.textContent=text;
    return node;
  }
  const note = (text:string) => el('div','status-note',text);
  const badge = (text:string, tone='') => el('span','status-tag '+tone,text);
  const toolbar = el('div','status-toolbar');
  const stamp = el('span','status-stamp',t('Caricamento…','Loading…'));
  const refresh = el('button','icon-button status-refresh');
  refresh.type='button';
  refresh.title=t('Aggiorna stato','Refresh status');
  refresh.setAttribute('aria-label',refresh.title);
  refresh.append(createIcon(doc,'refresh'));
  toolbar.append(stamp,refresh);
  const filters=el('div','status-filters');
  filters.setAttribute('role','group');
  filters.setAttribute('aria-label',t('Sezioni dello stato','Status sections'));
  dialog.querySelector('.dialog-header')!.append(toolbar,filters);
  const error=el('div','status-error');
  error.setAttribute('role','alert');
  const list=el('div','status-list');
  if (context.limits) {
    const {maxDurationMs,maxModelCalls,maxOutputTokens}=context.limits;
    const [unit,ms]=([['day',86_400_000],['hour',3_600_000],['minute',60_000]] as const)
      .find(([,size])=>maxDurationMs%size===0) ?? ['second',1000];
    const duration=new Intl.NumberFormat(context.language,{style:'unit',unit,unitDisplay:'long'}).format(maxDurationMs/ms);
    const limits=el('section','status-chat-limits');
    limits.append(el('h3','',t('Limiti per turno di chat','Limits per chat turn')));
    const rows=el('dl');
    for (const [label,value] of [
      [t('Durata massima','Maximum duration'),duration],
      [t('Chiamate al modello','Model calls'),fmt.format(maxModelCalls)],
      [t('Token in uscita totali','Total output tokens'),fmt.format(maxOutputTokens)]
    ]) {
      const row=el('div');
      row.append(el('dt','',label),el('dd','',value));
      rows.append(row);
    }
    limits.append(rows,note(t('Le quote dei provider si applicano anche entro questi limiti.',
      'Provider quotas also apply within these limits.')));
    body.append(limits);
  }
  body.append(error,list);
  let snapshot:ChatStatus|undefined;
  let local:MediaSnapshot|undefined;
  let filter:'all'|'cloud'|'local'|'turn'|'usage'='all';
  const tabs=[['all',t('Tutti','All')],['cloud','Cloud'],['local',t('Locali','Local')],['turn',t('Attività','Activity')],['usage',t('Consumi','Usage')]] as const;
  for (const [value,name] of tabs) {
    const tab=el('button','',name);
    tab.type='button';
    tab.setAttribute('aria-pressed',String(filter===value));
    tab.addEventListener('click',()=>{
      filter=value;
      for(const row of filters.children) row.setAttribute('aria-pressed',String(row===tab));
      render(snapshot);
      body.scrollTop=0;
    });
    filters.append(tab);
  }

  function quotas(account:ChatStatusAccount, now:number) {
    const q=account.quota;
    const block=el('div','status-quotas');
    const grid=el('div','status-windows');
    const pending=t('In attesa di nuovi dati','Awaiting new data');
    const remaining=t('residuo','left');
    const reset=(at:string) => t('Rinnovo ','Resets ')+when(at);
    const stale=(at:string) => !Number.isFinite(Date.parse(at)) || Date.parse(at)>now || now-Date.parse(at)>300_000;
    function windowCard(label:string, value:string, until?:string, seen?:string, percent?:number) {
      const row=el('div','status-window');
      const expired=!!until && !(Date.parse(until)>now);
      const old=!!seen && stale(seen);
      const heading=el('div','status-row');
      heading.append(el('span','',label));
      if (!expired) heading.append(el('strong','',value));
      row.append(heading);
      if (!expired && percent !== undefined) {
        const bar=el('progress');
        bar.setAttribute('aria-label',label+' · '+remaining);
        bar.max=100;
        bar.value=percent;
        if(old) bar.className='old';
        else if(percent<=10) bar.className='low';
        row.append(bar);
      }
      if(expired) row.append(note(pending));
      else {
        if(until) row.append(note(reset(until)));
        if(old && seen) row.append(note(t('Ultimo dato ','Last reported ')+when(seen)));
      }
      grid.append(row);
    }
    const windows = [...(q?.windows ?? [])];
    if (account.kind==='antigravity' || account.kind==='claude-cli') {
      // Keep related periods together regardless of provider response order.
      const groups = [...new Set(windows.map(w=>w.bucketId))];
      windows.sort((a,b)=>groups.indexOf(a.bucketId)-groups.indexOf(b.bucketId) || (a.windowMinutes ?? 0)-(b.windowMinutes ?? 0));
    }
    for(const w of windows) {
      const used=w.usedPercent;
      const left=typeof used==='number' && used>=0 && used<=100 ? 100-used : undefined;
      const value=left===undefined ? t('Quota ignota','Unknown quota')
        : (left>0 && left<0.1 ? '<'+fmt.format(0.1) : fmt.format(left))+'% '+remaining;
      let label=quotaWindowLabel(w,context.language);
      const minutes=w.windowMinutes;
      if(minutes && minutes>0 && minutes!==300 && minutes!==10080) {
        const period=minutes%60===0 ? fmt.format(minutes/60)+' h' : fmt.format(minutes)+' min';
        if(!label.includes(period)) label+=' · '+period;
      }
      windowCard(label,value,w.resetAt,w.observedAt ?? q!.observedAt,left);
    }
    if(q) {
      for(const [label,field,until] of [
        [t('Richieste residue','Requests left'),'remainingRequests',q.requestResetAt],
        [t('Token residui','Tokens left'),'remainingTokens',q.tokenResetAt],
        [t('Token progetto residui','Project tokens left'),'remainingProjectTokens',q.projectTokenResetAt],
      ] as const) {
        const value=q[field];
        if(value!==undefined) windowCard(label,fmt.format(account.available?.[field] ?? value),until ?? q.resetAt,q.observedAt);
      }
    }
    const check=account.usageCheck;
    if(grid.childElementCount) block.append(grid);
    const notice=quotaNotice(account,!!grid.childElementCount,t);
    if(notice) block.append(note(notice));
    if(q?.cooldownUntil && Date.parse(q.cooldownUntil)>now)
      block.append(note(t('Nuovo tentativo dal ','Retry from ')+when(q.cooldownUntil)));
    if(q?.observedAt && grid.childElementCount && account.quotaFresh) {
      if(check==='observed' && account.usageCheckedAt) {
        const command=account.kind==='claude-cli' ? '/usage' : 'agy usage';
        block.append(note(command+t(' · consultato alle ',' · checked at ')+time.format(Date.parse(account.usageCheckedAt))));
      } else block.append(note(t('Quota rilevata alle ','Quota observed at ')+time.format(Date.parse(q.observedAt))));
    }
    return block;
  }

  const chatName=(id:string)=>id===context.conversationId ? t('Questa chat','This chat')
    : context.chatTitle?.(id) || t('Un’altra tua chat','Another of your chats');

  function activity(a:ChatStatusActivity, shared=false) {
    const block=el('div','status-activity');
    if(shared) block.append(el('strong','',t('Altri modelli sulla stessa risorsa','Other models on the same resource')));
    function line(queued:boolean) {
      const mine=queued ? a.mineQueued : a.mine;
      const other=queued ? Math.max(0,a.queued-a.mineQueued.length) : a.others;
      const gateway=queued ? a.gatewayQueued : a.gateway;
      if(!mine.length && !other && !gateway) return;
      const row=el('div','status-traffic');
      row.append(el('strong','',queued?t('In coda','Queued'):t('In corso','Active')));
      const detail=el('div');
      for(const id of mine) {
        const here=id===context.conversationId;
        const position=queued && a.positions.find(p=>p.conversationId===id)?.position;
        const label=chatName(id)+(position?t(' · posizione ',' · position ')+position:'');
        if(!context.openChat) detail.append(el('div',here?'status-here':'',label));
        else {
          const link=el('button',here?'text-button status-chat status-here':'text-button status-chat',label);
          link.type='button';
          link.onclick=()=>{ if (context.current()) { dialog.close(); context.openChat!(id); } };
          detail.append(link);
        }
      }
      if(other) detail.append(el('div','', t('Chat di altri utenti','Other users’ chats')+' · '+other));
      if(gateway) detail.append(el('div','','API · '+gateway));
      row.append(detail);
      block.append(row);
    }
    line(false); line(true);
    return block;
  }

  function modelRow(model:ChatStatusModel,account:ChatStatusAccount) {
    const row=el('div','status-model');
    const heading=el('div','status-row');
    heading.append(el('strong','',model.label || model.model));
    const a=model.activity;
    const load=model.load;
    if(!model.enabled || !account.enabled) heading.append(badge(t('Disattivato','Disabled')));
    else if (activityPresent(a)) {
      if(a.mine.length || a.others || a.gateway) heading.append(badge(t('In uso','In use'),'live'));
      if(a.queued || a.gatewayQueued) heading.append(badge(t('In coda','Queued'),'wait'));
    } else if (model.ready==='standby') heading.append(badge('Standby'));
    else if (activityPresent(model.sharedActivity)) heading.append(badge(t('Risorsa condivisa','Shared resource'),'wait'));
    else if(load?.status==='busy') heading.append(badge(t('Motore occupato','Engine busy'),'wait'));
    else if(account.local && model.ready==='ready') heading.append(badge(t('Pronto','Ready'),'live'));
    else if(account.local && !model.ready && load?.status==='available') heading.append(badge(t('Motore disponibile','Engine available'),'live'));
    else if(account.local) heading.append(badge(t('Stato ignoto','Status unknown')));
    row.append(heading);
    if(activityPresent(a)) row.append(activity(a));
    if(model.sharedActivity && activityPresent(model.sharedActivity)) row.append(activity(model.sharedActivity,true));
    if(model.recent) {
      const {mine,others,lastAt,mineByChat}=model.recent;
      row.append(note(t('Ultima ora','Last hour')+' · '+t('Tue chiamate ','Your calls ')+fmt.format(mine)+' · '+
        t('Altri utenti ','Others ')+fmt.format(others)+' · '+t('Ultima ','Last ')+time.format(Date.parse(lastAt))));
      if(mineByChat?.length) {
        const calls=el('div','status-history');
        for(const {conversationId,calls:count} of mineByChat) {
          const item=note(chatName(conversationId));
          item.append(el('span','',fmt.format(count)));
          calls.append(item);
        }
        row.append(calls);
      }
    }
    return row;
  }

  function card(account:ChatStatusAccount, models:ChatStatusModel[], now:number, source:string, selected:boolean) {
    const section=el('section','status-account');
    const header=el('div','status-account-head');
    const title=el('h3');
    title.append(createIcon(doc,account.local?'chip':'cloud'),el('span','',source));
    const names=[...new Set([account.providerLabel,account.label])].filter(name=>name && name!==source);
    if(names.length) title.append(el('span','status-account-name',names.join(' · ')));
    header.append(title);
    if(selected) header.append(badge(t('Questa chat','This chat')));
    if(!account.enabled) header.append(badge(t('Disattivato','Disabled')));
    else if(account.status==='error') header.append(badge(t('Verifica accesso','Check access'),'wait'));
    else if(account.status==='cooldown') header.append(badge(t('In attesa','Waiting'),'wait'));
    else if(account.status==='unknown' && !account.local) header.append(badge(t('Accesso da verificare','Access unverified')));
    else if(!account.local) header.append(badge(t('Collegato','Connected'),'live'));
    section.append(header);
    const quota=quotas(account,now);
    if(quota.childElementCount) section.append(quota);
    const visible=models.filter(m=>account.local || m.recent || activityPresent(m.activity));
    for (const model of visible) section.append(modelRow(model,account));
    if(account.enabled && !models.some(m=>activityPresent(m.activity)))
      section.append(note(t('Nessuna attività in corso o in coda su YED1Z','No active or queued work in YED1Z')));
    const load=models.find(model=>!!model.load)?.load;
    if(load && (load.status==='available' || load.status==='busy')) {
      const data=[t('Motore','Engine')];
      if(load.activeRequests!==undefined) data.push(t('In esecuzione ','Running ')+load.activeRequests+(load.capacity ? '/'+load.capacity : ''));
      if(load.queuedRequests!==undefined) data.push(t('In coda ','Queued ')+load.queuedRequests);
      if(load.uncertainRequests) data.push(t('Da verificare ','Unconfirmed ')+load.uncertainRequests);
      if(data.length>1) section.append(el('div','status-engine',data.join(' · ')));
    }
    return section;
  }

  function mediaCards() {
    const cards:HTMLElement[]=[catalogHeading(doc,'creative',english)];
    if (!local) {
      cards.push(note(t('Stato delle generazioni non disponibile.','Media generation status unavailable.')));
      return cards;
    }
    function section(label:string) {
      const block=el('section','status-account status-media');
      const head=el('div','status-account-head');
      const title=el('h3');
      title.append(createIcon(doc,'image'),el('span','',label));
      head.append(title);
      block.append(head);
      cards.push(block);
      return block;
    }
    // Keep active jobs within reach even if a model left the current directory.
    const jobs = local.jobs.filter(job => job.conversationId === context.conversationId);
    const visible = [...jobs.filter(activeMedia),...jobs.filter(job => !activeMedia(job)).slice(0,5)];
    const activity=visible.length ? section(t('Generazioni di questa chat','Jobs in this chat')) : undefined;
    if (!visible.length) cards.push(note(t('Nessuna generazione recente in questa chat.','No recent media jobs in this chat.')));
    for (const job of visible) {
      const item = el('div','status-model status-media-job');
      const heading = el('div','status-row');
      heading.append(el('strong','',job.model.name),badge(mediaState(job,english),job.status==='queued' ? 'wait' : job.status==='running' ? 'live' : ''));
      item.append(heading,note([t('Questa chat','This chat'),when(job.created_at),job.type,'Seed ' + job.seed].join(' · ')));
      if (job.error) item.append(el('div','status-error',job.error));
      if (activeMedia(job)) {
        const cancel = el('button','button small subtle',t('Annulla generazione','Cancel generation'));
        cancel.type = 'button';
        cancel.addEventListener('click',async () => {
          if (!alive() || cancel.disabled) return;
          cancel.disabled = true;
          try {
            await api.request('POST',mediaJobPath(job) + '/cancel',{});
            if (alive()) { context.media?.(); void update(); }
          } catch {
            if (alive()) error.textContent = t('Annullamento non riuscito. Verifica lo stato.','Cancellation failed. Check the current status.');
          } finally { cancel.disabled = false; }
        });
        heading.append(cancel);
      }
      activity?.append(item);
    }
    for (const {title,items} of creativeGroups(local.models,english)) {
      const block=section(title+' · '+items.length);
      for (const model of items) {
        const item = el('div','status-model');
        const heading = el('div','status-row');
        const state=model.busy ? t('Occupato','Busy') : model.queue ? t('In coda','Queued') : t('Disponibile','Available');
        heading.append(el('strong','',model.name),badge(state,model.busy||model.queue ? 'wait' : 'live'));
        item.append(heading,note(mediaDetails(model,english,false)),note([t('Revisione ','Revision ') + model.revision,
          t('Codice ','Code ') + model.code_commit].join(' · ')));
        block.append(item);
      }
    }
    return cards;
  }

  function usage(data:ChatStatus) {
    const cards:HTMLElement[]=[];
    const resources=el('section','status-account status-usage');
    resources.append(el('h3','',t('Le tue chiamate · ultima ora','Your calls · last hour')));
    let count=0,localCount=0,chatCount=0;
    const accounts=new Map(data.accounts.map(account=>[account.id,account]));
    for (const model of data.models) {
      const account=accounts.get(model.accountId);
      if(!model.recent?.mine || !account) continue;
      const here=model.recent.mineByChat?.find(item=>item.conversationId===context.conversationId)?.calls ?? 0;
      const row=el('div','status-model');
      const heading=el('div','status-row');
      heading.append(el('strong','',model.label || model.model),badge(account.local?t('Locale','Local'):'Cloud'));
      row.append(heading,note([account.providerLabel,account.label,t('Chiamate ','Calls ')+fmt.format(model.recent.mine),
        here?t('Questa chat ','This chat ')+fmt.format(here):''].filter(Boolean).join(' · ')));
      resources.append(row);
      count+=model.recent.mine;
      chatCount+=here;
      if(account.local) localCount+=model.recent.mine;
    }
    const totals = note(count ? [t('Locali ','Local ')+fmt.format(localCount),'Cloud '+fmt.format(count-localCount),
      t('Questa chat ','This chat ')+fmt.format(chatCount)].join(' · ') : t('Nessuna chiamata registrata.','No recorded calls.'));
    resources.firstElementChild!.after(totals);
    if(context.usage) {
      const more = el('button','button subtle',t('Consumi e token del profilo','Profile usage and tokens'));
      more.type='button';
      more.addEventListener('click',()=>{if(alive())context.usage?.();});
      resources.append(more);
    }
    cards.push(resources);
    return cards;
  }

  function orchestration() {
    const cards:HTMLElement[]=[];
    const run=context.turn?.(), catalog=context.catalog?.();
    if(run && catalog && run.conversationId===context.conversationId && run.ownerId===catalog.user.id) {
      const active=el('section','status-account');
      active.append(el('h3','',t('Ultimo turno della chat','Latest chat turn')), turnOrchestration(doc,english,run,catalog));
      cards.push(active);
    } else cards.push(note(t('Nessun turno in questa chat.','No turns in this chat.')));
    const devices=el('section','status-account');
    devices.append(el('h3','',t('Risorse locali','Local resources')));
    const gib=(bytes:number)=>fmt.format(Math.round(bytes/2**30*10)/10);
    for(const node of catalog?.nodes ?? []) {
      const telemetry=catalog?.telemetry?.find(entry=>entry.nodeId===node.id);
      if(!telemetry) continue;
      const row=el('div','status-model');
      const heading=el('div','status-row');
      heading.append(el('strong','',node.label));
      const measured=telemetry.status==='online' && telemetry.quality==='measured';
      if(!measured) heading.append(badge(telemetry.status==='offline'?'Offline':t('Misure non aggiornate','No current measurements')));
      row.append(heading);
      if(measured) {
        const usage=[
          telemetry.cpuPercent!=null && 'CPU '+fmt.format(telemetry.cpuPercent)+'%',
          telemetry.gpuPercent!=null && 'GPU '+fmt.format(telemetry.gpuPercent)+'%',
          telemetry.ramUsedBytes!=null && telemetry.ramTotalBytes && 'RAM '+gib(telemetry.ramUsedBytes)+' / '+gib(telemetry.ramTotalBytes)+' GiB',
          telemetry.gpuMemoryUsedBytes!=null && telemetry.gpuMemoryTotalBytes && 'VRAM '+gib(telemetry.gpuMemoryUsedBytes)+' / '+gib(telemetry.gpuMemoryTotalBytes)+' GiB',
          telemetry.observedAt && when(telemetry.observedAt)
        ].filter(Boolean);
        if(usage.length) row.append(note(usage.join(' · ')));
      }
      devices.append(row);
    }
    if(devices.childElementCount>1) cards.push(devices);
    return cards;
  }

  function render(data?:ChatStatus) {
    const limits=body.querySelector<HTMLElement>('.status-chat-limits');
    if(limits) limits.hidden=filter!=='all';
    const cards=filter==='turn'?orchestration():!data?[]:filter==='usage'?usage(data):providers(data);
    // Keep an open panel stable during polling, including text selections.
    if(cards.length!==list.children.length) list.replaceChildren(...cards);
    else cards.forEach((card,i)=>{const prev=list.children[i]!; if(!card.isEqualNode(prev)) prev.replaceWith(card);});
  }

  function providers(data:ChatStatus) {
    const now=Date.parse(data.observedAt);
    const selected=data.models.find(m=>m.id===context.modelId)?.accountId;
    // Use placement only as a label. Never create an account from bootstrap
    // or repeat its quota across machines if it serves several installations.
    const catalog=context.catalog?.();
    const directory=catalog && modelDirectory(catalog,english);
    const sources=new Map(catalog?.models.map(route=>[route.id,{route,section:directory!.sectionFor(route)}]));
    const accounts=data.accounts.filter(a=>filter==='all'||a.local===(filter==='local')).map(account=>{
      const models=data.models.filter(m=>m.accountId===account.id);
      const sections=models.map(model=>sources.get(model.id)).filter(item=>item?.route.providerId===account.providerId
        && item.route.accountId===account.id && item.section.id.startsWith('machine:'));
      const first=sections[0]?.section;
      const source=account.local && first && sections.length===models.length && sections.every(item=>item?.section.id===first.id)
        ? first.title : catalogProvider(account.kind)??account.providerLabel;
      return {account,models,source,order:catalogOrder(source,account.local?'local':account.kind)};
    });
    accounts.sort((a,b)=>a.order-b.order || a.source.localeCompare(b.source,context.language)
      || Number(b.account.id===selected)-Number(a.account.id===selected));
    const cards:HTMLElement[]=[];
    if(accounts.length) cards.push(catalogHeading(doc,'chat',english));
    for(const {account,models,source} of accounts) cards.push(card(account,models,now,source,account.id===selected));
    if(context.media && filter!=='cloud' && (!local || local.models.length || local.jobs.some(job=>job.conversationId===context.conversationId)))
      cards.push(...mediaCards());
    if(!cards.length) cards.push(note(t('Nessun provider disponibile in questa sezione.','No providers available in this section.')));
    return cards;
  }

  let pending=false;
  let timer:number|undefined;
  const alive=()=>dialog.open && dialog.isConnected && context.current();
  const schedule=()=>{
    win.clearTimeout(timer);
    if(alive() && !doc.hidden) timer=win.setTimeout(update,5000);
  };
  async function update() {
    if(!alive() || pending) return;
    pending=true;
    refresh.setAttribute('aria-disabled','true');
    try {
      const [data,media]=await Promise.all([
        api.request<ChatStatus>('GET','/api/chat-status'),
        context.media ? api.request<MediaSnapshot>('GET','/api/media' + (context.conversationId
          ? '?conversationId=' + encodeURIComponent(context.conversationId) : '')).catch(()=>undefined) : undefined,
      ]);
      if(!alive()) return;
      local=media;
      render(data);
      snapshot=data;
      stamp.textContent=t('Aggiornato alle ','Updated at ')+time.format(Date.parse(data.observedAt));
      error.textContent='';
    } catch {
      if(!alive()) return;
      snapshot=undefined;
      render();
      stamp.textContent=t('Dati non disponibili','Data unavailable');
      error.textContent=t('Impossibile leggere lo stato. Riprovo tra 5 secondi.','Cannot read model status. Retrying in 5 seconds.');
    } finally {
      pending=false;
      refresh.removeAttribute('aria-disabled');
      schedule();
    }
  }
  const visibility=()=>{ if (doc.hidden) win.clearTimeout(timer); else void update(); };
  refresh.addEventListener('click',update);
  doc.addEventListener('visibilitychange',visibility);
  dialog.addEventListener('close',()=>{
    win.clearTimeout(timer);
    doc.removeEventListener('visibilitychange',visibility);
  },{once:true});
  void update();
}
