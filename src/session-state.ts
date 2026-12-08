import type { Artifact, Conversation, Run, User } from './contracts.ts';
import { routingInput } from './request-policy.ts';
import type { Catalog } from './catalog.ts';
import type { ConversationDraft, PickerPreference, WorkspacePosition } from './session-types.ts';
import { MAX_MESSAGE_CHARS } from './message-limits.ts';
import { readableConversationProject } from './chat-archive.ts';
import { Store } from './store.ts';
import { assert, hash, now, object, str, textList } from './util.ts';

/** Private, durable UI state. Draft CAS protects colleagues using one identity in different clients. */
export class SessionState {
  readonly store: Store;
  private readonly catalog?: Catalog;
  constructor(store: Store, catalog?: Catalog) { this.store = store; this.catalog = catalog; }

  position(user: User): WorkspacePosition | undefined {
    const value = this.store.get<WorkspacePosition>('ui-position', 'position_' + user.id);
    if (!value) return;
    try { this.validatePosition(user, value); return value; } catch { return; }
  }

  savePosition(user: User, raw: unknown): WorkspacePosition {
    const b = object(raw);
    assert(Object.keys(b).every(k => ['projectId', 'conversationId', 'runId', 'taskId', 'view'].includes(k)), 400, 'POSITION', 'Posizione non valida.');
    const value: WorkspacePosition = { projectId: str(b.projectId, 'Progetto'), view: b.view as WorkspacePosition['view'] };
    for (const key of ['conversationId', 'runId', 'taskId'] as const) if (b[key]) value[key] = str(b[key], key, 200);
    this.validatePosition(user, value);
    const saved = { ...value, id: 'position_' + user.id, ownerId: user.id, updatedAt: now() };
    this.store.put('ui-position', saved);
    return saved;
  }

  private validatePosition(user: User, value: WorkspacePosition): void {
    this.store.projectFor(user, value.projectId);
    assert(['control', 'journey', 'infrastructure', 'knowledge', 'connections', 'releases', 'models', 'agents', 'workspace', 'servers', 'manual', 'settings'].includes(value.view), 400, 'POSITION', 'Vista non valida.');
    if (value.conversationId) {
      const projectId = readableConversationProject(this.store,user,value.conversationId);
      assert(projectId === value.projectId, 404, 'NOT_FOUND', 'Conversazione non disponibile.');
    }
    if (value.runId) {
      const run = this.store.own<Run>(user, 'run', value.runId);
      assert(run.projectId === value.projectId && (!value.conversationId || run.conversationId === value.conversationId), 404, 'NOT_FOUND', 'Missione non disponibile.');
      if (value.taskId) assert(run.tasks.some(t => t.id === value.taskId), 404, 'NOT_FOUND', 'Agente non disponibile.');
    } else assert(!value.taskId, 400, 'POSITION', 'Seleziona prima una missione.');
  }

  private draftId(user: User, projectId: string, conversationId: string): string {
    this.store.projectFor(user, projectId);
    if (conversationId !== 'new') {
      const conversation = this.store.own<Conversation>(user, 'conversation', conversationId);
      assert(conversation.projectId === projectId, 404, 'NOT_FOUND', 'Conversazione non disponibile.');
    }
    return 'draft_' + hash(JSON.stringify([user.id, projectId, conversationId]));
  }

  draft(user: User, projectId: string, conversationId: string): ConversationDraft {
    const key = this.draftId(user, projectId, conversationId);
    const current = this.store.get<ConversationDraft>('ui-draft', key) ?? { projectId, conversationId, text: '', attachmentIds: [], routeId: '', revision: 0 };
    const retired = this.catalog?.retiredRoute(current.routeId);
    const { reasoningEffort, ...draft } = current;
    const route = typeof reasoningEffort === 'string' ? this.catalog?.models(user).find(model => model.id === current.routeId) : undefined;
    const currentEffort = !retired && (reasoningEffort === null || typeof reasoningEffort === 'string' && route?.supportedReasoningEfforts?.includes(reasoningEffort));
    const routing = retired ? { strategy: 'auto' as const, intentRouting: true, fallbackRouteIds: [] }
      : current.routing && { ...current.routing, fallbackRouteIds: current.routing.fallbackRouteIds.filter(id => !this.catalog?.retiredRoute(id)) };
    return { ...draft, ...(retired && { routeId: '' }), ...(currentEffort && {reasoningEffort}), routing, attachmentIds: current.attachmentIds.filter(id => {
      const artifact = this.store.get<Artifact>('artifact', id);
      return artifact?.ownerId === user.id && artifact.projectId === projectId;
    }) };
  }

  saveDraft(user: User, projectId: string, conversationId: string, raw: unknown): ConversationDraft {
    const key = this.draftId(user, projectId, conversationId), b = object(raw);
    assert(Object.keys(b).every(k => ['text', 'attachmentIds', 'routeId', 'routing', 'reasoningEffort', 'expectedRevision'].includes(k)), 400, 'DRAFT', 'Bozza non valida.');
    assert(Number.isSafeInteger(b.expectedRevision) && Number(b.expectedRevision) >= 0, 400, 'DRAFT_REVISION', 'Revisione della bozza richiesta.');
    const text = str(b.text, 'Bozza', MAX_MESSAGE_CHARS, true), attachmentIds = textList(b.attachmentIds ?? [], 32);
    const routeId = b.routeId ? str(b.routeId, 'Modello', 200) : '';
    for (const id of attachmentIds) {
      const artifact = this.store.own<Artifact>(user, 'artifact', id);
      assert(artifact.projectId === projectId, 404, 'NOT_FOUND', 'Allegato non disponibile.');
    }
    return this.store.transaction(() => {
      const current = this.store.get<ConversationDraft>('ui-draft', key);
      assert((current?.revision ?? 0) === b.expectedRevision, 409, 'DRAFT_CONFLICT', 'La bozza è stata modificata in un’altra finestra. La tua copia resta disponibile: confronta le due versioni.');
      let routing = current?.routing;
      if (b.routing === null) routing = undefined;
      else if (b.routing !== undefined) {
        assert(this.catalog,400,'ROUTING','Catalogo non disponibile.');
        const policy = routingInput(user,this.catalog,b.routing);
        assert(policy.strategy && Array.isArray(policy.fallbackRouteIds),400,'ROUTING','La preferenza personale richiede strategia e alternative.');
        routing = policy as PickerPreference;
      }
      const desiredEffort = b.reasoningEffort === undefined && current?.routeId === routeId ? current.reasoningEffort : b.reasoningEffort;
      assert(desiredEffort == null || typeof desiredEffort === 'string' && desiredEffort.length <= 64, 400, 'DRAFT', 'Livello di ragionamento non valido.');
      const route = typeof desiredEffort === 'string' ? this.catalog?.models(user).find(model => model.id === routeId) : undefined;
      const reasoningEffort = desiredEffort === null || typeof desiredEffort === 'string' && route?.supportedReasoningEfforts?.includes(desiredEffort)
        ? desiredEffort : undefined;
      const saved = { id: key, ownerId: user.id, projectId, conversationId, ...(routing ? {routing} : {}),
        ...(reasoningEffort !== undefined && {reasoningEffort}), text, attachmentIds, routeId, revision: Number(b.expectedRevision) + 1, updatedAt: now() };
      this.store.put('ui-draft', saved);
      return saved;
    });
  }
}
