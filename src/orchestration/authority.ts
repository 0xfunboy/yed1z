import type { Run, User } from '../contracts.ts';
import type { Store } from '../store.ts';
import { assert } from '../util.ts';

/** An identity captured before an await is not a continuing grant. */
export function currentActor(store: Store, userId: string, scope: { projectId?: string; trustedExecution?: boolean } = {}): User {
    const current = store.require<User>('user', userId);
    assert(current.role !== 'viewer', 403, 'FORBIDDEN', 'Il profilo corrente non può continuare l’esecuzione.');
    if (scope.trustedExecution) assert(current.role === 'operator' || current.role === 'admin', 403, 'TRUSTED_EXECUTION', 'L’esecuzione richiede ancora un operatore autorizzato.');
    if (scope.projectId) store.projectFor(current, scope.projectId);
    return current;
}

export function assertRunAuthority(store: Store, run: Run): User {
    return currentActor(store, run.ownerId, { projectId: run.projectId, trustedExecution: run.mode === 'mission' || run.spec?.workspaceActions === true });
}

/** Native approval callbacks must enforce the same pre-effect authority as HTTP tools. */
export async function authorizeNativeAction(input: {
    readOnly: boolean;
    signal: AbortSignal;
    granted: boolean;
    assertAuthorized: () => Promise<void> | void;
    requestApproval: () => Promise<boolean>;
}): Promise<boolean> {
    input.signal.throwIfAborted();
    if (input.readOnly) return false;
    await input.assertAuthorized();
    const allowed = input.granted || await input.requestApproval();
    if (!allowed) return false;
    input.signal.throwIfAborted();
    await input.assertAuthorized();
    return true;
}
