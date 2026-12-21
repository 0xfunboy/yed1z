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
  const title = (heading.querySelector('.model-progress-title') ?? heading).firstChild?.textContent?.trim() || heading.textContent?.trim();
  if (title) button.setAttribute('aria-label', label + ' · ' + title);
  return button;
}

/** Only top-level groups get a footer, never each individual command or diff.
 * Run after adding the live status so collapse always stays at the bottom. */
export function addTurnCollapse(ui: Controls, ...groups: HTMLElement[]) {
  for (const group of groups) for (const panel of group.children) {
    const heading = panel.firstElementChild;
    if (panel.tagName === 'DETAILS' && heading?.tagName === 'SUMMARY') {
      panel.append(collapseButton(ui, heading as HTMLElement));
    }
  }
}
