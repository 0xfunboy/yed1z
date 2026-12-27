import type { ViewControls } from '../ui/controls.ts';

type Controls = Pick<ViewControls, 'button' | 'document'>;

/** Reuse the disclosure's own toggle so filters, media and live state behave
 * exactly as when the reader closes it from the heading. */
export function collapseButton(ui: Controls, heading: HTMLElement): HTMLButtonElement {
  const label = ui.document.documentElement.lang === 'en' ? 'Collapse' : 'Comprimi';
  const button = ui.button(label, () => {
    if (!heading.parentElement?.hasAttribute('open') && heading.getAttribute('aria-expanded') !== 'true') return;
    heading.click();
    heading.focus({preventScroll:true});
    heading.scrollIntoView?.({block:'nearest',inline:'nearest'});
  }, {className:'turn-collapse',icon:'down'});
  const title = heading.querySelector('.web-source-title')?.textContent ||
    (heading.querySelector('.model-progress-title') ?? heading).firstChild?.textContent?.trim() || heading.textContent?.trim();
  const task = heading.querySelector('.model-progress-task')?.textContent;
  if (title) button.setAttribute('aria-label', [label, title, task].filter(Boolean).join(' · '));
  return button;
}

// Move one live reading, never duplicate the sample in a hidden heading.
// Preserve the button itself while the user is focused on it.
export function positionReading(status:HTMLElement) {
  const panel=status.closest('details.model-progress');
  if (!panel) return;
  const heading=panel.querySelector(':scope > summary .model-progress-heading');
  const footer=panel.querySelector(':scope > button.turn-collapse');
  if (!heading || !footer) return;
  // The phase survives a silent inference interval. Only its counters expire.
  const bottom=panel.hasAttribute('open');
  if (bottom && status.parentElement!==footer) footer.prepend(status);
  if (!bottom && status.parentElement!==heading) heading.append(status);
  const phase=status.querySelector('.model-progress-label')?.textContent;
  if (bottom && phase && footer.getAttribute('aria-description')!==phase) footer.setAttribute('aria-description',phase);
}

/** Only top-level groups get a footer, never each individual command or diff.
 * Run after adding the live status so collapse always stays at the bottom. */
export function addTurnCollapse(ui: Controls, ...groups: HTMLElement[]) {
  for (const group of groups) for (const panel of group.children) {
    const heading = panel.firstElementChild;
    if (panel.tagName === 'DETAILS' && heading?.tagName === 'SUMMARY') {
      const button=collapseButton(ui, heading as HTMLElement);
      panel.append(button);
      if (panel.classList.contains('model-progress')) {
        const label=ui.document.createElement('span');
        label.className='collapse-label';
        label.append(...button.childNodes);
        button.append(label);
        const status=heading.querySelector<HTMLElement>('.model-progress-state');
        if (status && !status.hasAttribute('data-active-step')) {
          panel.addEventListener('toggle',()=>positionReading(status));
          positionReading(status);
        } else {
          // A running tool has just a dot when collapsed. The explicit phase
          // belongs in the open footer, including when revisiting a past turn.
          const phase=ui.document.createElement('span');
          phase.className='model-progress-label';
          phase.textContent=status?.getAttribute('aria-label') || panel.getAttribute('data-outcome');
          if (phase.textContent) button.setAttribute('aria-description',phase.textContent);
          if (status) phase.setAttribute('role','status');
          button.prepend(phase);
        }
      }
    }
  }
}
