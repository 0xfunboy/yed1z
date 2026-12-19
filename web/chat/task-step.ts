import type { TaskStep } from '../../src/contracts.ts';
import type { ViewControls } from '../ui/controls.ts';
import { visibleToolText } from '../../src/shared/turn-trace.ts';

type Controls = Pick<ViewControls, 'document'|'el'|'pill'|'time'>;

const names = new Map<string,[string,string]>([
    ['selection',['Scelta del modello','Model selection']],
    ['queue',['Attesa del modello','Waiting for a model']],
    ['switch',['Cambio modello','Model switch']],
    ['resume',['Ripresa del turno','Turn resumed']],
    ['compact',['Compattazione del contesto','Context compaction']],
    ['delegate',['Delega','Delegation']],
    ['verify',['Verifica','Verification']],
    ['recover',['Recupero','Recovery']],
    ['activate',['Avvio del modello','Model activation']],
    ['checkpoint',['Salvataggio dei progressi','Saving progress']],
]);
const labels = new Map<string,[string,string,string]>([
    ['running',['In corso','Running','running']],
    ['waiting',['In attesa','Waiting','pending']],
    ['completed',['Completato','Completed','succeeded']],
    ['failed',['Fallito definitivamente','Failed permanently','failed']],
    ['recovered',['Recuperato','Recovered','succeeded']],
    ['retrying',['Nuovo tentativo','Retrying','pending']],
    ['interrupted',['Interrotto','Interrupted','interrupted']],
]);

/** Coordinator records have an action boundary, including status entries.
 * The server clock can move backwards. Keep the recorded order for ties. */
export function taskEvents(timeline?: readonly TaskStep[]) {
    return timeline?.filter(step=>names.has(step.kind) && Number.isSafeInteger(step.afterActions) && step.afterActions>=0)
        .sort((a,b)=>a.afterActions-b.afterActions) ?? [];
}

export function taskEvent(ui: Controls, group: HTMLLIElement, event: TaskStep, taskId: string|undefined, live: boolean) {
    const en = ui.document.documentElement.lang === 'en';
    const index = en ? 1 : 0;
    const card = ui.el('details','trace-event');
    card.dataset.traceKey = 'event-'+taskId+'-'+event.id;
    if (live) card.dataset.liveProgress = '';
    const header = ui.el('summary','trace-tool-header');
    const title = names.get(event.kind)![index];
    const pending = event.state === 'running' || event.state === 'waiting' || event.state === 'retrying';
    const state = pending && !live ? 'interrupted' : event.state;
    if (pending && live) {
        group.dataset.phase = state;
        if (state === 'running') group.dataset.executing = '';
    }
    const label = state && labels.get(state);
    const model = visibleToolText([...new Set([event.previous,event.model].filter(Boolean))].join(' → '));
    const caption = !en && event.title ? visibleToolText(event.title)
        : en && event.title === 'Cambio account' ? 'Account switch' : title;
    header.append(ui.el('strong','trace-tool-title',caption),ui.el('span','trace-tool-preview',model),
        label ? ui.pill(label[2],label[index]) : ui.pill('recorded',en ? 'Recorded' : 'Registrato'));
    const data = ui.el('dl','trace-event-detail');
    function field(key:string, value?:string) {
        if (value) data.append(ui.el('dt','',key),ui.el('dd','',visibleToolText(value)));
    }
    if (Number.isFinite(Date.parse(event.at))) field(en?'Time':'Ora',ui.time(event.at));
    if (event.durationMs !== undefined && Number.isFinite(event.durationMs) && event.durationMs >= 0) {
        const seconds = (event.durationMs/1000).toLocaleString(en?'en':'it',{maximumFractionDigits:2});
        field(en?'Duration':'Durata', event.durationMs < 1000 ? event.durationMs+' ms' : seconds+' s');
    }
    field(en?'Previous model':'Modello precedente',event.previous);
    field(en?'Model':'Modello',event.model);
    field(en?'Reason':'Motivo',event.reason);
    card.append(header,data);
    group.append(card);
}
