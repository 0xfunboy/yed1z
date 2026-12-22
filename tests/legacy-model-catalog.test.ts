import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import { id } from '../src/util.ts';
import type { ModelRoute } from '../src/contracts.ts';
import type { RouteReadiness } from '../src/connection-types.ts';

test('historical model IDs survive catalog discovery, account delegation and case-insensitive client selection', async t => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'catalog-compat-'));
    const config = defaultConfig();
    config.port = 0;
    config.providers = [{id:'strix-qwen',label:'Dual Strix',kind:'openai-compatible',tag:'cluster',enabled:true,
        sharedAccount:false,baseUrl:'http://127.0.0.1:1/v1',nodeIds:[],resourceGroupIds:[],
        models:[{model:'qwen38-uncensored-gufo',label:'Qwen',contextWindow:196608,capabilities:['chat']}]}];
    const seen: string[] = [];
    const app = new Application({directory,config,complete:async request => {
        seen.push(request.model.id);
        return {text:'42',toolCalls:[],finishReason:'stop',metrics:{totalMs:1,sources:{usage:'unknown',ttft:'unknown',prefill:'unknown',decode:'unknown',context:'unknown'}},
            quota:{state:'unknown',source:'unknown',observedAt:new Date().toISOString()}};
    }});
    t.after(async () => { await app.close(); await rm(directory,{recursive:true,force:true}); });
    const owner = app.store.createUser('owner','operator'), peer = app.store.createUser('peer','operator');
    app.catalog.seed(owner.user);
    const account = app.catalog.accounts(owner.user)[0], route = app.catalog.models(owner.user)[0];
    const port = await app.listen();
    const models = async () => {
        const response = await fetch('http://127.0.0.1:'+port+'/v1/models',{headers:{authorization:'Bearer '+peer.token}});
        assert.equal(response.status,200);
        return (await response.json()).data as {
            id:string; route_id?:string; created:number; max_output_tokens?:number; max_input_tokens?:number; readiness:RouteReadiness;
        }[];
    };
    const chat = (model:string) => fetch('http://127.0.0.1:'+port+'/v1/chat/completions',{method:'POST',
        headers:{authorization:'Bearer '+peer.token,'content-type':'application/json'},
        body:JSON.stringify({model,messages:[{role:'user',content:'Calculate 6 times 7.'}]})});
    assert.deepEqual(await models(),[]);
    app.store.put('account',{...account,grantedUserIds:[peer.user.id]});
    const rows = await models();
    const legacy = rows.find(record=>record.id==='qwen38-uncensored-gufo');
    assert.equal(legacy?.route_id,route.id);
    assert.equal(legacy?.max_output_tokens,8192);
    assert.equal(legacy?.max_input_tokens,187392);
    app.store.put<ModelRoute>('model',{...route,contextWindow:262_144});
    const extended = (await models()).find(record=>record.id===legacy!.id);
    assert.equal(extended?.route_id,route.id);
    assert.equal(extended?.max_output_tokens,8192);
    assert.equal(extended?.max_input_tokens,252_928);
    app.store.put<ModelRoute>('model',route);
    const canonical = rows.find(record=>record.id===route.id);
    assert(canonical?.readiness);
    assert.equal(canonical.readiness.routeId,route.id);
    assert.equal(canonical.readiness.accountId,account.id);
    assert.deepEqual(legacy?.readiness,canonical.readiness);
    assert(rows.every(record=>Number.isInteger(record.created)));
    assert.equal((await chat('  QWEN38  ')).status,200);
    assert.equal((await chat(legacy!.id)).status,200);
    const another = app.catalog.addAccount(owner.user,route.providerId,'Another quota');
    app.store.put<ModelRoute>('model',{...route,id:id('mdl'),accountId:another.id});
    const visible = await models();
    assert(visible.some(record=>record.id===legacy!.id));
    assert(visible.every(record=>record.readiness.accountId===account.id));
    app.store.put('account',{...another,grantedUserIds:[peer.user.id]});
    assert.equal((await models()).some(record=>record.id===legacy!.id),false);
    assert.equal((await chat('QwEn')).status,400);
    assert.deepEqual(seen,['qwen38-uncensored-gufo','qwen38-uncensored-gufo']);
    app.store.put('account',{...account,grantedUserIds:[]});app.store.put('account',{...another,grantedUserIds:[]});
    assert.equal((await chat('QwEn')).status,404);
    assert.deepEqual(await models(),[]);
});
