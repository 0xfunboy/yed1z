import type { ViewControls } from '../ui/controls.ts';
import type { OperationSummary } from './operation-summary.ts';

type Controls = Pick<ViewControls,'el'|'button'|'document'>;

function showSteps(panel: HTMLDetailsElement) {
    const heading = panel.querySelector<HTMLElement>(':scope > summary');
    heading?.focus({preventScroll:true});
    heading?.scrollIntoView?.({block:'start',inline:'nearest'});
}

function filterSteps(panel: HTMLDetailsElement, button: HTMLButtonElement, pressed: boolean) {
    button.setAttribute('aria-pressed',String(pressed));
    button.title = (pressed ? button.dataset.all : button.dataset.filter)!;
    button.setAttribute('aria-label', pressed ? button.title : button.querySelector('.attempt-count')!.textContent!);
    for (const step of panel.querySelectorAll<HTMLElement>(':scope > .trace-summary > .progress-item')) {
        step.hidden = pressed && !step.dataset.attempt;
        if (step.hidden) for (const video of step.querySelectorAll('video')) if (!video.paused) video.pause();
    }
    const reset = panel.querySelector(':scope > .activity-show-all');
    if (!pressed) {
        reset?.remove();
        return;
    }
    panel.open = true;
    // The filter lives below the list. Keep a way back at its top even on a
    // long turn. Restore this control on refresh without moving the reader.
    if (!reset) {
        const clear = panel.ownerDocument.createElement('button');
        clear.type = 'button';
        clear.className = 'message-footer-action activity-show-all';
        clear.textContent = button.dataset.all!;
        clear.addEventListener('click', () => {
            filterSteps(panel,button,false);
            showSteps(panel);
        });
        panel.querySelector(':scope > summary')?.after(clear);
    }
}

export function failureFilter(ui: Controls, panel: HTMLDetailsElement, observed: OperationSummary) {
    const en = ui.document.documentElement.lang === 'en';
    const count = observed.attempts.size;
    const {recovered} = observed;
    const failed = en ? `${count} failed ${count === 1 ? 'attempt' : 'attempts'}`
        : `${count} ${count === 1 ? 'tentativo fallito' : 'tentativi falliti'}`;
    const recoveredText = en ? `${recovered} recovered` : `${recovered} ${recovered === 1 ? 'recuperato' : 'recuperati'}`;
    const countLabel = recovered ? failed + ' | ' + recoveredText : failed;
    const title = en ? 'Show only failed attempts' : 'Mostra solo i tentativi falliti';
    const all = en ? 'Show all steps' : 'Mostra tutti i passaggi';
    const button = ui.button('',() => {
        filterSteps(panel,button,button.getAttribute('aria-pressed') !== 'true');
        showSteps(panel);
    }, {className:'message-footer-action activity-failures',icon:'sliders',title});
    button.append(ui.el('span','attempt-count',countLabel),ui.el('span','attempt-all',all));
    button.setAttribute('aria-label',countLabel);
    button.dataset.all = all;
    button.dataset.filter = title;
    button.setAttribute('aria-pressed','false');
    panel.addEventListener('toggle', () => {
        if (!panel.open && button.getAttribute('aria-pressed') === 'true') filterSteps(panel,button,false);
    });
    return button;
}

function revealStep(target: HTMLLIElement) {
    const panel = target.closest<HTMLDetailsElement>('details.model-progress');
    const button = panel?.closest('.message-activity-panel')?.querySelector<HTMLButtonElement>('.activity-failures');
    if (panel && button && target.hidden) filterSteps(panel,button,false);
    if (panel) panel.open = true;
    const card = target.querySelector<HTMLDetailsElement>('details');
    if (card) card.open = true;
    target.querySelector('summary')?.focus({preventScroll:true});
    target.scrollIntoView?.({block:'nearest'});
}

export function stepReference(ui: Controls, target: HTMLLIElement, recovered: boolean, retrying?: boolean) {
    const en = ui.document.documentElement.lang === 'en';
    const label = recovered ? (en ? 'Recovered in step ' : 'Recuperato al passaggio ')
        : retrying ? (en ? 'Retry in step ' : 'Nuovo tentativo al passaggio ')
        : (en ? 'File updated in step ' : 'File aggiornato al passaggio ');
    return ui.button(label + target.value,() => revealStep(target), {className:'message-footer-action attempt-reference',icon:'down'});
}

export function restoreActivityFilter(current: HTMLElement, replacement: HTMLElement) {
    if (current.dataset.messageId !== replacement.dataset.messageId) return;
    const old = current.querySelector('.activity-failures');
    const button = replacement.querySelector<HTMLButtonElement>('.activity-failures');
    const panel = replacement.querySelector<HTMLDetailsElement>('details.model-progress');
    if (button && panel?.open && old?.getAttribute('aria-pressed') === 'true') filterSteps(panel,button,true);
    const focused = current.ownerDocument.activeElement;
    if (old && old === focused) return button;
    if (focused?.matches('.activity-show-all') && current.contains(focused))
        return panel?.querySelector<HTMLButtonElement>(':scope > .activity-show-all');
}
