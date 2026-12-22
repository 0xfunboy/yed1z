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

// Selection precedes admission. A queue or a switch may still follow it.
// Translate only known routing reasons and leave the original in the details.
const workloads = new Map<string,[string,string]>([
    ['Richiesta breve',['questa richiesta breve','this short request']],
    ['Conversazione',['questa conversazione','this conversation']],
    ['Interfaccia e grafica',['il lavoro su interfaccia e grafica','this design task']],
    ['Sviluppo',['questa attività di sviluppo','this coding task']],
    ['Analisi complessa',['questa analisi complessa','this complex analysis']],
]);
function selectionSentence(event: TaskStep, en: boolean) {
    const model = visibleToolText(event.model ?? '').trim();
    if (!model) return en ? 'The model name is unavailable.' : 'Il nome del modello non è disponibile.';
    if (event.reason === 'Modello scelto per la conversazione.')
        return en ? `“${model}” is the model selected for this chat.` : `«${model}» è il modello scelto per questa chat.`;
    const [label, criterion] = event.reason?.split(' · ',2) ?? [];
    const purpose = workloads.get(label);
    if (purpose && ['modello scelto','locale per preservare la quota cloud','inferenza locale','alternativa cloud autorizzata'].includes(criterion))
        return en ? `YED1Z automatically selected “${model}” for ${purpose[1]}.`
            : `YED1Z ha selezionato automaticamente «${model}» per ${purpose[0]}.`;
    return en ? `“${model}” is the initial choice for this request.` : `«${model}» è la prima scelta per questa richiesta.`;
}

// Describe the purpose in the selected language. Only the disclosure shows
// the original reason, which can refer to an earlier attempt or provider.
export function eventExplanation(event: TaskStep, en: boolean, live: boolean) {
    const active = live && (event.state === 'running' || event.state === 'waiting' || event.state === 'retrying');
    switch (event.kind) {
        case 'selection': return selectionSentence(event,en);
        case 'queue': return active
            ? (en ? 'I’m waiting for the model to become available.' : 'Attendo che il modello sia disponibile.')
            : (en ? 'The request waited for a free model slot.' : 'La richiesta è rimasta in coda in attesa di un posto libero.');
        case 'switch': return event.title === 'Cambio account'
            ? (en ? 'I’ll keep the same model and use another authorized account.' : 'Mantengo lo stesso modello e passo a un altro account autorizzato.')
            : (en ? 'I’ll continue the turn with another authorized model.' : 'Proseguo il turno con un altro modello autorizzato.');
        case 'resume': return en ? 'I’ll pick up from the results saved in this turn.' : 'Riparto dai risultati salvati in questo turno.';
        case 'compact': return en ? 'I’ll summarize earlier work to make room for the next steps.' : 'Riassumo il lavoro svolto per lasciare spazio ai prossimi passaggi.';
        case 'delegate': return en ? 'I’ll assign this part of the work to another agent.' : 'Affido questa parte del lavoro a un altro agente.';
        case 'verify': return en ? 'I’ll compare the reported results with the actions recorded in this turn.' : 'Confronto i risultati dichiarati con le azioni registrate nel turno.';
        case 'activate': return en ? 'I’ll prepare the model to handle this request.' : 'Preparo il modello per elaborare la richiesta.';
        case 'checkpoint': return en ? 'I’ll save the current results so the work can resume from here.' : 'Salvo i risultati ottenuti per poter ripartire da qui.';
        case 'recover':
            if (event.title === 'Revisione del piano')
                return en ? 'The last attempt yielded no new information. I’ll try a different approach.'
                    : 'L’ultimo tentativo non ha aggiunto informazioni. Cerco un’altra strada.';
            if (event.title === 'Nuovo tentativo di lettura')
                return en ? 'I’ll check whether I can now read the requested data.' : 'Controllo se ora riesco a leggere i dati richiesti.';
            if (event.reason?.startsWith('Limite di generazione raggiunto.') || event.reason?.startsWith('Generazione ripetitiva scartata.'))
                return en ? 'I’ll discard the incomplete proposal and ask for a shorter step.' : 'Scarto la proposta incompleta e chiedo un passaggio più breve.';
            return en ? 'I’ll check how to continue from the available results.' : 'Valuto come proseguire dai risultati disponibili.';
        default: return en ? 'YED1Z recorded an update to this turn.' : 'YED1Z ha registrato un aggiornamento del turno.';
    }
}

const englishTitles = new Map([
    ['Cambio account','Account switch'],
    ['Revisione del piano','Plan review'],
    ['Nuovo tentativo di lettura','Read retry'],
    ['Controllo delle ricevute','Receipt check'],
    ['Ripresa con un altro modello','Resumed with another model'],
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
    const caption = event.title ? (en ? englishTitles.get(event.title) ?? title : visibleToolText(event.title)) : title;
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
