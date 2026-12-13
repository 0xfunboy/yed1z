import { providerSummary, summaryLimit, type ProviderSummary } from '../../../shared/turn-trace.ts';

/** Only explicit public summaries and commentary belong here. Snapshot callbacks
 * replace the current invocation's preview, including any corrected item text. */
export function publicSummaries(source: ProviderSummary['source'], publish?: (summary: ProviderSummary) => void) {
  const items = new Map<string, Map<number, string>>();
  let size = 0;
  let lastUpdate = -Infinity;
  const snapshot = () => {
    const sections = [...items.values()].flatMap(parts =>
      [...parts].sort(([a],[b]) => a - b).map(([, text]) => text));
    return providerSummary(source, sections.join('\n\n'));
  };
  const update = (complete: boolean) => {
    if (!publish || (!complete && performance.now() - lastUpdate < 350)) return;
    lastUpdate = performance.now();
    const value = snapshot();
    if (!value) return;
    // Never send an unfinished last word (e.g. the prefix of a split credential).
    if (!complete) {
      let end = value.text.length;
      while (end && !/\s/u.test(value.text[end - 1])) end--;
      value.text = value.text.slice(0, end).trimEnd();
    }
    if (!value.text) return;
    publish(value);
  };
  const set = (id: string, index: number, text: string, replace: boolean) => {
    if (!text || !Number.isSafeInteger(index) || index < 0 || index >= 128) return;
    const parts = items.get(id) ?? new Map<number, string>();
    if (!items.has(id) && items.size >= 128) return;
    const previous = parts.get(index) ?? '';
    const room = summaryLimit + 1 - size + (replace ? previous.length : 0);
    if (room <= 0) return;
    const next = (replace ? '' : previous) + text.slice(0, room);
    size += next.length - previous.length;
    parts.set(index, next);
    items.set(id, parts);
    update(replace);
  };
  return {
    snapshot,
    delta: (id: string, index: number, text: string) => set(id, index, text, false),
    section: (id: string, index: number, text: string) => set(id, index, text, true),
    item(id: string, text: string) {
      if (!text.trim()) return;
      const previous = items.get(id);
      if (previous) {
        for (const part of previous.values()) size -= part.length;
        previous.clear();
      }
      set(id, 0, text, true);
    },
  };
}
