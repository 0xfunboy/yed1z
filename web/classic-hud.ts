import { createIcon } from './ui/icons.ts';
import type { Telemetry } from '../src/contracts.ts';

/** Public instruments use only coordinator observations. Times stay attached to their readings. */
type Language = 'it' | 'en';
type Source = 'harness' | 'api';
/** Match the credential control to its next action on opening, toggling or changing language. */
export function operatorDialogIcons(doc: Document, language: Language, visible: boolean): void {
  const input = doc.querySelector<HTMLInputElement>('#admin-key-input');
  const visibility = doc.getElementById('btn-toggle-key-eye');
  const close = doc.querySelector<HTMLButtonElement>('.modal-close-btn');
  if (input && visibility) {
    input.type = visible ? 'text' : 'password';
    const label = language === 'it' ? visible ? 'Nascondi chiave' : 'Mostra chiave' : visible ? 'Hide key' : 'Show key';
    visibility.title = label;
    visibility.setAttribute('aria-label', label);
    visibility.replaceChildren(createIcon(doc, visible ? 'eyeOff' : 'eye'));
  }
  if (close) {
    close.title = language === 'it' ? 'Chiudi (Esc)' : 'Close (Esc)';
    close.setAttribute('aria-label', close.title);
    if (!close.firstElementChild) close.replaceChildren(createIcon(doc, 'close'));
  }
}

type NumericField = 'decode_tps' | 'prefill_tps' | 'ttft_ms';
interface Sample extends Partial<Record<NumericField, number | null>> { created: string; source?: Source }
interface NodeReading {
  nodeId: string; status: string; observedAt?: string; metricObservedAt?: Record<string, string>;
  fanEstimate?: Telemetry['fanEstimate'];
  [key: string]: unknown;
}
interface LinkReading { id: string; address?:string; subnet?:string; rttMs?: number; rttObservedAt?: string; rttStatus?: string; speedMbps?: number; speedObservedAt?: string }
interface Snapshot {
  server_time?: string; in_flight?: number;
  nodes?: { id: string; label: string }[];
  speculative?: {accepted:number; drafted:number; percent:number; observedAt:string; providerId:string; model?:string; status:string};
  upstreamTelemetry?: NodeReading[]; links?: LinkReading[];
  engines?: {id: string; label: string; nodeIds: string[]; switchable?: boolean; load?: string; status: string; readinessObservedAt?:string; lastReadiness?:{status:string;observedAt:string}}[];
  models?: {providerId: string; model: string; label: string; nodeIds: string[]; enabled: boolean; archived?: boolean}[];
  stats?: {
    samples?: Sample[]; latest?: Sample; totals?: {total_tokens?: number};
    legacy?: {totals: {total_requests?: number; total_tokens?: number}; importedAt?: string};
    lastMeasured?: Partial<Record<NumericField, {value: number; created: string; source?: Source}>>;
    activity?: {api: {completed: number; inFlight: number}; harness: {completed: number; activeRuns: number}};
  };
}
interface Dial {
  (id: string, value: number, min: number, max: number, unit: string, warn: number, critical: number): void;
}
const byId = (id: string) => document.getElementById(id);
const numeric = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const number = (value: number, lang: Language, decimals = 1) => value.toLocaleString(lang, {maximumFractionDigits: decimals});
const copy = {
  it: {last: 'Ultimo', observed: 'Misurato', unknown: 'Nessuna misura', scope: 'inferenze misurate', noTiming: 'In attesa di una misura di inferenza', api: 'API', harness: 'Harness', active: 'in corso', finished: 'completate', runs: 'run attive', offline: 'Scollegato', waiting: 'In attesa', other: 'Altri', online: 'Online', stale: 'Ultimo campione', nodes: 'nodi online', standby: 'Standby', ready: 'Pronto'},
  en: {last: 'Last', observed: 'Measured', unknown: 'No reading', scope: 'measured inferences', noTiming: 'Waiting for an inference measurement', api: 'API', harness: 'Harness', active: 'in flight', finished: 'completed', runs: 'active runs', offline: 'Disconnected', waiting: 'Waiting', other: 'Other', online: 'Online', stale: 'Last sample', nodes: 'nodes online', standby: 'Standby', ready: 'Ready'}
};
function stamp(iso: string | undefined, lang: Language) {
  const time = Date.parse(iso ?? '');
  return Number.isFinite(time) ? new Date(time).toLocaleString(lang, {month:'2-digit',day:'2-digit', hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}) : '';
}
function text(id: string, value: string) {
  const el = byId(id);
  if (el && el.textContent !== value) el.textContent = value;
}
function field(id: string, value: string, when: string | undefined, historical: boolean, lang: Language, provenance?: string) {
  const el = byId(id);
  if (!el) return;
  const at = stamp(when, lang);
  const label = at ? [historical ? copy[lang].last : undefined, provenance ?? (historical ? undefined : copy[lang].observed), at].filter(Boolean).join(' · ') : '';
  el.title = label || (value === '—' ? copy[lang].unknown : '');
  el.replaceChildren(value);
  if (historical && value !== '—' && at) {
    const small = document.createElement('small');
    small.className = 'reading-time';
    small.textContent = [copy[lang].last, at].join(' · ');
    el.append(small);
  }
}
const nodeIds = [['node01', 'strix01'], ['node02', 'strix02'], ['aireward', 'aireward']] as const;
function nodes(data: Snapshot, lang: Language, connected: boolean, dial: Dial, bar: (id: string, pct: number) => void) {
  const l = copy[lang];
  if (data.nodes?.length) {
    const names = new Map(data.nodes.map(node => [node.id, node.label]));
    for (const label of document.querySelectorAll<HTMLElement>('[data-server-node]')) {
      const name = names.get(label.dataset.serverNode ?? '');
      if (name && label.textContent !== name) label.textContent = name;
    }
  }
  let online = 0;
  for (const [prefix,id] of nodeIds) {
    const n = data.upstreamTelemetry?.find(n => n.nodeId === id);
    const live = connected && n?.status === 'online';
    if (live) online++;
    const fan = prefix === 'aireward' && numeric(n?.gpuFanPercent) ? 'gpuFanPercent' : 'fanRpm';
    const estimate = prefix !== 'aireward' ? n?.fanEstimate : undefined;
    const useEstimate = estimate && !numeric(n?.fanRpm);
    const metrics: [string, string, string, string?, number?][] = [
      ['temp-val','cpuTempC','°C','temp',105], ['cpu-temp-val','cpuTempC','°C','cpu-temp',105],
      ['gpu-temp','gpuTempC','°C'], ['gpu-temp-val','gpuTempC','°C','gpu-temp',100],
      ['power-val','gpuPowerW',' W','power',prefix === 'aireward' ? 350 : 140],
      ['gpu-load','gpuPercent','%'], ['sclk','gpuClockMHz',' MHz'], ['nvme-temp','nvmeTempC','°C'],
      ['fan-val',fan,fan === 'fanRpm' ? ' RPM' : '%','fan',fan === 'fanRpm' ? 5000 : 100]
    ];
    for (const [suffix,key,unit,dialId,max] of metrics) {
      const fanEstimate = key === fan && useEstimate ? estimate : undefined;
      const v = fanEstimate?.rpm ?? n?.[key];
      const observed = fanEstimate?.observedAt ?? n?.metricObservedAt?.[key] ?? n?.observedAt;
      const provenance = fanEstimate ? (lang === 'it' ? 'Stima' : 'Estimate') : undefined;
      field(prefix+'-'+suffix, numeric(v) ? number(v,lang)+unit : '—', numeric(v) ? observed : undefined, !live || observed !== n?.observedAt, lang, provenance);
      if (fanEstimate) {
        const el = byId(prefix+'-'+suffix);
        if (el) el.title += ' · ' + (lang === 'it' ? 'Curva storica' : 'Legacy curve') + ' · Tctl ' + number(fanEstimate.cpuTempC,lang)+' °C · APU '+number(fanEstimate.apuPowerW,lang)+' W';
      }
      if (fan === 'fanRpm' && key === fan && !numeric(v) && n?.status === 'online') {
        const name = lang === 'it' ? 'RPM non esposti' : 'RPM unavailable';
        text(prefix+'-'+suffix,name);
        const el = byId(prefix+'-'+suffix);
        if (el) el.title = name;
      }
      if (dialId && max) {
        const canvas = byId('dial-'+prefix+'-'+dialId) as HTMLCanvasElement | null;
        if (!canvas) continue;
        const strixFan = key === 'fanRpm' && prefix !== 'aireward';
        dial(canvas.id,numeric(v) ? v : NaN,0,max,unit,strixFan ? 3500 : max*.82,strixFan ? 4400 : max*.93);
      }
    }
    for (const [key,used,total] of [['ram','ramUsedBytes','ramTotalBytes'],['disk','diskUsedBytes','diskTotalBytes'],['vram','gpuMemoryUsedBytes','gpuMemoryTotalBytes']]) {
      const u = n?.[used], t = n?.[total];
      const times = [used,total].filter(k => numeric(n?.[k])).map(k => n?.metricObservedAt?.[k] ?? n?.observedAt).filter((at): at is string => !!at).sort();
      const label = numeric(u) || numeric(t) ? [u,t].map(v => numeric(v) ? number(v / 2**30,lang) : '—').join(' / ')+' GiB' : '—';
      field(prefix+'-'+key+'-text',label,times[0],!live || times[0] !== n?.observedAt,lang);
      bar(prefix+'-'+key+'-leds', numeric(t) && t > 0 && numeric(u) ? u*100/t : 0);
    }
    const pill = byId(prefix+'-alert-pill');
    if (pill) {
      pill.className = 'alert-pill-retro alert-'+(live ? 'healthy' : 'warn');
      pill.textContent = live ? l.online : n?.status === 'offline' || !connected ? l.offline : n?.observedAt ? l.stale : l.waiting;
      pill.title = stamp(n?.observedAt,lang);
    }
  }
  text('hud-nodes-online',connected ? online+' / '+nodeIds.length+' '+l.nodes : l.offline);
  for (const [id,target] of [['tb','link-rtt-val'],['lan','lan-rtt-val']]) {
    const link = data.links?.find(l => l.id === id);
    const speed = link?.speedMbps;
    const rate = numeric(speed) ? (speed >= 1000 ? number(speed/1000,lang)+' Gbps' : number(speed,lang)+' Mbps') : undefined;
    const destination = connected ? (id === 'tb' ? link?.subnet ?? link?.address : link?.address) : undefined;
    const label = [rate, destination ? '['+destination+']' : undefined].filter(Boolean).join(' ') || '—';
    field(id === 'tb' ? 'link-speed-val' : 'lan-speed-val', label, link?.speedObservedAt, !connected || link?.rttStatus !== 'online' || link?.speedObservedAt !== link?.rttObservedAt,lang);
    const value = link?.rttMs;
    field(target, numeric(value) ? number(value,lang,3)+' ms' : '—', link?.rttObservedAt, !connected || link?.rttStatus !== 'online',lang);
  }
}
type ScopeMode = 'network' | 'throughput';
type TracePoint = { at: string; value: number; breakBefore: boolean };
const networkTraces = new Map<string,{points: TracePoint[]; interrupted: boolean}>();
let chosenMode: ScopeMode | undefined;
export function chooseScope(mode: ScopeMode) { chosenMode = mode; }
export function forgetNetwork() { networkTraces.clear(); }

function collectNetwork(links: LinkReading[], connected: boolean) {
  for (const id of ['tb','lan']) {
    const stream = networkTraces.get(id) ?? {points: [], interrupted:false};
    networkTraces.set(id,stream);
    const link = links.find(item => item.id === id);
    const live = connected && link?.rttStatus === 'online';
    const at = link?.rttObservedAt, value = link?.rttMs;
    if (at && Number.isFinite(Date.parse(at)) && numeric(value) && (!stream.points.length || Date.parse(at) > Date.parse(stream.points.at(-1)!.at))) {
      stream.points.push({at,value,breakBefore:stream.interrupted || !live});
      if (stream.points.length > 120) stream.points.shift();
      stream.interrupted = !live;
    } else if (!live) {
      stream.interrupted = true;
    }
  }
}

function drawScope(samples: Sample[], lang: Language) {
  const points = samples.filter(s => numeric(s.decode_tps) || numeric(s.prefill_tps));
  const mode = chosenMode ?? (points.length ? 'throughput' : 'network');
  for (const m of ['throughput','network']) byId('scope-'+m)?.setAttribute('aria-pressed',String(mode === m));
  const canvas = byId('osc-canvas') as HTMLCanvasElement | null;
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return;
  const network = mode === 'network';
  text('scope-ch1',network ? 'USB4' : 'Decode');
  text('scope-ch2',network ? 'LAN' : 'Prefill');
  const traces = network
    ? ['tb','lan'].map(id => networkTraces.get(id)?.points ?? [])
    : (['decode_tps','prefill_tps'] as const).map(field => points.flatMap((s,i) => numeric(s[field]) ? [{at:s.created,value:s[field],breakBefore:!numeric(points[i-1]?.[field]), index:i}] : []));
  const networkTimes = network ? traces.flatMap(line => line.map(p => Date.parse(p.at))) : [];
  const latest = network ? (networkTimes.length ? new Date(Math.max(...networkTimes)).toISOString() : undefined) : points.at(-1)?.created;
  const oldest = networkTimes.length ? Math.min(...networkTimes) : 0, newest = networkTimes.length ? Math.max(...networkTimes) : 0;
  const quantity = network ? networkTimes.length : points.length;
  const unit = network ? (lang === 'it' ? 'letture RTT' : 'RTT readings') : copy[lang].scope;
  const empty = network ? (lang === 'it' ? 'In attesa di una misura RTT' : 'Waiting for an RTT reading') : copy[lang].noTiming;
  text('scope-caption',quantity ? quantity+' '+unit+' · '+stamp(latest,lang) : empty);
  canvas.setAttribute('aria-label',byId('scope-caption')?.textContent ?? '');
  const width = Math.max(1, Math.round(canvas.clientWidth || 300)), height = Math.max(1,Math.round(canvas.clientHeight || 150));
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(width*dpr) || canvas.height !== Math.round(height*dpr)) {
    canvas.width = Math.round(width*dpr); canvas.height = Math.round(height*dpr);
  }
  ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,width,height);
  const max = Math.max(network ? .001 : 1,...traces.flatMap(line => line.map(p=>p.value)));
  text('scope-scale', quantity ? '0–'+number(max,lang,network ? 3 : 1)+(network ? ' ms' : ' tok/s') : '');
  for (const [index,line] of traces.entries()) {
    ctx.strokeStyle = ctx.fillStyle = index === 0 ? '#50edac' : '#b8a3ff';
    ctx.lineWidth = 1.6; ctx.beginPath();
    line.forEach((p,i) => {
      // Throughput is indexed by real inference; RTT uses elapsed observation time.
      const position = network
        ? (newest === oldest ? .5 : (Date.parse(p.at)-oldest)/(newest-oldest))
        : (points.length === 1 ? .5 : (p as TracePoint & {index:number}).index/(points.length-1));
      const x = 5 + position*(width-10), y = height-5-(height-12)*p.value/max;
      if (!i || p.breakBefore) ctx.moveTo(x,y); else ctx.lineTo(x,y);
      ctx.fillRect(x-1.5,y-1.5,3,3);
    });
    ctx.stroke();
  }
}
function inference(data: Snapshot, lang: Language, connected: boolean) {
  const c = copy[lang], s = data.stats, a = s?.activity;
  const samples = s?.samples ?? (s?.latest ? [s.latest] : []);
  collectNetwork(data.links ?? [],connected);
  drawScope(samples,lang);
  const metrics: [NumericField,string[],string][] = [
    ['decode_tps',['wf-tps-val','osc-decode-val'],' tok/s'],['prefill_tps',['osc-prefill-val'],' tok/s'],['ttft_ms',['wf-ttft-val'],' ms']
  ];
  for (const [key,targets,unit] of metrics) {
    const measured = s?.lastMeasured?.[key];
    const sample = measured ?? [...samples].reverse().find(row => numeric(row[key]));
    const value = measured?.value ?? (sample as Sample | undefined)?.[key];
    for (const id of targets) {
      field(id,numeric(value) ? number(value,lang)+unit : '—',sample?.created,true,lang);
      const el = byId(id);
      if (el && sample?.source) el.title += ' · '+c[sample.source];
    }
  }
  const spec = data.speculative;
  for (const id of ['osc-acc-val','wf-acc-val']) {
    const el = byId(id);
    field(id,numeric(spec?.percent) ? number(spec.percent,lang)+'%' : '—',spec?.observedAt,!connected || spec?.status !== 'online',lang);
    if (el && spec) {
      const detail = lang === 'it' ? 'accettati/proposti dall’avvio del motore' : 'accepted/drafted since engine startup';
      el.title += ' · '+spec.accepted+'/'+spec.drafted+' '+detail+' · '+spec.providerId+(spec.model ? ' / '+spec.model : '');
    }
  }
  const legacy = s?.legacy;
  const summary = byId('legacy-totals');
  if (summary) {
    summary.hidden = !legacy;
    if (legacy) {
      const label = lang === 'it' ? 'Storico importato' : 'Imported history';
      const requests = lang === 'it' ? 'richieste' : 'requests';
      const total = legacy.totals;
      summary.textContent = label+(legacy.importedAt ? ' · '+stamp(legacy.importedAt,lang) : '')+' · '+
        (numeric(total?.total_requests) ? number(total.total_requests,lang) : '—')+' '+requests+' · '+
        (numeric(total?.total_tokens) ? number(total.total_tokens,lang) : '—')+' token';
    } else summary.textContent = '';
  }
  text('wf-inflight-val',numeric(data.in_flight) ? number(data.in_flight,lang)+' REQ' : '—');
  for (const source of ['api','harness'] as const) {
    const counts = a?.[source], active = source === 'api' ? a?.api.inFlight : a?.harness.activeRuns;
    const summary = counts && numeric(active) ? number(active,lang)+' '+(source === 'api' ? c.active : c.runs)+' · '+number(counts.completed,lang)+' '+c.finished : '—';
    field('activity-'+source,summary,data.server_time,!connected,lang);
  }
  const inFlight = (a?.api.inFlight ?? 0) + (a?.harness.activeRuns ?? 0);
  document.body.classList.toggle('pipeline-working', connected && inFlight > 0);
  text('total-tokens-badge',numeric(s?.totals?.total_tokens) ? number(s.totals.total_tokens,lang) : '—');
}
export function engineLabel(engine: NonNullable<Snapshot['engines']>[number],lang:Language,connected:boolean,feedAt?:string) {
  const state=(value:string)=>value==='ready'?copy[lang].ready:value==='standby'?copy[lang].standby:copy[lang].unknown;
  const last=engine.lastReadiness ?? (!connected && engine.status!=='unknown' ? {status:engine.status,observedAt:engine.readinessObservedAt ?? feedAt} : undefined);
  // A stopped engine has no readiness endpoint. Show how to use it when the
  // shared node is available; never infer readiness from free capacity.
  const onDemand = connected && engine.switchable && engine.status === 'unknown';
  const label = onDemand && engine.load === 'available' ? (lang === 'it' ? 'Su richiesta' : 'On demand')
    : onDemand && engine.load === 'busy' ? (lang === 'it' ? 'Risorsa occupata' : 'Resource busy')
    : undefined;
  if (last) return (label ?? copy[lang].unknown)+' · '+copy[lang].last+': '+state(last.status)+' · '+stamp(last.observedAt,lang);
  if (label) return label;
  return state(engine.status);
}
interface SwitchControls {
  unlocked: boolean;
  pending: ReadonlySet<string>;
  select: (providerId: string) => void;
}
type Engine = NonNullable<Snapshot['engines']>[number];
type Group = Map<Engine, string[]>;

// A switch loads one engine. Routes sharing it are separate chat choices, even
// when both use the same weights (for example GLM and its abliterated variant).
function engineButtons(id: string, group: Group, lang: Language, connected: boolean, controls: SwitchControls) {
  const row = byId(id);
  if (!row) return;
  const previous = new Map([...row.querySelectorAll('button')].map(b => [b.dataset.providerId, b]));
  const busy = [...group.keys()].some(e => controls.pending.has(e.id));
  const buttons = [];
  for (const [engine, labels] of group) {
    let button = previous.get(engine.id);
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'switch-btn';
      button.dataset.providerId = engine.id;
      const pip = document.createElement('span'), info = document.createElement('span');
      const title = document.createElement('span'), description = document.createElement('span');
      pip.className = 'btn-pip';
      info.className = 'btn-info';
      title.className = 'btn-title';
      description.className = 'btn-desc';
      info.append(title, description);
      button.append(pip, info);
    }
    const ready = connected && engine.status === 'ready';
    const pending = controls.pending.has(engine.id);
    button.disabled = !connected || busy;
    button.classList.toggle('is-locked', !controls.unlocked);
    button.classList.toggle('active', ready);
    button.classList.toggle('loading', pending);
    button.setAttribute('aria-busy', String(pending));
    button.onclick = () => controls.select(engine.id);
    const status = pending ? (lang === 'it' ? 'Cambio in corso' : 'Switching')
      : connected ? engineLabel(engine, lang, true) : copy[lang].offline;
    const names = labels.map(label => label.split(' · ')[0]);
    const title = (new Set(names).size === labels.length ? names : labels).join(' / ');
    const detail = labels.length === 1 ? labels[0].split(' · ').slice(1).join(' · ')
      : labels.length + (lang === 'it' ? ' varianti' : ' variants');
    button.querySelector('.btn-title')!.textContent = (controls.unlocked ? '⚡ ' : '🔒 ') + title;
    button.querySelector('.btn-desc')!.textContent = [detail, status].filter(Boolean).join(' · ');
    buttons.push(button);
  }
  // An unchanged set of buttons must retain keyboard focus during polling.
  if (row.children.length !== buttons.length || buttons.some((button,i) => row.children[i] !== button)) {
    row.replaceChildren(...buttons);
  }
}

export function routes(data: Snapshot, lang: Language, connected: boolean, controls?: SwitchControls) {
  const engines = new Map(data.engines?.map(e => [e.id, e]));
  const cuda: Group = new Map(), strix: Group = new Map();
  const added = new Set<string>();
  const links = [];
  for (const model of data.models ?? []) {
    const provider = engines.get(model.providerId);
    if (!model.enabled || model.archived || !provider) continue;
    const group = model.nodeIds.includes('aireward') ? cuda :
      model.nodeIds.some(id => id === 'strix01' || id === 'strix02') ? strix : undefined;
    if (!group) continue;
    const query = new URLSearchParams({view:'control', provider:model.providerId, model:model.model});
    const href = '/control#'+query;
    if (added.has(href)) continue;
    added.add(href);
    if (provider.switchable) {
      const labels = group.get(provider) ?? [];
      labels.push(model.label);
      group.set(provider, labels);
    }
    if (group !== cuda) continue;
    const a = document.createElement('a'), label = document.createElement('span'), state = document.createElement('small');
    a.href = href;
    label.textContent = model.label;
    state.textContent = engineLabel(provider,lang,connected,data.server_time);
    a.append(label,state); links.push(a);
  }
  if (controls) {
    engineButtons('strix-engine-switches', strix, lang, connected, controls);
    engineButtons('cuda-engine-switches', cuda, lang, connected, controls);
  }
  const list = byId('cuda-model-routes');
  if (!list) return;
  // Preserve keyboard focus when a routine poll confirms an unchanged catalog.
  const signature = JSON.stringify(links.map(a => [a.getAttribute('href'),a.textContent]));
  if (signature !== list.dataset.routes) { list.replaceChildren(...links); list.dataset.routes = signature; }
}
export function readings(data: Snapshot, lang: Language, connected: boolean, dial: Dial, bar: (id: string,pct: number) => void, controls?: SwitchControls) {
  nodes(data,lang,connected,dial,bar);
  inference(data,lang,connected);
  routes(data,lang,connected,controls);
  const engines=data.engines ?? [];
  const active=engines.filter(e=>e.status==='ready').map(e=>e.label).join(' + ');
  const historical=engines.filter(e=>e.status==='unknown' && e.lastReadiness?.status==='ready')
    .map(e=>e.label+' · '+stamp(e.lastReadiness!.observedAt,lang)).join(' + ');
  const current=active || (engines.every(e=>e.status==='standby') && engines.length ? copy[lang].standby : copy[lang].unknown);
  const lastActive=engines.filter(e=>e.status==='ready').map(e=>e.label+' · '+stamp(e.readinessObservedAt ?? data.server_time,lang)).join(' + ');
  const last=connected ? historical : [lastActive,historical].filter(Boolean).join(' + ');
  const summary=(connected ? current : copy[lang].unknown)+(last ? ' · '+copy[lang].last+': '+last : '');
  text('active-model-title',engines.length ? summary : '—');
  text('cfs-active-summary',connected ? current : copy[lang].offline);
  text('feed-status',(connected ? 'Online' : copy[lang].offline)+(data.server_time ? ' · '+stamp(data.server_time,lang) : ''));
}
export function dailyBreakdown(totals: Record<string, number|undefined>): number[] {
  const [deepseek,qwen,glm] = ['deepseek','qwen','glm'].map(k => totals[k] ?? 0);
  return [deepseek,qwen,glm,totals.other ?? Math.max(0,(totals.total ?? 0)-deepseek-qwen-glm)];
}
