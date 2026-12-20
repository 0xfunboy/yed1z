import type { ViewControls } from '../ui/controls.ts';
import type { OperationSummary } from './operation-summary.ts';

type Controls = Pick<ViewControls,'el'|'button'|'document'>;

function filterSteps(panel: HTMLDetailsElement, button: HTMLButtonElement, pressed: boolean) {
    button.setAttribute('aria-pressed',String(pressed));
    button.title = (pressed ? button.dataset.all : button.dataset.filter)!;
    const reasoning = panel.querySelector<HTMLElement>(':scope > .trace-reasoning');
    if (reasoning) reasoning.hidden = pressed;
    for (const step of panel.querySelectorAll<HTMLElement>(':scope > .trace-summary > .progress-item')) {
        step.hidden = pressed && !step.dataset.attempt;
        if (step.hidden) for (const video of step.querySelectorAll('video')) if (!video.paused) video.pause();
    }
    if (pressed) panel.open = true;
}

export function failureFilter(ui: Controls, panel: HTMLDetailsElement, observed: OperationSummary) {
    const en = ui.document.documentElement.lang === 'en';
    const count = observed.attempts.size;
    const {recovered} = observed;
    const failed = en ? `${count} failed ${count === 1 ? 'attempt' : 'attempts'}`
        : `${count} ${count === 1 ? 'tentativo fallito' : 'tentativi falliti'}`;
    const recoveredText = en ? `${recovered} recovered` : `${recovered} ${recovered === 1 ? 'recuperato' : 'recuperati'}`;
    const title = en ? 'Show only failed attempts' : 'Mostra solo i tentativi falliti';
    const all = en ? 'Show all steps' : 'Mostra tutti i passaggi';
    const button = ui.button('',() => filterSteps(panel,button,button.getAttribute('aria-pressed') !== 'true'), {
        className:'message-footer-action activity-failures',icon:'sliders',title
    });
    button.append(ui.el('span','attempt-count',recovered ? failed + ' · ' + recoveredText : failed),ui.el('span','attempt-all',all));
    button.dataset.all = all;
    button.dataset.filter = title;
    button.setAttribute('aria-pressed','false');
    panel.addEventListener('toggle', () => {
        if (!panel.open && button.getAttribute('aria-pressed') === 'true') filterSteps(panel,button,false);
    });
    return button;
}

function revealStep(target: HTMLLIElement, expand: boolean) {
    const panel = target.closest<HTMLDetailsElement>('details.model-progress');
    const button = panel?.closest('.message-activity-panel')?.querySelector<HTMLButtonElement>('.activity-failures');
    if (panel && button && target.hidden) filterSteps(panel,button,false);
    if (panel) panel.open = true;
    const card = target.querySelector<HTMLDetailsElement>('details');
    if (card && expand) card.open = true;
    target.querySelector('summary')?.focus({preventScroll:true});
    target.scrollIntoView?.({block:'nearest'});
}

/** An earlier asynchronous action can be hundreds of steps above the last row. */
function activeStepButton(ui: Controls, panel: HTMLDetailsElement) {
    const en = ui.document.documentElement.lang === 'en';
    const multiple = panel.querySelectorAll('[data-phase]').length > 1;
    const label = en ? 'Go to active step' : 'Vai al passaggio attivo';
    const title = multiple ? (en ? 'Cycle through active steps' : 'Scorri i passaggi attivi') : label;
    return ui.button(label,() => {
        const targets = [...panel.querySelectorAll<HTMLLIElement>('[data-executing]'),
            ...panel.querySelectorAll<HTMLLIElement>('[data-phase]:not([data-executing])')];
        const last = targets.findIndex(target => target.dataset.step === panel.dataset.lastStep);
        const target = targets[last+1] ?? targets[0];
        if (target) {
            panel.dataset.lastStep = target.dataset.step;
            revealStep(target,false);
        }
    }, {className:'message-footer-action activity-jump',icon:'down',title});
}

/** When the transcript follows the last row, the first active transfer can be
 * far off-screen. Keep a single jump control next to the visible live state. */
export function liveNavigator(ui: Controls, heading: HTMLElement, panel: HTMLDetailsElement) {
    const jump = panel.querySelector('[data-phase]') ? activeStepButton(ui,panel) : undefined;
    if (jump) heading.append(jump);
    const status = panel.querySelector('.model-progress-state');
    if (!status || !panel.querySelector(':scope > ol > .progress-item:nth-child(9)')) return;
    const footer = ui.el('div','progress-live-footer');
    const hint = status.cloneNode(true) as HTMLElement;
    hint.removeAttribute('role');
    hint.setAttribute('aria-hidden','true');
    footer.append(hint);
    panel.append(footer);
    if (jump) {
        const place = () => (panel.open ? footer : heading).append(jump);
        panel.addEventListener('toggle',place);
        place();
    }
}

export function stepReference(ui: Controls, target: HTMLLIElement, recovered: boolean, retrying?: boolean) {
    const en = ui.document.documentElement.lang === 'en';
    const label = recovered ? (en ? 'Recovered in step ' : 'Recuperato al passaggio ')
        : retrying ? (en ? 'Retry in step ' : 'Nuovo tentativo al passaggio ')
        : (en ? 'File updated in step ' : 'File aggiornato al passaggio ');
    return ui.button(label + target.value,() => revealStep(target,true), {className:'message-footer-action attempt-reference',icon:'down'});
}

export function restoreActivityFilter(current: HTMLElement, replacement: HTMLElement) {
    if (current.dataset.messageId !== replacement.dataset.messageId) return;
    const jump = current.querySelector<HTMLElement>('.activity-jump');
    const nextJump = replacement.querySelector<HTMLElement>('.activity-jump');
    const old = current.querySelector('.activity-failures');
    const button = replacement.querySelector<HTMLButtonElement>('.activity-failures');
    const panel = replacement.querySelector<HTMLDetailsElement>('details.model-progress');
    const last = current.querySelector<HTMLElement>('details.model-progress')?.dataset.lastStep;
    if (last && panel) panel.dataset.lastStep=last;
    if (button && panel?.open && old?.getAttribute('aria-pressed') === 'true') filterSteps(panel,button,true);
    if (jump && jump === current.ownerDocument.activeElement) return nextJump;
    if (old && old === current.ownerDocument.activeElement) return button;
}
