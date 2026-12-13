import type { Artifact, Conversation, User } from './contracts.ts';
import type { Store } from './store.ts';
import { assert, str } from './util.ts';

export type AttachmentOrigin = Pick<Artifact, 'attachmentScope' | 'conversationId'>;

export function uploadOrigin(input: Record<string, unknown>): AttachmentOrigin {
    const conversationId = input.conversationId === undefined ? undefined : str(input.conversationId, 'Conversazione', 120);
    const scope = input.attachmentScope;
    assert(scope === undefined || scope === (conversationId ? 'chat' : 'project'),
        400, 'ATTACHMENT_SCOPE', 'Destinazione dell’allegato non valida.');
    if (conversationId) return { attachmentScope: 'chat', conversationId };
    // Older composers and Knowledge sent the same payload. Keep these private and
    // out of automatic retrieval. The original document API omits "kind".
    return scope === 'project' || input.kind === undefined ? { attachmentScope: 'project' } : {};
}

export function canAttach(artifact: Artifact, conversationId: string, messages: Conversation['messages']): boolean {
    if (artifact.diffSelection) return artifact.diffSelection.conversationId === conversationId;
    if (artifact.attachmentScope !== 'chat') return true;
    // A branch may inherit files only from the actual copied message prefix.
    return artifact.conversationId === conversationId ||
        messages.some(message => message.attachmentIds?.includes(artifact.id));
}

/** The caller must persist any newly claimed uploads with the first message. */
export function turnAttachments(store: Store, user: User, chat: Conversation, ids: string[], firstTurn = false): Artifact[] {
    return ids.map(id => {
        const artifact = store.own<Artifact>(user, 'artifact', id);
        assert(artifact.projectId === chat.projectId, 400, 'PROJECT', 'Allegato di un altro progetto.');
        const pending = firstTurn && !chat.messages.length && artifact.attachmentScope === 'chat' && artifact.conversationId === 'new';
        assert(pending || canAttach(artifact, chat.id, chat.messages), 409, artifact.diffSelection ? 'DIFF_SCOPE' : 'ATTACHMENT_SCOPE',
            'Questo allegato proviene da un’altra conversazione. Scegli il file nella chat corrente.');
        return artifact;
    });
}
