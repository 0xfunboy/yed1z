import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync, randomBytes, sign, createHash} from 'node:crypto';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Application} from '../src/server.ts';
import {defaultConfig} from '../src/config.ts';
import {manageCredentials, deviceId} from '../src/server/credentials.ts';
import {passkeyOrigin} from '../src/server/passkeys.ts';
import {hash} from '../src/util.ts';

const origin='https://control.example.invalid';
async function fixture(t:test.TestContext) {
    const directory=await mkdtemp(path.join(tmpdir(),'control-access-'));
    const config={...defaultConfig(),port:0,nodes:[],links:[],resourceGroups:[],targets:[],providers:[],passkeys:true,secureCookies:true,publicOrigin:origin};
    const app=new Application({directory,config});
    const {user,token}=app.store.createUser('Owner','admin');
    const peer=app.store.createUser('Operator','operator');
    const base='http://127.0.0.1:'+await app.listen();
    t.after(async()=>{await app.close();await rm(directory,{force:true,recursive:true});});
    const request=(route:string,data?:unknown,headers?:Record<string,string>)=>fetch(base+route,{
        method:data?'POST':'GET',body:data?JSON.stringify(data):undefined,headers:{'Content-Type':'application/json',Origin:origin,...headers}});
    const manage=(command:string,opts:Record<string,string>={})=>manageCredentials(app.store,command,new Map(Object.entries({user:user.id,...opts})),origin);
    const options=async (register=false)=>{
        const code=register?manage('passkey-invite').code:undefined;
        const response=await request('/api/auth/passkeys/options',{register,code,token});
        assert.equal(response.status,200);
        return response.json();
    };
    return {app,request,options,manage,user,peer,token,config};
}
const digest=(value:string|Buffer)=>createHash('sha256').update(value).digest();
function authenticator() {
    const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
    const key=publicKey.export({format:'der',type:'spki'}).toString('base64url');
    const id=randomBytes(20);
    let handle:string;
    return (args:{challenge:string;create?:string;handle?:string},count=1,flags=5,rp=new URL(origin).hostname,clientOrigin=origin)=>{
        if (args.handle) handle=args.handle;
        const client=(challenge:string,type:string)=>Buffer.from(JSON.stringify({challenge,type,origin:clientOrigin,crossOrigin:false}));
        const data=client(args.challenge,'webauthn.get');
        const auth=Buffer.concat([digest(rp),Buffer.from([flags,0,0,0,count])]);
        const signature=sign('sha256',Buffer.concat([auth,digest(data)]),privateKey);
        const creation=Buffer.concat([digest(rp),Buffer.from([69]),Buffer.alloc(21),Buffer.from([id.length]),id,Buffer.from([1])]);
        return {id:id.toString('base64url'),challenge:args.challenge,handle,key,client:data.toString('base64url'),
            auth:auth.toString('base64url'),signature:signature.toString('base64url'),createAuth:creation.toString('base64url'),
            ...(args.create&&{createClient:client(args.create,'webauthn.create').toString('base64url')})};
    };
}
test('inference credentials expire, are owner-scoped and cannot open the control plane', async t=>{
    const {app,manage,peer,request}=await fixture(t);
    assert.throws(()=>manage('inference-key-issue',{minutes:'1441'}));
    const {id,token}=manage('inference-key-issue',{minutes:'5'});
    assert.ok(id && token);
    const headers={Authorization:'Bearer '+token};
    assert.equal((await request('/v1/models',undefined,headers)).status,200);
    assert.equal((await request('/api/users',undefined,headers)).status,401);
    assert.equal((await request('/api/login',{token})).status,401);
    assert.throws(()=>manage('inference-key-revoke',{id,user:peer.user.id}));
    assert.ok(!JSON.stringify(manage('credential-status')).includes(token));
    const grant=app.store.require<{id:string}>('inference-key',id);
    app.store.put('inference-key',{...grant,expires:Date.now()-1});
    assert.equal((await request('/v1/models',undefined,headers)).status,401);
    manage('inference-key-revoke',{id});
    assert.equal(app.store.get('inference-key',id),undefined);
});
test('passkey proof binds both ceremonies, origin, RP, account, verification and counter', async t=>{
    const {app,manage,token,peer,request,options,config}=await fixture(t);
    const finish=(data:unknown)=>request('/api/auth/passkeys/finish',data);
    assert.throws(()=>passkeyOrigin({...config,secureCookies:false}));
    assert.throws(()=>passkeyOrigin({...config,publicOrigin:'http://outside.invalid'}));
    assert.equal((await request('/api/auth/passkeys/options',{},{Origin:'https://elsewhere.invalid'})).status,403);
    const code=manage('passkey-invite').code;
    assert.equal((await request('/api/auth/passkeys/options',{register:true,token:peer.token,code})).status,401);
    const create=authenticator();
    const stale=create(await options(true));
    manage('passkey-invite');
    assert.equal((await finish(stale)).status,401);
    const bad=create(await options(true));
    assert.equal((await finish({...bad,signature:'AA'})).status,401);
    assert.equal(app.store.all('passkey').length,0);
    const proof=create(await options(true));
    const enrolled=await finish(proof);
    assert.equal(enrolled.status,200);
    assert.match(enrolled.headers.get('set-cookie')!,/HttpOnly; SameSite=Strict; Path=\/; Max-Age=43200; Secure/);
    assert.equal((await finish(proof)).status,401);
    assert.equal((await request('/api/auth/passkeys/options',{register:true,token,code})).status,401);
    assert.equal((await finish(create(await options(),1))).status,401);
    assert.equal((await finish(create(await options(),2,1))).status,401);
    assert.equal((await finish(create(await options(),2,5,'wrong.invalid'))).status,401);
    assert.equal((await finish(create(await options(),2,5,undefined,'https://wrong.invalid'))).status,401);
    assert.equal((await finish({...create(await options(),2),handle:'another'})).status,401);
    assert.equal((await finish(create(await options(),2))).status,200);
});

test('enforcing passkeys revokes existing sessions, gates writes and survives device loss',async t=>{
    const {app,manage,token,request,options}=await fixture(t);
    const finish=(data:unknown)=>request('/api/auth/passkeys/finish',data);
    const first=authenticator(), backup=authenticator();
    const enrolled=first(await options(true),0);
    assert.equal((await finish(enrolled)).status,200);
    assert.throws(()=>manage('passkey-require'));
    const session=await finish(backup(await options(true)));
    assert.equal(session.status,200);
    manage('passkey-require');
    const users=(cookie:string)=>request('/api/users',undefined,{Cookie:cookie});
    assert.equal((await users(session.headers.get('set-cookie')!.split(';')[0])).status,401);
    assert.equal((await request('/api/login',{token})).status,401);
    assert.equal((await request('/api/users',undefined,{Authorization:'Bearer '+token})).status,401);
    const signed=await finish(first(await options(),0));
    const cookie=signed.headers.get('set-cookie')!.split(';')[0];
    assert.equal((await users(cookie)).status,200);
    app.store.db.prepare('UPDATE auth SET expires=expires-310000 WHERE hash=?').run(hash(cookie.slice(cookie.indexOf('=')+1)));
    assert.equal((await request('/api/users',{name:'Test',role:'member'},{Cookie:cookie})).status,403);
    manage('passkey-revoke',{id:deviceId(enrolled.id)});
    assert.equal((await users(cookie)).status,401);
    assert.equal((await finish(first(await options(),0))).status,401);
    assert.equal((await finish(backup(await options(),2))).status,200);
    manage('passkey-reset');
    assert.equal((await request('/api/login',{token})).status,401);
    assert.equal((await finish(backup(await options(),3))).status,401);
    assert.equal((await finish(authenticator()(await options(true)))).status,200);
});
