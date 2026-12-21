import { collapseButton } from './collapse.ts';
import { visibleToolText } from '../../src/shared/turn-trace.ts';
import type { ViewControls } from '../ui/controls.ts';

type Controls = Pick<ViewControls,'el'|'button'|'document'>;

export interface ReasoningSignal {
    reasoningStartedAt?: string;
    thinkingMs?: number;
}

/** Index only the public paragraphs already approved for display. In particular,
 * never summarize action results, tool arguments, local descriptions or raw deltas. */
export interface PublicNote {
    step: HTMLLIElement;
    content: Node[];
}

// Mount an open index during the same repaint as the steps. Waiting for the
// asynchronous toggle here would lose keyboard focus and shift the transcript.
const mount = new WeakMap<HTMLDetailsElement, () => void>();
export function restoreReasoning(previous: HTMLDetailsElement, next: HTMLDetailsElement) {
    if (!previous.open || !next.open || !mount.has(next)) return;
    if (previous.hasAttribute('data-all-notes')) next.dataset.allNotes = '';
    mount.get(next)!();
    const active = previous.ownerDocument.activeElement;
    if (active && previous.contains(active) && active.matches('button')) {
        const key = active.getAttribute('data-note');
        return next.querySelector<HTMLElement>(key ? '[data-note="'+key+'"]' : '.reasoning-expand') ?? next.querySelector('summary');
    }
}

export function reasoningDisclosure(ui: Controls, signal: ReasoningSignal, notes: PublicNote[],
    hasSummary: boolean, taskId: string | undefined, live: boolean) {
    const {thinkingMs} = signal;
    const measured = thinkingMs !== undefined && Number.isFinite(thinkingMs) && thinkingMs > 0;
    const observed = measured || !!signal.reasoningStartedAt && Number.isFinite(Date.parse(signal.reasoningStartedAt));
    if (!observed && !notes.length) return;
    const en = ui.document.documentElement.lang === 'en';
    const panel = ui.el('details','trace-reasoning');
    panel.dataset.traceKey = 'reasoning-' + (taskId ?? '');
    if (live) panel.dataset.liveProgress = '';
    const title = ui.el('summary');
    const label = hasSummary || observed ? (en ? 'Reasoning' : 'Ragionamento') : (en ? 'Model notes' : 'Note del modello');
    const source = hasSummary ? (en ? 'Model summary' : 'Sintesi del modello')
        : notes.length ? (en ? 'Public updates' : 'Aggiornamenti pubblici')
        : (en ? 'Activity detected' : 'Attività rilevata');
    title.append(ui.el('strong','',label),ui.el('span','reasoning-source',source));
    panel.append(title, collapseButton(ui,title));
    // Keep long turns cheap to repaint. The ordered steps own the full text,
    // keyboard focus, file links, and Markdown. This is a compact reading index.
    const show = () => {
        if (panel.querySelector('.reasoning-content')) return;
        const body = ui.el('div','reasoning-content');
        if (measured) {
            const duration = thinkingMs < 1000 ? Math.round(thinkingMs)+' ms'
                : (thinkingMs/1000).toLocaleString(en?'en':'it',{maximumFractionDigits:2})+' s';
            body.append(ui.el('p','reasoning-info',(en ? 'Reported reasoning time' : 'Tempo di ragionamento rilevato')+' · '+duration));
        }
        if (!notes.length) body.append(ui.el('p','reasoning-info',en
            ? 'The model reported reasoning activity without a public summary.'
            : 'Il modello ha segnalato attività di ragionamento senza fornire una sintesi pubblica.'));
        const rows = ui.el('div','reasoning-notes');
        const recent = 3;
        const render = () => {
            rows.replaceChildren();
            for (const {step,content} of panel.hasAttribute('data-all-notes') ? notes : notes.slice(-recent)) {
                const text = visibleToolText(content.map(node=>node.textContent).join(' ')).replace(/\s+/gu,' ').trim();
                const link = ui.button('',()=>{
                    step.tabIndex = -1;
                    step.focus({preventScroll:true});
                    step.scrollIntoView?.({block:'nearest'});
                },{className:'reasoning-note',title:(en?'Go to step ':'Vai al passaggio ')+step.value});
                const excerpt = Array.from(text.slice(0,480));
                link.dataset.note = String(step.value);
                link.append(ui.el('span','reasoning-number','#'+step.value),
                    ui.el('span','',excerpt.length>220 ? excerpt.slice(0,220).join('').trimEnd()+'…' : text));
                link.setAttribute('aria-label',link.title+' · '+link.lastElementChild!.textContent);
                rows.append(link);
            }
        };
        if (notes.length > recent) {
            const more = ui.button('',()=>{
                panel.toggleAttribute('data-all-notes');
                update();
                render();
            },{className:'reasoning-expand'});
            const update = () => {
                const all = panel.hasAttribute('data-all-notes');
                more.setAttribute('aria-expanded',String(all));
                more.textContent = all ? (en?'Show latest updates':'Mostra solo gli ultimi aggiornamenti')
                    : (en?'Show all updates':'Mostra tutti gli aggiornamenti')+' ('+notes.length+')';
            };
            update();
            body.append(more);
        }
        render();
        if (notes.length) body.append(rows);
        title.after(body);
    };
    mount.set(panel,show);
    panel.addEventListener('toggle',()=>{
        if (panel.open) show();
        else panel.querySelector('.reasoning-content')?.remove();
    });
    return panel;
}
