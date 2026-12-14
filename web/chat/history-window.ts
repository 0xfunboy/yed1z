import type { Conversation } from '../../src/contracts.ts';
import type { ClientApi } from '../api.ts';

type WindowSnapshot = Pick<Conversation, 'messages' | 'messageWindow'>;
interface HistoryContext {
  current(id: string): Conversation | undefined;
  error(id: string, error: unknown): void;
  invalid(): string;
}

/** Join only contiguous, position-compatible slices. A mismatch or a gap means
 * the previous representation cannot safely stand in for the new transcript. */
function mergeWindows(older: WindowSnapshot, current: WindowSnapshot): WindowSnapshot | undefined {
  if (!older.messageWindow || !current.messageWindow || !older.messages.length || !current.messages.length) return;
  const a = older.messageWindow.before, b = current.messageWindow.before;
  const endA = a + older.messages.length, endB = b + current.messages.length;
  if (endA < b || endB < a) return;
  for (let index = Math.max(a, b); index < Math.min(endA, endB); index++) {
    if (older.messages[index - a]!.id !== current.messages[index - b]!.id) return;
  }
  const start = Math.min(a, b), end = Math.max(endA, endB);
  const messages = Array.from({ length: end - start }, (_, offset) => {
    const index = start + offset;
    return index >= b && index < endB ? current.messages[index - b]! : older.messages[index - a]!;
  });
  return { messages, messageWindow: { total: current.messageWindow.total, before: start } };
}

/** Canonical paging is keyed by conversation and cursor, never object identity.
 * Replacing Bootstrap records does not orphan an in-flight history request. */
export class MessageHistory {
  private readonly api: ClientApi;
  private readonly context: HistoryContext;
  private generation = 0;
  private pending = new Map<string, Promise<Conversation | undefined>>();
  private previous = new Map<string, Conversation>();
  private failures = new Set<string>();

  constructor(api: ClientApi, context: HistoryContext) { this.api = api; this.context = context; }

  adopt(next: Conversation, previous?: Conversation, reload = false): void {
    if (!next.messageWindow || !previous?.messageWindow || next.ownerId !== previous.ownerId || next.projectId !== previous.projectId) return;
    if ((next.historyRevision ?? 0) !== (previous.historyRevision ?? 0)) { this.forget(next.id); return; }
    if (!reload && previous.updatedAt === next.updatedAt && previous.messageWindow.total === next.messageWindow.total) {
      next.messages = previous.messages; next.messageWindow = previous.messageWindow;
    } else if (previous.messages.length && previous.messageWindow.total <= next.messageWindow.total) {
      this.previous.set(next.id, previous);
    } else this.previous.delete(next.id);
  }

  failed(id: string): boolean { return this.failures.has(id); }
  forget(id: string): void { this.previous.delete(id); this.failures.delete(id); }
  clear(): void { this.generation++; this.previous.clear(); this.failures.clear(); this.pending.clear(); }

  async read(chat: Conversation, latest?: Promise<Conversation | undefined>): Promise<Conversation | undefined> {
    if (!chat.messageWindow?.before) return this.context.current(chat.id);
    const generation = this.generation, before = chat.messageWindow.before, revision = chat.historyRevision ?? 0;
    const key = `${generation}/${chat.id}/${revision}/${before}`;
    const pending = this.pending.get(key); if (pending) return pending;
    const readCursor = () => this.api.request<Conversation>('GET', `/api/conversations/${encodeURIComponent(chat.id)}/window?before=${before}`);
    const request = latest ? latest.then(page => {
      if (generation !== this.generation) return;
      // Admission, a rewrite or a second window can advance the transcript
      // between the two reads. Never combine different snapshots.
      if (page?.id === chat.id && page.ownerId === chat.ownerId && page.projectId === chat.projectId &&
          page.updatedAt === chat.updatedAt && (page.historyRevision ?? 0) === revision &&
          page.messageWindow?.total === before) return page;
      return readCursor();
    }) : readCursor();
    const work = request.then(page => {
      if (generation !== this.generation) return;
      if (!page) throw new Error(this.context.invalid());
      const current = this.context.current(chat.id);
      if (!current || current.ownerId !== chat.ownerId || current.projectId !== chat.projectId) return;
      if ((current.historyRevision ?? 0) !== revision || (page.historyRevision ?? 0) !== revision) return current;
      const window = page.messageWindow;
      if (page.id !== chat.id || page.ownerId !== chat.ownerId || page.projectId !== chat.projectId || !window ||
        !Number.isSafeInteger(window.before) || window.before < 0 || window.before >= before ||
        window.total < before || window.before + page.messages.length !== before ||
        new Set(page.messages.map(message => message.id)).size !== page.messages.length) throw new Error(this.context.invalid());
      if (!current.messageWindow) return current;
      let result: WindowSnapshot | undefined;
      if (!current.messages.length && current.messageWindow.before === before) {
        result = page;
        const previous = this.previous.get(chat.id);
        if (previous?.messageWindow && previous.messageWindow.total <= window.total) result = mergeWindows(previous, page) ?? page;
      } else result = mergeWindows(page, current);
      // A newer snapshot may have advanced past this page with no overlap.
      if (!result) return current;
      current.messages = result.messages;
      current.messageWindow = result.messageWindow;
      this.previous.delete(chat.id); this.failures.delete(chat.id);
      return current;
    }).catch(error => {
      const current = this.context.current(chat.id);
      if (generation === this.generation && current && (current.historyRevision ?? 0) === revision) {
        this.failures.add(chat.id); this.context.error(chat.id, error);
      }
      throw error;
    }).finally(() => { this.pending.delete(key); });
    this.pending.set(key, work);
    return work;
  }
}
