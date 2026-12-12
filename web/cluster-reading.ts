/** Keep the diagnostic or table an operator is reading across live updates. */
export function rememberClusterReading(page: HTMLElement): () => void {
  if (!page.matches('dialog.cluster-node-dialog') && !page.querySelector('.cluster-actions')) return () => {};
  const active = page.ownerDocument.activeElement;
  const key = (node: HTMLElement) =>
    [node.closest<HTMLElement>('.node-card, .cluster-diagnostic, #route-availability')?.id || '', node.getAttribute('aria-label') || ''].join('/');
  const tables = new Map(Array.from(page.querySelectorAll<HTMLElement>('.table-wrap'), node =>
    [key(node), {left:node.scrollLeft, focused:node === active}] as const));
  const disclosures = '.cluster-diagnostic';
  const diagnostics = new Map(Array.from(page.querySelectorAll<HTMLDetailsElement>(disclosures), node =>
    [key(node), {open:node.open, focused:node.querySelector('summary') === active}] as const));

  return () => {
    for (const node of page.querySelectorAll<HTMLDetailsElement>(disclosures)) {
      const state = diagnostics.get(key(node));
      if (!state) continue;
      node.open = state.open;
      if (state.focused) node.querySelector('summary')?.focus({preventScroll:true});
    }
    for (const node of page.querySelectorAll<HTMLElement>('.table-wrap')) {
      const state = tables.get(key(node));
      if (!state) continue;
      node.scrollLeft = state.left;
      if (state.focused) node.focus({preventScroll:true});
    }
  };
}
