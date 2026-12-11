import type { Conversation, User } from './contracts.ts';
import { conversationDestination } from './shared/conversation-destination.ts';
import type { Store } from './store.ts';
import { assert } from './util.ts';

export function checkTurnDestination(store: Store, user: User, chatId: string, expected: unknown, fromBrowser = false): void {
    if (expected === undefined && !fromBrowser) return;
    const chat = store.own<Conversation>(user, 'conversation', chatId);
    const project = store.projectFor(user, chat.projectId);
    if (expected === undefined) {
        assert(!project.serverId && !chat.serverScope, 428, 'WORKSPACE_REQUIRED',
            'Ricarica la chat per vedere il server e la cartella prima di inviare.');
        return;
    }
    assert(typeof expected === 'string' && expected === conversationDestination(project, chat), 409, 'WORKSPACE_CHANGED',
        'La destinazione della conversazione è cambiata. Controlla il server e la cartella prima di reinviare.');
}
