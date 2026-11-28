/** Telemetry replaces the cluster panel while an operator may be reading a wide
 * table or an expanded network card. Identify each item by node and columns. */
export function rememberClusterReading(page: HTMLElement): () => void {
  if (!page.querySelector('.cluster-actions')) return () => {};
  const active = page.ownerDocument.activeElement;
  const key = (node: HTMLElement) => [node.closest<HTMLElement>('.node-card')?.id || '', node.getAttribute('aria-label') || ''].join('/');
  const tables = new Map(Array.from(page.querySelectorAll<HTMLElement>('.table-wrap'), node =>
    [key(node), {left:node.scrollLeft, focused:node === active}] as const));
  const networks = new Map(Array.from(page.querySelectorAll<HTMLDetailsElement>('.network-details'), node =>
    [node.closest('.node-card')?.id, {open:node.open, focused:node.querySelector('summary') === active}] as const));

  return () => {
    for (const node of page.querySelectorAll<HTMLDetailsElement>('.network-details')) {
      const state = networks.get(node.closest('.node-card')?.id);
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
