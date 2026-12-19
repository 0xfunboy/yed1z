import type { ChatQuotaStatus } from '../../src/chat-status-types.ts';
import type { ModelRoute, Quota } from '../../src/contracts.ts';
import { quotaWindowLabel } from '../../src/shared/account-routing-policy.ts';
import type { ClientApi } from '../api.ts';
import { catalogProvider } from '../catalog-groups.ts';
import { openDialog } from '../ui/dialog.ts';
import { createIcon } from '../ui/icons.ts';
import { quotaNotice } from './status-dialog.ts';

type Selection = Pick<ModelRoute,'id'|'accountId'|'providerId'|'model'> & {owner:string; language:'it'|'en'; label:string};
type Sample = NonNullable<Quota['windows']>[number];
type Detail = {dialog:HTMLDialogElement; content:HTMLElement; refresh:HTMLButtonElement};
const valid=(date?:string) => Number.isFinite(Date.parse(date ?? ''));
const sharedBuckets=new Set(['antigravity-gemini','antigravity-third-party','codex','claude-subscription']);
const current=(reset:string|undefined,now:number) => reset===undefined || Date.parse(reset)>now;
const measured=(w:Sample) => typeof w.usedPercent==='number' && w.usedPercent>=0 && w.usedPercent<=100;
const fresh=(date:string,now:number) => Date.parse(date)<=now && now-Date.parse(date)<=300_000;

/** One transient view of the selected account. No storage, provider probes or
 * model calls. A selection change invalidates both the data and any late reply. */
export class ModelQuotaIndicator {
  private root:HTMLElement;
  private button:HTMLButtonElement;
  private api:ClientApi;
  private all:()=>void;
  private selection?:Selection;
  private timer?:number;
  private pending=false;
  private snapshot?:ChatQuotaStatus;
  private received=0;
  private detail?:Detail;

  constructor(root:HTMLElement, api:ClientApi, all:()=>void) {
    this.root=root;
    this.button=root.querySelector<HTMLButtonElement>('#model-quota')!;
    this.api=api;
    this.all=all;
    this.button.addEventListener('click',this.open);
    root.ownerDocument.addEventListener('visibilitychange',this.visibility);
  }
  private get doc(){return this.root.ownerDocument;}
  private get win(){return this.doc.defaultView!;}
  private t(it:string,en:string){return this.selection?.language==='en'?en:it;}
  private visibility=()=>{
    this.win.clearTimeout(this.timer);
    if(!this.doc.hidden && this.selection) void this.refresh();
  };
  dispose() {
    this.button.removeEventListener('click',this.open);
    this.doc.removeEventListener('visibilitychange',this.visibility);
    this.select();
  }
  select(next?:Selection) {
    const prev=this.selection;
    if(prev && next && prev.id===next.id && prev.owner===next.owner && prev.providerId===next.providerId &&
      prev.accountId===next.accountId && prev.model===next.model && prev.label===next.label && prev.language===next.language) return;
    if(!prev && !next) return;
    this.selection=next;
    this.detail?.dialog.close();
    this.detail=undefined;
    this.win.clearTimeout(this.timer);
    this.pending=false;
    this.snapshot=undefined;
    this.button.hidden=!next;
    this.button.replaceChildren();
    this.button.removeAttribute('aria-label');
    this.button.removeAttribute('title');
    if(next) {
      void this.refresh();
      this.render();
    }
  }
  private async refresh() {
    const selected=this.selection;
    if(!selected || this.pending || this.doc.hidden) return;
    this.win.clearTimeout(this.timer);
    this.pending=true;
    this.detail?.refresh.setAttribute('aria-disabled','true');
    try {
      const data=await this.api.request<ChatQuotaStatus>('GET','/api/chat-status/quota/'+encodeURIComponent(selected.id));
      if(this.selection!==selected) return;
      this.snapshot=Array.isArray(data?.accounts) && Array.isArray(data.models) && valid(data.observedAt) ? data : undefined;
      this.received=Date.now();
    } catch {
      if(this.selection===selected) this.snapshot=undefined;
    } finally {
      if(this.selection===selected) {
        this.pending=false;
        this.detail?.refresh.removeAttribute('aria-disabled');
        this.render();
        if(!this.doc.hidden) this.timer=this.win.setTimeout(()=>void this.refresh(),
          this.snapshot?.accounts[0]?.usageCheck==='pending' ? 5000 : this.detail ? 15_000 : 60_000);
      }
    }
  }
  private open=()=>{
    const selected=this.selection;
    if(!selected || this.detail) return;
    const {dialog,body}=openDialog(this.root,{title:this.t('Consumo e quote','Usage and quotas'),
      className:'model-quota-dialog',closeLabel:this.t('Chiudi','Close')});
    const content=this.doc.createElement('div');
    content.className='quota-details';
    const footer=this.doc.createElement('div');
    footer.className='status-toolbar';
    const all=this.doc.createElement('button');
    all.type='button';
    all.className='button small subtle quota-all-status';
    all.textContent=this.t('Stato di tutti i modelli','All model statuses');
    all.addEventListener('click',()=>{ dialog.close(); this.all(); });
    const refresh=this.doc.createElement('button');
    refresh.type='button';
    refresh.className='icon-button status-refresh';
    refresh.title=this.t('Aggiorna quote','Refresh quotas');
    refresh.setAttribute('aria-label',refresh.title);
    refresh.append(createIcon(this.doc,'refresh'));
    refresh.addEventListener('click',()=>void this.refresh());
    footer.append(all,refresh);
    body.append(content,footer);
    this.detail={dialog,content,refresh};
    dialog.addEventListener('close',()=>{ if(this.detail?.dialog===dialog) this.detail=undefined; },{once:true});
    this.render();
    if(!this.snapshot || Date.now()-this.received>15_000) void this.refresh();
  };

  private render() {
    const selected=this.selection;
    if(!selected) return;
    const t=(it:string,en:string)=>this.t(it,en);
    const fmt=new Intl.NumberFormat(selected.language,{maximumFractionDigits:1});
    const percent=(n:number)=>(n>0 && n<0.1 ? '<'+fmt.format(0.1) : n>99.9 && n<100 ? '>'+fmt.format(99.9) : fmt.format(n))+'%';
    const date=new Intl.DateTimeFormat(selected.language,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
    const stamp=(at:string)=>date.format(Date.parse(at));
    const data=this.snapshot;
    const account=data?.accounts.find(a=>!a.local && a.id===selected.accountId && a.providerId===selected.providerId);
    const models=account ? data!.models.filter(m=>m.accountId===account.id && m.providerId===account.providerId) : [];
    const model=models.find(m=>m.id===selected.id && m.model===selected.model);
    const quota=model && account?.quota;
    const now=data && valid(data.observedAt) ? Date.parse(data.observedAt)+Math.max(0,Date.now()-this.received) : Date.now();
    const windows=quota?.windows ?? [];
    const relevant=(bucket?:string)=>!!bucket && !!model?.quotaBucketIds?.includes(bucket);
    const measuredWindow=windows.filter(w=>relevant(w.bucketId) && measured(w) && fresh(w.observedAt ?? quota!.observedAt,now)
      && current(w.resetAt,now)).sort((a,b)=>b.usedPercent!-a.usedPercent!)[0];
    const counters=quota ? ([
      [t('Richieste residue','Requests left'),quota.remainingRequests,quota.requestResetAt],
      [t('Token residui','Tokens left'),quota.remainingTokens,quota.tokenResetAt],
      [t('Token progetto residui','Project tokens left'),quota.remainingProjectTokens,quota.projectTokenResetAt],
    ] as const).flatMap(([label,reported,reset],i)=>{
      if(reported===undefined || !Number.isFinite(reported) || reported<0) return [];
      const field=(['remainingRequests','remainingTokens','remainingProjectTokens'] as const)[i]!;
      const value=account?.available?.[field] ?? reported;
      return [{label,value,reported,reset:reset ?? quota.resetAt}];
    }) : [];
    // Every live balance is required for admission. Never compare counts in
    // different units or let a healthy window hide an exhausted dimension.
    const live=counters.filter(c=>current(c.reset,now) && fresh(quota!.observedAt,now));
    const counter=live.find(c=>c.value<1) ?? live[0];
    const dominant=counter && counter.value<1 ? undefined : measuredWindow;
    const period=(w:Sample)=>quotaWindowLabel(w,selected.language);
    const used=t('usato','used');
    const doc=this.doc;
    function el<K extends keyof HTMLElementTagNameMap>(tag:K,cls:string,text?:string) {
      const node=doc.createElement(tag); node.className=cls;
      if(text!==undefined) node.textContent=text;
      return node;
    }
    const note=(text:string)=>el('div','status-note',text);
    const caption=t('Consumo e quote','Usage and quotas')+' · '+selected.label;
    const amount=dominant ? percent(dominant.usedPercent!) : counter ? new Intl.NumberFormat(selected.language,{notation:'compact'}).format(counter.value) : '—';
    const hint=dominant ? period(dominant)+' · '+amount+' '+used : counter ? counter.label+' · '+fmt.format(counter.value)
      : !data && this.pending ? t('Lettura quote…','Reading quotas…') : t('Consumo non disponibile','Usage unavailable');
    this.button.title=caption+' · '+hint;
    this.button.setAttribute('aria-label',this.button.title);
    this.button.classList.toggle('quota-low',!!dominant && dominant.usedPercent!>=90 || !!counter && counter.value<1 && !dominant);
    this.button.replaceChildren(createIcon(doc,'activity'),el('span','quota-amount',dominant || counter ? amount : 'Quota'));
    if(dominant || counter) this.button.append(el('span','quota-caption',dominant ? used : t('residui','left')));
    if(!this.detail) return;
    const content=this.detail.content;
    const unavailable=t('Quote non disponibili per questa selezione.','Quotas unavailable for this selection.');
    if(!account || !model) {
      content.replaceChildren(note(!data && this.pending ? t('Lettura quote…','Reading quotas…') : unavailable));
      return;
    }
    const source=catalogProvider(account.kind) ?? account.providerLabel;
    const title=el('div','quota-heading');
    title.append(el('strong','',selected.label),note([...new Set([source,account.label])].join(' · ')));
    const parts:HTMLElement[]=[title];
    const notice=quotaNotice(account,!!windows.length || !!counters.length,t);
    if(notice) parts.push(note(notice));
    if(windows.length && !windows.some(w=>relevant(w.bucketId)) && !counters.length)
      parts.push(note(t('Il provider non indica una quota per questo modello.','The provider reports no quota for this model.')));
    if(quota?.cooldownUntil && Date.parse(quota.cooldownUntil)>now)
      parts.push(note(t('Nuovo tentativo dal ','Retry from ')+stamp(quota.cooldownUntil)));
    function windowCard(label:string,value:string,seen:string,reset?:string,n?:number) {
      const row=el('div','status-window');
      const heading=el('div','status-row');
      heading.append(el('span','',label));
      row.append(heading);
      if(!current(reset,now) || !valid(seen) || Date.parse(seen)>now) {
        row.append(note(t('In attesa di nuovi dati','Awaiting new data')));
        return row;
      }
      const old=!fresh(seen,now);
      heading.append(el('strong','',value));
      if(n!==undefined) {
        const progress=el('progress',old?'old':n>=90?'low':'');
        progress.setAttribute('aria-label',label+' · '+used);
        progress.max=100; progress.value=n;
        row.append(progress,note(percent(100-n)+t(' residuo',' left')));
      }
      if(reset) row.append(note(t('Rinnovo ','Resets ')+stamp(reset)));
      row.append(note(t('Ultimo dato ','Last reported ')+stamp(seen)));
      return row;
    }
    const groups=[...new Set(windows.map(w=>w.bucketId))].sort((a,b)=>Number(relevant(b))-Number(relevant(a)));
    for(const id of groups) {
      const block=el('section','quota-group');
      block.dataset.selected=String(relevant(id));
      const names=models.filter(m=>id && m.quotaBucketIds?.includes(id))
        .sort((a,b)=>Number(b.id===model.id)-Number(a.id===model.id)).map(m=>m.id===model.id ? selected.label : m.label || m.model);
      const heading=el('div','quota-models');
      const shared=names.length>1 || !!id && sharedBuckets.has(id);
      heading.append(el('strong','',shared ? t('Quota condivisa','Shared quota') : t('Quota del provider','Provider quota')));
      if(names.length) heading.append(note([...new Set(names)].join(' · ')));
      const grid=el('div','status-windows');
      for(const w of windows.filter(w=>w.bucketId===id).sort((a,b)=>(a.windowMinutes ?? 0)-(b.windowMinutes ?? 0))) {
        const n=measured(w) ? w.usedPercent : undefined;
        grid.append(windowCard(period(w),n===undefined ? '—' : percent(n)+' '+used,w.observedAt ?? quota!.observedAt,w.resetAt,n));
      }
      block.append(heading,grid);
      parts.push(block);
    }
    if(counters.length) {
      const section=el('section','quota-group');
      const grid=el('div','status-windows');
      for(const c of counters) {
        const card=windowCard(c.label,fmt.format(c.value),quota!.observedAt,c.reset);
        if(c.value!==c.reported && current(c.reset,now)) card.append(note(t('Prima delle prenotazioni · ','Before reservations · ')+fmt.format(c.reported)));
        grid.append(card);
      }
      section.append(el('strong','quota-models',t('Quota account','Account quota')),grid);
      parts.push(section);
    }
    if(quota && valid(quota.observedAt)) parts.push(note(t('Rilevazione del provider · ','Provider sample · ')+stamp(quota.observedAt)));
    content.replaceChildren(...parts);
  }
}
