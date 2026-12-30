import type { ClientApi } from './api.ts';
import type { User } from '../src/contracts.ts';

function decode(data: string): ArrayBuffer {
    return Uint8Array.from(atob(data.replace(/-/g,'+').replace(/_/g,'/')), ch => ch.charCodeAt(0)).buffer;
}
function encode(data: ArrayBuffer | null) {
    if (!data) throw new Error('Passkey unavailable');
    return btoa(String.fromCharCode(...new Uint8Array(data))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');
}
interface Options { challenge: string; rpId: string; create?: string; handle?: string; name?: string }
export async function authenticate(api: ClientApi, credentials: CredentialsContainer, token?: string, code?: string) {
    const { challenge, rpId, create, handle, name } = await api.request<Options>('POST','/api/auth/passkeys/options',
        code ? { register:true,token,code } : {});
    let registration, allowCredentials: PublicKeyCredentialDescriptor[] | undefined;
    if (code) {
        if (!create || !handle || !name) throw new Error('Registration unavailable');
        const result = await credentials.create({ publicKey: {
            challenge:decode(create), rp:{name:'YED1Z',id:rpId},
            user:{id:decode(handle),name,displayName:name},
            pubKeyCredParams:[{type:'public-key',alg:-7}],
            authenticatorSelection:{residentKey:'required',requireResidentKey:true,userVerification:'required'},
            timeout:55_000,attestation:'none'
        }}) as PublicKeyCredential;
        const response = result.response as AuthenticatorAttestationResponse;
        registration = {createClient:encode(response.clientDataJSON),createAuth:encode(response.getAuthenticatorData()),key:encode(response.getPublicKey())};
        allowCredentials = [{type:'public-key',id:result.rawId}];
    }
    const result = await credentials.get({publicKey:{challenge:decode(challenge),rpId,userVerification:'required',timeout:55_000,allowCredentials}}) as PublicKeyCredential;
    const response = result.response as AuthenticatorAssertionResponse;
    return api.request<{user:User}>('POST','/api/auth/passkeys/finish',{
        challenge,...registration,id:encode(result.rawId),handle:encode(response.userHandle),
        client:encode(response.clientDataJSON),auth:encode(response.authenticatorData),signature:encode(response.signature)
    });
}
