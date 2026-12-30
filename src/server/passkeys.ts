import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';
import type { Config } from '../config.ts';
import type { User } from '../contracts.ts';
import type { Store } from '../store.ts';
import { AppError, assert, hash } from '../util.ts';
import { type Device, deviceId, invite } from './credentials.ts';

const nonce = () => randomBytes(32).toString('base64url');
const digest = (data: string | Buffer) => createHash('sha256').update(data).digest();
function check(ok: unknown): asserts ok {
    assert(ok,401,'PASSKEY','Passkey non valida o richiesta scaduta.');
}
function bytes(input: unknown, max = 2048) {
    check(typeof input === 'string' && input.length > 0 && input.length <= max * 2);
    const value = Buffer.from(input,'base64url');
    check(value.length <= max && value.toString('base64url') === input);
    return value;
}
interface Challenge {
    expires: number;
    enrollment?: { owner: string; tokenDigest: string; inviteDigest: string; create: string; handle: string };
}
export function passkeyOrigin(config: Config) {
    if (config.passkeys !== true) return;
    const url = new URL(config.publicOrigin ?? 'about:blank');
    assert(config.publicOrigin === url.origin && (url.protocol==='https:' && config.secureCookies ||
        url.protocol==='http:' && url.hostname==='localhost'),400,'CONFIG','Configura publicOrigin HTTPS e cookie sicuri per le passkey.');
    return url.origin;
}

/** Single-controller ceremonies. A restart invalidates all outstanding challenges.
 * Registration is authorized offline and requires a second, signed assertion.
 * This flow makes no manufacturer or device-attestation claim. */
export class Passkeys {
    private pending = new Map<string,Challenge>();
    handle(store: Store, origin: string, action: string, data: Record<string,unknown>): User | Record<string,unknown> {
        const rpId = new URL(origin).hostname;
        const now = Date.now();
        for (const [challenge,value] of this.pending) if (value.expires <= now) this.pending.delete(challenge);
        if (action === 'options') {
            assert(this.pending.size < 512,429,'RATE_LIMIT','Attendi un minuto.');
            const challenge = nonce(), entry: Challenge = { expires:now+120_000 };
            if (data.register === true) {
                check(typeof data.token==='string' && typeof data.code==='string' && data.code.length === 43);
                const user = store.authenticate(data.token,'key');
                check(user);
                const grant = invite(store,user);
                check(grant && grant.expires>now && grant.digest===hash(data.code));
                entry.enrollment = {owner:user.id, tokenDigest:hash(data.token), inviteDigest:grant.digest, create:nonce(), handle:nonce()};
                this.pending.set(challenge,entry);
                return {challenge,rpId,create:entry.enrollment.create,handle:entry.enrollment.handle,name:user.name};
            }
            this.pending.set(challenge,entry);
            return {challenge,rpId};
        }
        check(action==='finish' && typeof data.challenge==='string');
        const entry = this.pending.get(data.challenge);
        this.pending.delete(data.challenge);
        check(entry);
        const challenge = data.challenge;
        try {
            return store.transaction(() => {
                const client = (raw: unknown, expected: string, type: string) => {
                    const value = bytes(raw,4096);
                    const message = JSON.parse(value.toString('utf8'));
                    check(message.type===type && message.origin===origin && message.challenge===expected &&
                        (message.crossOrigin===false || message.crossOrigin===undefined) && message.topOrigin===undefined);
                    return value;
                };
                const auth = (raw: unknown, registration: boolean) => {
                    const value = bytes(raw,4096), flags = value[32];
                    check(value.length>=37 && value.subarray(0,32).equals(digest(rpId)) && (flags & 5)===5 &&
                        !!(flags & 64)===registration && (!(flags & 16) || (flags & 8)));
                    return value;
                };
                const rawId = bytes(data.id,1023), id = deviceId(rawId.toString('base64url'));
                const reg = entry.enrollment;
                let device = store.get<Device>('passkey',id);
if (reg) {
                    check(!device && typeof data.key==='string' && data.key.length<256);
                    const row = store.db.prepare("SELECT user_id FROM auth WHERE hash=? AND kind='key' AND (expires IS NULL OR expires>?)")
                        .get(reg.tokenDigest,now);
                    check(row?.user_id===reg.owner);
                    const owner = store.require<User>('user',reg.owner);
                    const grant = invite(store,owner);
                    check(grant && grant.digest===reg.inviteDigest && grant.expires>now);
                    client(data.createClient,reg.create,'webauthn.create');
                    const registration = auth(data.createAuth,true);
                    check(registration.length>55+rawId.length && registration.readUInt16BE(53)===rawId.length &&
                        registration.subarray(55,55+rawId.length).equals(rawId));
                    check(store.all<Device>('passkey').filter(d=>d.ownerId===owner.id).length<10);
                    device = {id,ownerId:owner.id,origin,key:data.key,handle:reg.handle,count:registration.readUInt32BE(33)};
                    store.remove('passkey-invite',grant.id);
                }
                check(device && device.origin===origin && data.handle===device.handle);
                const message = client(data.client,challenge,'webauthn.get');
                const assertion = auth(data.auth,false), count = assertion.readUInt32BE(33);
                check(count>device.count || (!count && !device.count));
                const key = createPublicKey({key:bytes(device.key,128),type:'spki',format:'der'});
                check(key.asymmetricKeyType==='ec' && key.asymmetricKeyDetails?.namedCurve==='prime256v1' &&
                    key.export({type:'spki',format:'der'}).toString('base64url')===device.key);
                check(verify('sha256',Buffer.concat([assertion,digest(message)]),key,bytes(data.signature,128)));
                store.put('passkey',{...device,count});
                return store.require<User>('user',device.ownerId);
            });
        } catch {
            throw new AppError(401,'PASSKEY','Passkey non valida o richiesta scaduta.');
        }
    }
}
