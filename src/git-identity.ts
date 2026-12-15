import type { ContextReport, GitIdentity, GitIdentityState, Run, User } from './contracts.ts';
import { isPrivateConversation } from './chat-archive.ts';
import { validGitLogin, validGitHubToken } from './shared/git-identity.ts';
import type { Store } from './store.ts';
import { assert, id, now } from './util.ts';

// A personal chat preference. No credential, repository grant or Git author configuration.
interface Link extends GitIdentityState {
    id: string;
    ownerId: string;
    revision: string;
}
const key = (ownerId: string) => 'git-identity:' + ownerId;
const link = (store: Store, ownerId: string) => store.get<Link>('git-identity', key(ownerId));
const eligible = (user: User) => user.role === 'admin' || user.role === 'operator';

function present(value?: Link): GitIdentityState {
    if (value?.identity) return { identity: value.identity };
    return value?.autoLinkDisabled ? { autoLinkDisabled: true } : {};
}

export function personalGitIdentity(store: Store, user: User): GitIdentityState | undefined {
    if (eligible(user)) return present(link(store,user.id));
}

export async function updateGitIdentity(store: Store, actor: () => User, method: string, input: Record<string,unknown>,
    fromEditor: boolean, verify: (token: string) => Promise<string>): Promise<GitIdentityState> {
    const user = actor();
    assert(eligible(user),403,'FORBIDDEN','Il profilo GitHub richiede un operatore.');
    assert(input.expectedUserId === undefined || input.expectedUserId === user.id,
        409,'GIT_IDENTITY_ACCOUNT_CHANGED','Il profilo YED1Z è cambiato. Riapri Git.');
    const before = link(store,user.id);
    if (method === 'GET') return present(before);
    assert(method === 'POST' || method === 'DELETE',404,'NOT_FOUND','Operazione Git non disponibile.');
    const invalid = 'Dati del profilo GitHub non validi.';
    const only = (...names: string[]) => Object.keys(input).every(k=>k === 'expectedUserId' || names.includes(k));
    let identity: GitIdentity | undefined;
    if (method === 'DELETE') {
        assert(only(),400,'GIT_IDENTITY_INVALID',invalid);
        if (before?.autoLinkDisabled) return present(before);
    } else if (input.source === 'vscode') {
        assert(fromEditor,403,'FORBIDDEN','Collega il profilo di VS Code dall’estensione.');
        assert(only('source','login','auto') && validGitLogin(input.login) && (input.auto === undefined || typeof input.auto === 'boolean'),
            400,'GIT_IDENTITY_INVALID',invalid);
        // Delayed startup replies cannot replace an explicit choice, even from a different device.
        if (input.auto && before) return present(before);
        identity = { source:'vscode', login:input.login, linkedAt: now() };
    } else {
        const token = input.token;
        assert(only('source','token') && input.source === 'github' && validGitHubToken(token),400,'GIT_IDENTITY_INVALID',invalid);
        const login = await verify(token);
        const current = actor();
        assert(current.id === user.id && eligible(current),403,'FORBIDDEN','Il profilo GitHub richiede un operatore.');
        assert(link(store,user.id)?.revision === before?.revision,409,'GIT_IDENTITY_CHANGED','Il collegamento GitHub è cambiato. Riapri Git.');
        identity = { source:'github', login, linkedAt: now() };
    }
    if (identity && identity.source === before?.identity?.source && identity.login === before.identity.login) return present(before);
    const value: Link = { id:key(user.id), ownerId:user.id, revision:id('gitid'),
        ...(identity ? { identity } : { autoLinkDisabled:true }) };
    store.transaction(() => {
        if (before?.identity) store.invalidateSourceCheckpoints(before.revision);
        store.put('git-identity',value);
    });
    store.emit({ownerId:user.id,type:'state.changed'});
    return present(value);
}

export function privateGitIdentity(store: Store, run: Run): {id:string; login:string} | undefined {
    if (run.mode !== 'chat') return;
    const value = link(store,run.ownerId);
    if (!value?.identity || !validGitLogin(value.identity.login) || !isPrivateConversation(store,run.conversationId)) return;
    const owner = store.get<User>('user',run.ownerId);
    if (owner && eligible(owner)) return {id:value.revision, login:value.identity.login};
}

export function assertCurrentGitIdentity(store: Store, run: Run, report: ContextReport): void {
    const links = report.sources.filter(s=>s.included && s.kind === 'instruction' && s.id.startsWith('gitid_'));
    if (!links.length) return;
    const current = privateGitIdentity(store, run);
    assert(current && links.every(source=>source.id===current.id),409,'CONTEXT_SOURCE_CHANGED',
        'Il profilo GitHub o la visibilità della chat è cambiata. Riprendi con il contesto aggiornato.');
}
