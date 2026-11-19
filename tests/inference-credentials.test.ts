import assert from 'node:assert/strict';
import {request} from 'node:http';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {defaultConfig} from '../src/config.ts';
import {Application} from '../src/server.ts';
import {hash} from '../src/util.ts';

test('inference accepts gateway keys in either header and preserves roles, revocation and session boundaries', async t => {
    const directory = await mkdtemp(path.join(tmpdir(),'yed1z-inference-credentials-'));
    const config = {...defaultConfig(), bind:'127.0.0.1', port:0, publicDashboard:false, nodes:[], resourceGroups:[], links:[]};
    const app = new Application({directory, config});
    t.after(async () => { await app.close(); await rm(directory,{recursive:true,force:true}); });
    const owner = app.store.createUser('Operator','operator');
    const reader = app.store.createUser('Reader','viewer');
    const session = app.store.session(owner.user);
    const base = 'http://127.0.0.1:' + await app.listen();
    const catalog = base+'/v1/models';
    const origin = 'https://client.example';
    for (const credential of [{'X-API-Key':owner.token}, {Authorization:'bEaReR '+owner.token}] as HeadersInit[]) {
        const headers = new Headers(credential);
        headers.set('Origin',origin);
        const result = await fetch(catalog,{headers});
        assert.equal(result.status,200);
        assert.equal((await result.json()).object,'list');
        assert.equal(result.headers.get('access-control-allow-origin'),'*');
        assert.equal(result.headers.get('access-control-allow-credentials'),null);
    }
    const head = await fetch(catalog,{method:'HEAD',headers:{'X-API-Key':owner.token}});
    assert.equal(head.status,200);
    assert.equal(await head.text(),'');
    const viewer = await fetch(base+'/v1/chat/completions',{method:'POST',headers:{'X-API-Key':reader.token,'content-type':'application/json'},body:'{}'});
    assert.equal(viewer.status,403);
    assert.equal((await viewer.json()).error.type,'permission_error');
    for (const headers of [{}, {Cookie:'yed1z_session='+session}, {'X-API-Key':session},
        {Authorization:'Basic username:password'}, {'X-API-Key':'invalid'}] as HeadersInit[]) {
        const denied = await fetch(catalog,{headers});
        assert.equal(denied.status,401);
        const details=await denied.json();
        assert.equal(details.error.type,'authentication_error');
        assert.equal(details.error.code,'unauthorized');
        assert.equal(typeof details.error.message,'string');
        assert.equal(details.code,'UNAUTHORIZED');
    }
    const query=await fetch(catalog+'?api_key=fixture',{headers:{'X-API-Key':owner.token}});
    assert.equal(query.status,400);
    const portal=await fetch(base+'/api/bootstrap',{headers:{'X-API-Key':owner.token,Origin:origin}});
    assert.equal(portal.status,401);assert.equal(portal.headers.get('access-control-allow-origin'),null);
    assert.equal(typeof (await portal.json()).error,'string');
    const ambiguous = await fetch(catalog,{headers:{'X-API-Key':reader.token,Authorization:'Bearer '+owner.token}});
    assert.equal(ambiguous.status,400);
    for (const name of ['x-api-key','authorization']) {
        const value=name==='authorization'?'Bearer '+owner.token:owner.token;
        const status=await new Promise<number|undefined>((resolve,reject)=>{
            const req=request(catalog,{headers:{[name]:[value,value]}},res=>{res.resume();resolve(res.statusCode);});
            req.once('error',reject);req.end();
        });
        assert.equal(status,400);
    }
    app.store.db.prepare('DELETE FROM auth WHERE hash=? AND kind=?').run(hash(owner.token),'key');
    const revoked=await fetch(catalog,{headers:{'X-API-Key':owner.token,Cookie:'yed1z_session='+session}});
    assert.equal(revoked.status,401);
    const preflight=await fetch(base+'/v1/chat/completions',{method:'OPTIONS',headers:{
        Origin:origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type, x-api-key'
    }});
    assert.equal(preflight.status,204);assert.equal(await preflight.text(),'');
    assert.equal(preflight.headers.get('access-control-allow-origin'),'*');
    assert.match(preflight.headers.get('access-control-allow-methods')??'',/POST/);
    assert.match(preflight.headers.get('access-control-allow-headers')??'',/X-API-Key/i);
    assert.equal(preflight.headers.get('access-control-allow-credentials'),null);
    const privatePreflight=await fetch(base+'/api/bootstrap',{method:'OPTIONS',headers:{Origin:origin}});
    assert.equal(privatePreflight.headers.get('access-control-allow-origin'),null);
});
