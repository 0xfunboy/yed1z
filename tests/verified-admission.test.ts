import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { Application } from '../src/server.ts';
import { RouteRouter } from '../src/routing.ts';
import { ConnectionHealth } from '../src/connection-health.ts';
import { defaultConfig } from '../src/config.ts';
import { configureTaskModelPool } from '../src/task-model-pool.ts';
import type { ModelRoute,Project } from '../src/contracts.ts';
import { now } from '../src/util.ts';

test('a real verify request admits an unknown catalog model to an HTTP coder, and clearing, expiry or contract changes revoke admission',async t=>{
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-probe-admission-'));
    let mode:'good'|'bad'|'stalled'='good';
    const reached=Promise.withResolvers<void>(),finish=Promise.withResolvers<void>();
    const app=new Application({directory,config:{...defaultConfig(),port:0,nodes:[],resourceGroups:[],targets:[],links:[],providers:[{id:'cloud',kind:'openai-compatible',label:'Cloud',baseUrl:'http://127.0.0.1:1/v1',enabled:true,nodeIds:[],resourceGroupIds:[],models:[{model:'m',label:'M'}]}]},
        complete:async req=>{
            if (!req.tools?.length) return {text:'OK',toolCalls:[],quota:{state:'unknown',source:'unknown',observedAt:now()},metrics:{totalMs:1,sources:{usage:'unknown',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}}};
            assert.equal(req.tools[0].name,'yed1z_probe_echo');
            if(mode==='stalled'){reached.resolve();await finish.promise;}
            return {text:'',toolCalls:[{id:'echo',name:'yed1z_probe_echo',arguments:mode==='bad'?'{"value":"ready","unrequested":true}':'{"value":"ready"}'}],
                quota:{state:'unknown',source:'unknown',observedAt:now()},metrics:{totalMs:1,sources:{usage:'unknown',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}}};
        }});
    t.after(async()=>{finish.resolve();await app.close();await rm(directory,{recursive:true,force:true});});
    const owner=app.store.createUser('Operator','operator');app.catalog.seed(owner.user);
    const route=app.store.put<ModelRoute>('model',{...app.catalog.models(owner.user)[0],capabilities:[],capabilitySource:'unknown',discoveryStatus:'present'});
    const base='http://127.0.0.1:'+await app.listen(),url=base+'/api/models/'+route.id+'/verify';
    const probe=async(method='POST')=>{
        const headers={Authorization:'Bearer '+owner.token,'Content-Type':'application/json'};
        if (method==='POST') { const chat=await fetch(url,{method,headers,body:'{}'}); assert.equal(chat.status,200); }
        return fetch(url,{method,headers,...(method==='POST'?{body:JSON.stringify({tools:true})}:{})});
    };
    const reserve=()=>new RouteRouter(app.catalog).reserve({user:owner.user,preferredRouteId:route.id,purpose:'coder',signal:AbortSignal.timeout(2000)});
    const blocked=async()=>{await assert.rejects(reserve(),(e:unknown)=>(e as {code:string}).code==='CAPABILITY');};
    const pool=()=>configureTaskModelPool(app.catalog,owner.user,{} as Project,{coder:[route.id]});
    const projectAccepted=async()=>{
        const lease=await reserve();try{assert.deepEqual(lease.route.effectiveCapabilities,['chat','tools']);}finally{lease.release();}
        assert.deepEqual(pool(),{coder:[route.id]});
    };
    await blocked();assert.throws(pool);
    assert.equal((await probe()).status,200);await projectAccepted();
    assert.deepEqual(app.store.require<ModelRoute>('model',route.id).capabilities,[]);
    const boot=await (await fetch(base+'/api/bootstrap',{headers:{Authorization:'Bearer '+owner.token}})).json();
    assert.deepEqual(boot.models.find((m:ModelRoute)=>m.id===route.id).effectiveCapabilities,['chat','tools']);
    app.store.setSecret(route.accountId,'fixture-rotation');
    await blocked();
    assert.equal((await probe()).status,200);
    const old=app.store.require<ModelRoute>('model',route.id);
    app.store.put('model',{...old,contextWindow:32768});
    await blocked();
    assert.equal((await probe()).status,200);
    const key='route-health_'+route.id;
    type Obs={id:string;checks:Record<string,{observedAt:string}>};
    const observed=app.store.require<Obs>('route-health',key);
    for(const c of Object.values(observed.checks))c.observedAt=new Date(Date.now()-86_400_001).toISOString();
    app.store.put('route-health',observed);await blocked();
    assert.equal((await probe()).status,200);
    mode='bad';assert.equal((await probe()).status,200);await blocked();assert.throws(pool);
    mode='stalled';const pending=probe();await reached.promise;
    assert.equal((await probe('DELETE')).status,200);finish.resolve();
    assert.equal((await pending).status,409);await blocked();
    assert.equal(new ConnectionHealth(app.catalog).route(route).checks.tools.state,'unknown');
});
