import type { ConversationDraft } from '../src/session-types.ts';
import type { ClientApi } from './api.ts';

export type DraftContent = Pick<ConversationDraft, 'text' | 'attachmentIds' | 'routeId' | 'routing' | 'reasoningEffort' | 'expectedWorkspace'>;
const content = (draft: DraftContent): DraftContent => ({ text: draft.text, attachmentIds: [...draft.attachmentIds], routeId: draft.routeId, ...(draft.expectedWorkspace && {expectedWorkspace:draft.expectedWorkspace}),
    ...(draft.routing && {routing:structuredClone(draft.routing)}), ...(draft.reasoningEffort !== undefined && {reasoningEffort:draft.reasoningEffort}) });
// The coordinator normalizes property order, but the order of fallback routes matters.
const policyKey = (draft: DraftContent) => draft.routing && JSON.stringify(draft.routing, (_key, value) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
const same = (a: DraftContent, b: DraftContent) => a.text === b.text && a.expectedWorkspace === b.expectedWorkspace && a.routeId === b.routeId && a.reasoningEffort === b.reasoningEffort &&
  policyKey(a) === policyKey(b) && JSON.stringify(a.attachmentIds) === JSON.stringify(b.attachmentIds);

/** Per-conversation optimistic concurrency. Never replace another client's unsent text silently. */
export class DraftSync {
  readonly api: ClientApi;
  readonly changed: (key: string, draft: DraftContent) => void;
  readonly conflict: (key: string, remote: ConversationDraft) => void;
  private readonly personalPicker: boolean;
  private values = new Map<string, DraftContent>();
  private revisions = new Map<string, number>();
  private dirty = new Set<string>();
  private conflicts = new Map<string, ConversationDraft>();
  private pending = new Map<string, Promise<void>>();
  private disposed = false;
  private forgotten = new Set<string>();
  private unavailable(key: string): boolean { return this.disposed || this.forgotten.has(key); }
  unsaved(key:string):boolean { return this.dirty.has(key) && !this.unavailable(key); }
  conflictFor(key: string): ConversationDraft | undefined { return this.conflicts.get(key); }
  private compare(key: string, remote: ConversationDraft): void {
    const local = this.values.get(key);
    if (!local || this.unavailable(key) || !Number.isInteger(remote?.revision)) return;
    if (same(local, remote)) {
      this.revisions.set(key, remote.revision);
      this.dirty.delete(key);
      this.conflicts.delete(key);
      return;
    }
    this.conflicts.set(key, remote);
    this.conflict(key, remote);
  }
  forget(key: string): void {
    this.forgotten.add(key); this.values.delete(key); this.revisions.delete(key);
    this.dirty.delete(key); this.conflicts.delete(key);
  }
  constructor(api: ClientApi, changed: (key: string, draft: DraftContent) => void, conflict: (key: string, remote: ConversationDraft) => void, personalPicker = false) {
    this.personalPicker=personalPicker; this.api = api; this.changed = changed; this.conflict = conflict;
  }
  private path(key: string): string { const [project, conversation] = key.split('/'); return `/api/projects/${encodeURIComponent(project!)}/drafts/${encodeURIComponent(conversation!)}`; }
  async load(key: string): Promise<void> {
    if (this.revisions.has(key) || this.unavailable(key)) return;
    try {
      const remote = await this.api.request<ConversationDraft>('GET', this.path(key));
      if (this.unavailable(key) || this.revisions.has(key) || !remote || !Number.isInteger(remote.revision)) return;
      this.revisions.set(key, remote.revision);
      const local = this.values.get(key);
      if (this.dirty.has(key) && local) {
        const changedPicker = remote.revision > 0 && remote.routeId && remote.routeId !== local.routeId;
        if (remote.text || remote.attachmentIds.length || remote.routing || changedPicker || remote.reasoningEffort !== undefined || same(local, remote))
          this.compare(key, remote);
        return;
      }
      this.values.set(key, content(remote)); this.changed(key, remote);
    } catch { /* Keep the local draft available while offline. */ }
  }
  change(key: string, draft: DraftContent): void {
    if (this.unavailable(key)) return;
    if (!same(this.values.get(key) ?? { text: '', attachmentIds: [], routeId: '' }, draft)) {
      this.values.set(key, structuredClone(draft)); this.dirty.add(key);
      const remote = this.conflicts.get(key);
      if (remote && same(draft, remote)) this.compare(key, remote);
    }
  }
  async save(key: string): Promise<void> {
    if (this.unavailable(key) || this.conflicts.has(key)) return;
    const previous = this.pending.get(key); if (previous) { await previous; return this.save(key); }
    if (!this.dirty.has(key)) return;
    const work = this.write(key); this.pending.set(key, work);
    try { await work; } finally { this.pending.delete(key); }
  }
  async flush(key: string): Promise<boolean> {
    await this.save(key);
    return !this.unavailable(key) && !this.dirty.has(key) && !this.conflicts.has(key);
  }
  private async write(key: string): Promise<void> {
    await this.load(key);
    if (this.unavailable(key) || this.conflicts.has(key) || !this.revisions.has(key) || !this.dirty.has(key)) return;
    const sent = this.values.get(key); if (!sent) return;
    try {
      const remote = await this.api.request<ConversationDraft>('PUT', this.path(key), { ...sent, ...(this.personalPicker ? {routing:sent.routing ?? null} : {}), expectedRevision: this.revisions.get(key) });
      if (this.unavailable(key) || !remote || !Number.isInteger(remote.revision)) return;
      this.revisions.set(key, remote.revision);
      if (same(this.values.get(key)!, sent)) this.dirty.delete(key);
    } catch (error) {
      if (!this.unavailable(key) && (error as { code?: string }).code === 'DRAFT_CONFLICT') {
        try { this.compare(key, await this.api.request<ConversationDraft>('GET', this.path(key))); }
        catch { /* Leave the draft dirty so the next save can retry with the old revision. */ }
      }
    }
  }
  async resolve(key: string, remote: ConversationDraft, useLocal: boolean): Promise<void> {
    if (this.unavailable(key) || this.conflicts.get(key)?.revision !== remote.revision) return;
    this.revisions.set(key, remote.revision); this.conflicts.delete(key);
    if (useLocal) {
      this.dirty.add(key); await this.save(key);
      if (this.dirty.has(key) && !this.conflicts.has(key)) this.compare(key, remote);
    }
    else { this.values.set(key, content(remote)); this.dirty.delete(key); this.changed(key, remote); }
  }
  /** Consume only the draft actually sent. A newer local edit or remote CAS
   * conflict survives, even if the user navigated while the request ran. */
  async consume(key: string, sent: DraftContent): Promise<void> {
    // Clear the matching local draft immediately when its revision is known.
    // save() waits for any older write and rechecks conflicts before writing.
    if (!this.revisions.has(key)) await this.load(key);
    if (this.unavailable(key) || this.conflicts.has(key)) return;
    const current = this.values.get(key);
    if (!current || !same(current, sent)) return;
    const empty = { ...current, text: '', attachmentIds: [], expectedWorkspace:undefined };
    this.values.set(key, empty); this.dirty.add(key); this.changed(key, empty);
    await this.save(key);
  }
  dispose(): void { this.disposed = true; this.values.clear(); this.dirty.clear(); this.conflicts.clear(); this.revisions.clear(); }
}
