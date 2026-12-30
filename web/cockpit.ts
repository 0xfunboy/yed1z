import { createIcon } from './ui/icons.ts';
import type { Appearance, NetworkLink, NodeConfig, Telemetry } from '../src/contracts.ts';
import { createAppearance } from './appearance.ts';
type Measurement = {value:number; created:string; source?:'api' | 'harness'; modelLabel?:string};
type Engine = { id: string; label: string; nodeIds: string[]; status: string; switchable: boolean; canStop?: boolean };
interface Snapshot {
    nodes: NodeConfig[]; links: NetworkLink[]; telemetry: Telemetry[]; engines: Engine[];
    stats: {
        totals: { total_tokens: number | null; total_requests: number };
        activity: { api: {completed:number}; harness: {completed:number} };
        lastMeasured: Partial<Record<'ttft_ms' | 'decode_tps' | 'prefill_tps',Measurement>>;
    };
}
const field = (id: string) => document.getElementById(id)!;
const el = (tag: string, value = '', className = '') => { const e = document.createElement(tag); e.textContent = value; e.className = className; return e; };
const measure = (n: number | null | undefined, unit = '', scale = 1) => typeof n === 'number' && Number.isFinite(n) ? (n / scale).toLocaleString('it-IT', { maximumFractionDigits: 1 }) + unit : '—';
const theme = field('theme') as HTMLButtonElement;
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
const appearance = createAppearance(window, () => {
    const nextLight = document.documentElement.dataset.theme === 'dark';
    theme.replaceChildren(createIcon(document, nextLight ? 'sun' : 'moon'));
    theme.title = nextLight ? 'Attiva il tema chiaro' : 'Attiva il tema scuro';
    theme.setAttribute('aria-label',theme.title);
});
let appearanceRevision = 0;
let appearanceQueue = Promise.resolve();
function changeAppearance(change?: Appearance) {
    if (change) { appearanceRevision++; appearance.update(change); return; }
    const revision = appearanceRevision;
    appearanceQueue = appearanceQueue.then(async () => {
        try {
            const options = { cache: 'no-store' as const };
            const response = await fetch('/api/me/appearance', options);
            const saved = response.ok ? await response.json() as Appearance : undefined;
            if (saved && revision === appearanceRevision) appearance.update(saved);
        } catch { /* Signed-out and disconnected monitors retain the local appearance. */ }
    });
}
theme.onclick = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    changeAppearance({theme: next === (systemDark.matches ? 'dark' : 'light') ? 'system' : next});
};
changeAppearance();
const status: Record<string,string> = { online:'In linea', offline:'Fuori linea', unknown:'Da verificare', stale:'Campione precedente', standby:'Motore non pronto', ready:'Pronto' };
function tile(label: string, value: string) { const item = el('div','','metric'); item.append(el('span',label),el('strong',value)); return item; }
function measuredTile(label: string, reading: Measurement | undefined, unit: string) {
    const item = tile(label, measure(reading?.value, unit));
    if (reading) {
        const at = Date.parse(reading.created);
        const source = reading.source === 'api' ? 'API' : reading.source === 'harness' ? 'Harness' : undefined;
        item.append(el('small', [reading.modelLabel ?? 'Modello non disponibile', source,
            Number.isFinite(at) ? new Date(at).toLocaleString('it-IT') : undefined].filter(Boolean).join(' · ')));
    }
    return item;
}
let pendingAction='start';
let pending: string | undefined, loading = false, generation = 0, controller: AbortController | undefined;
function summary(data: Snapshot) {
    const { activity, totals, lastMeasured } = data.stats;
    field('metrics').replaceChildren(
        tile('Chiamate API completate', measure(activity.api.completed)),
        tile('Chiamate harness completate', measure(activity.harness.completed)),
        tile('Token misurati', measure(totals.total_tokens)),
        measuredTile('Ultimo primo token', lastMeasured.ttft_ms,' ms'),
        measuredTile('Ultimo decode', lastMeasured.decode_tps,' tok/s'),
        measuredTile('Ultimo prefill', lastMeasured.prefill_tps,' tok/s')
    );
    field('node-count').textContent = data.nodes.length + ' nodi';
    field('fleet').replaceChildren(...data.nodes.map(node => {
        const t = data.telemetry.find(t => t.nodeId === node.id), tag = t?.status ?? 'unknown';
        const item = el('article'), list = el('dl');
        item.append(el('span',status[tag], 'state ' + tag),el('h3',node.label),list);
        for (const [label,value] of [['CPU',measure(t?.cpuPercent,'%')],['GPU',measure(t?.gpuPercent,'%')],['Temperatura GPU',measure(t?.gpuTempC,' °C')],['Potenza GPU',measure(t?.gpuPowerW,' W')],['RAM usata',measure(t?.ramUsedBytes,' GiB',2**30)],['RAM totale',measure(t?.ramTotalBytes,' GiB',2**30)],['VRAM usata',measure(t?.gpuMemoryUsedBytes,' GiB',2**30)]]) list.append(el('dt',label),el('dd',value));
        if (t?.observedAt) item.append(el('small',new Date(t.observedAt).toLocaleTimeString('it-IT')));
        return item;
    }));
    const nodeNames = new Map(data.nodes.map(node => [node.id, node.label]));
    field('links').replaceChildren(...data.links.map(l => el('span',(nodeNames.get(l.from) ?? l.from) + ' ↔ ' + (nodeNames.get(l.to) ?? l.to) + ' · ' + l.label)));
    const parent = field('engines');
    for (const engine of data.engines) {
        let row = Array.from(parent.children).find(r => (r as HTMLElement).dataset.engine === engine.id) as HTMLElement | undefined;
        if (!row) {
            row = el('div','','engine'); row.dataset.engine = engine.id;
            const actions = el('div', '', 'engine-actions');
            row.append(el('strong',engine.label),el('span','','state'),actions);
            if (engine.switchable) { const b = el('button','Attiva') as HTMLButtonElement; b.onclick = () => void activate(engine.id); actions.append(b); }
            if (engine.canStop) { const b=el('button','Arresta') as HTMLButtonElement; b.onclick=()=>void activate(engine.id,'stop'); actions.append(b); }
            parent.append(row);
        }
        const state = row.children[1]; state.textContent = status[engine.status] ?? engine.status; state.className = 'state ' + engine.status;
    }
    field('stamp').textContent = 'Aggiornato alle ' + new Date().toLocaleTimeString('it-IT');
}
async function refresh() {
    if (loading) return; loading = true;
    try { const r = await fetch('/api/dashboard',{cache:'no-store'}); if (r.status === 401) field('access').hidden = false;
        if (!r.ok) throw Error('Monitor in attesa del collegamento'); summary(await r.json()); }
    catch (e) { field('stamp').textContent = (e as Error).message; } finally { loading = false; }
}
async function activate(id: string, action='start', token?:string) {
    if (controller) return;
    if (!token) {
        pending = id; pendingAction=action;
        field('access').hidden = false; field('credential').focus();
        field('feedback').textContent = 'Conferma con una chiave operatore.';
        return;
    }
    controller = new AbortController();
    const n = ++generation; field('feedback').textContent = 'Verifica e prenotazione del motore…';
    try {
        const r = await fetch('/api/switch',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({providerId:id,action}),signal:controller.signal});
        if (r.status === 401) { pending = id; pendingAction=action; field('access').hidden = false; field('credential').focus(); field('feedback').textContent = 'Accedi per attivare il motore.'; return; }
        const data = await r.json(); if (!r.ok) throw Error(data.error);
        field('feedback').textContent = data.stopped ? 'Motore arrestato' : 'Motore pronto · ' + data.model; await refresh();
    } catch(e) { if (n === generation) field('feedback').textContent = (e as Error).message; } finally { controller = undefined; }
}
field('access').onsubmit = async event => {
    event.preventDefault(); const input = field('credential') as HTMLInputElement;
    const token = input.value.trim(), id = pending;
    input.value = '';
    if (!token) return;
    if (id) {
        pending = undefined;
        field('access').hidden = true;
        await activate(id,pendingAction,token);
        return;
    }
    try {
        const response = await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})});
        const result = await response.json();
        if (!response.ok) throw Error(result.error);
        field('access').hidden = true;
        await refresh();
    } catch(e) { field('feedback').textContent = (e as Error).message; }
};
field('dismiss').onclick = () => { (field('credential') as HTMLInputElement).value = ''; pending = undefined; field('access').hidden = true; };
void refresh(); setInterval(() => { if (!document.hidden) void refresh(); }, 4000);
