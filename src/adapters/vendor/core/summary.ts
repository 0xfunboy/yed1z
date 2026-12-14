import { providerSummary, summaryLimit, type ProviderSummary } from '../../../shared/turn-trace.ts';

interface SummaryPart { text: string; complete: boolean }

// A frame can finish one section while a split credential is still arriving
// in another. Hold back the unfinished word in each open section separately.
function preview(part: SummaryPart) {
  if (part.complete) return part.text;
  let end = part.text.length;
  while (end && !/\s/u.test(part.text[end - 1])) end--;
  return part.text.slice(0, end).trimEnd();
}

/** Only explicit public summaries and commentary belong here. Snapshot callbacks
 * replace the current invocation's preview, including any corrected item text. */
export function publicSummaries(source: ProviderSummary['source'], publish?: (summary: ProviderSummary) => void) {
  const items = new Map<string, Map<number, SummaryPart>>();
  const maxItems = source === 'openai-responses' ? 1024 : 128;
  let batching = false;
  let batchChanged = false;
  let omitted = false;
  let size = 0;
  let lastUpdate = -Infinity;
  let published: ProviderSummary | undefined;
  const snapshot = (live = false) => {
    const ordered = [...items];
    // Responses uses indexed output items. A delayed snapshot may fill in
    // a section that precedes a delta we have already seen. Codex uses IDs.
    if (source === 'openai-responses' && ordered.every(([id]) => Number.isSafeInteger(Number(id)))) {
      ordered.sort(([a],[b]) => Number(a) - Number(b));
    }
    const sections = ordered.flatMap(([, parts]) =>
      [...parts].sort(([a],[b]) => a - b).map(([, part]) => live ? preview(part) : part.text));
    const result = providerSummary(source, sections.filter(Boolean).join('\n\n'));
    if (result && omitted) result.truncated = true;
    return result;
  };
  const update = (complete: boolean) => {
    if (!publish || (!complete && performance.now() - lastUpdate < 350)) return;
    lastUpdate = performance.now();
    const value = snapshot(true);
    if (!value) return;
    // A delta, item completion and terminal response can repeat one update.
    if (!value.text || (published?.text === value.text && published.truncated === value.truncated)) return;
    published = value;
    publish(value);
  };
  const set = (id: string, index: number, text: string, replace: boolean) => {
    if (!text || !Number.isSafeInteger(index) || index < 0) return;
    if (index >= 128 || (!items.has(id) && items.size >= maxItems)) {
      omitted = true;
      return;
    }
    const parts = items.get(id) ?? new Map<number, SummaryPart>();
    const previous = parts.get(index)?.text ?? '';
    const room = summaryLimit + 1 - size + (replace ? previous.length : 0);
    if (room <= 0) return;
    const next = (replace ? '' : previous) + text.slice(0, room);
    size += next.length - previous.length;
    parts.set(index, { text: next, complete: replace });
    items.set(id, parts);
    if (batching) batchChanged = true;
    else update(replace);
  };
  return {
    snapshot,
    // Publish a terminal array as a single correction instead of issuing a
    // coordinator checkpoint for every item in one JSON response.
    batch(collect: () => void) {
      batching = true;
      batchChanged = false;
      try { collect(); } finally { batching = false; }
      if (batchChanged) update(true);
    },
    delta: (id: string, index: number, text: string) => set(id, index, text, false),
    section: (id: string, index: number, text: string) => set(id, index, text, true),
    item(id: string, text: string) {
      if (!text.trim()) return;
      const previous = items.get(id);
      if (previous) {
        for (const part of previous.values()) size -= part.text.length;
        previous.clear();
      }
      set(id, 0, text, true);
    },
  };
}
