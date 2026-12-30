import { randomBytes } from 'node:crypto';
import type { User } from '../contracts.ts';
import type { Store } from '../store.ts';
import { assert, hash } from '../util.ts';

export interface Device {
    id: string;
    ownerId: string;
    origin: string;
    key: string;
    count: number;
    handle: string;
}
interface Grant { id: string; ownerId: string; expires: number }
const secret = () => randomBytes(32).toString('base64url');
export const deviceId = (id: string) => 'device_' + hash(id);
export const invite = (store: Store, user: User) => store.get<Grant & {digest:string}>('passkey-invite', 'invite_' + user.id);
export const required = (store: Store, user: User) => !!store.get('passkey-policy', 'policy_' + user.id);
export function interactive(store: Store, token: string) {
    const user = store.authenticate(token, 'key');
    return user && !required(store, user) ? user : undefined;
}
export function inference(store: Store, token: string) {
    if (token.length > 1024) return;
    if (!token.startsWith('inf_') || token.length !== 47) return store.authenticate(token, 'key');
    const grant = store.get<Grant>('inference-key', 'scope_' + hash(token));
    if (grant && grant.expires > Date.now()) return store.get<User>('user', grant.ownerId);
}
export function requireFresh(store: Store, user: User, session: string | undefined, route: string, method: string) {
    if (['GET','HEAD','OPTIONS'].includes(method) ||
        !/^\/api\/(?:users|providers|accounts|targets|servers|workbench\/servers|conversations\/[^/]+\/full-access)(?:\/|$)/u.test(route) ||
        !required(store, user)) return;
    const expires = session && store.db.prepare("SELECT expires FROM auth WHERE hash=? AND user_id=? AND kind='session'")
        .get(hash(session), user.id)?.expires;
    const age = Date.now() + 43_200_000 - Number(expires);
    assert(age >= 0 && age < 300_000, 403, 'REAUTHENTICATE', 'Accedi di nuovo con la passkey per questa operazione.');
}

/** These commands require the same protected, offline state access as user-add. */
export function manageCredentials(store: Store, command: string, args: Map<string,string>, origin?: string) {
    const user = store.require<User>('user', args.get('user') ?? '');
    const reference = args.get('id');
    return store.transaction(() => {
        const devices = store.all<Device>('passkey').filter(d => d.ownerId === user.id);
        const grants = store.all<Grant>('inference-key').filter(g => g.ownerId === user.id);
        if (command === 'credential-status') return {
            required: required(store,user), devices: devices.map(({id,origin}) => ({id,origin})),
            inference: grants.map(({id,expires}) => ({id,expires}))
        };
        if (command === 'inference-key-issue') {
            const minutes = Number(args.get('minutes'));
            assert(Number.isSafeInteger(minutes) && minutes > 0 && minutes <= 1440, 400, 'DURATION', 'Usa --minutes da 1 a 1440.');
            for (const grant of grants) if (grant.expires <= Date.now()) store.remove('inference-key', grant.id);
            assert(grants.filter(g=>g.expires>Date.now()).length < 32,409,'LIMIT','Revoca una credenziale prima di continuare.');
            const token = 'inf_' + secret(), id = 'scope_' + hash(token), expires = Date.now() + minutes * 60_000;
            store.put('inference-key', { id, ownerId:user.id, expires });
            return { id, token, expires };
        }
        if (command === 'inference-key-revoke') {
            assert(reference && grants.some(g=>g.id===reference),404,'CREDENTIAL','Credenziale sconosciuta.');
            store.remove('inference-key',reference);
            return { revoked:reference };
        }
if (command === 'passkey-invite') {
            assert(origin,400,'CONFIG','Configura le passkey prima di procedere.');
            const code = secret(), expires = Date.now() + 600_000;
            store.put('passkey-invite', {id:'invite_'+user.id, ownerId:user.id, digest:hash(code), expires});
            return { code, expires };
        }
        if (command === 'passkey-require') {
            assert(origin && devices.filter(d=>d.origin===origin).length>=2,409,'PASSKEY','Registra prima due passkey per questa origine.');
            store.put('passkey-policy', {id:'policy_'+user.id, ownerId:user.id});
        } else if (command === 'passkey-revoke') {
            assert(reference && devices.some(d=>d.id===reference),404,'CREDENTIAL','Credenziale sconosciuta.');
            store.remove('passkey',reference);
        } else if (command === 'passkey-reset') {
            // Device loss must never turn a mandatory policy into bearer login.
            for (const device of devices) store.remove('passkey',device.id);
        } else assert(command==='session-revoke',400,'COMMAND','Comando non valido.');
        store.remove('passkey-invite','invite_'+user.id);
        const revoked = store.db.prepare("DELETE FROM auth WHERE user_id=? AND kind='session'").run(user.id).changes;
        return { revoked, required: required(store,user) };
    });
}
