import { auditSource } from './provenance.ts';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {Application} from '../../src/server.ts';
import {defaultConfig} from '../../src/config.ts';
import {ConnectionHealth} from '../../src/connection-health.ts';
const directory=await mkdtemp('/tmp/yed1z-readiness-probe-');
const app=new Application({directory,config:{...defaultConfig(),port:0,nodes:[],links:[],resourceGroups:[],providers:[],targets:[],defaultEmbeddingProviderId:undefined},complete:async request=>{
 if(request.tools)throw Object.assign(new Error('Fixture tools unsupported'),{status:400});
 return{text:'OK',toolCalls:[],finishReason:'stop',usage:{inputTokens:1,outputTokens:1},metrics:{totalMs:1,sources:{usage:'provider',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}}};
}});
try{
 const {user,token}=app.store.createUser('Fixture','operator');
 app.store.put('provider',{id:'p',ownerId:user.id,label:'Fixture',kind:'openai-compatible',baseUrl:'http://127.0.0.1:1/v1',nodeIds:[],resourceGroupIds:[],enabled:true,createdAt:new Date().toISOString()});
 app.store.put('account',{id:'a',providerId:'p',ownerId:user.id,label:'Fixture',shared:false,hasSecret:false,status:'ready'});
 const route={id:'r',accountId:'a',providerId:'p',model:'fixture-hydrogen',label:'Fixture',nodeIds:[],resourceGroupIds:[],contextWindow:8192,maxOutputTokens:512,capabilities:[],capabilitySource:'unknown',discoveryStatus:'present',enabled:true};app.store.put('model',route);
 const base='http://127.0.0.1:'+await app.listen();const verify=async tools=>{const r=await fetch(base+'/api/models/r/verify',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({tools})});return{status:r.status,body:await r.json()}};
 const health=new ConnectionHealth(app.catalog);const chat=await verify(false),before={chat:health.route(route).checks.chat.state,tools:health.route(route).checks.tools.state,capabilities:health.effectiveCapabilities(route)};
 const tools=await verify(true),after={chat:health.route(route).checks.chat.state,tools:health.route(route).checks.tools.state,capabilities:health.effectiveCapabilities(route)};
 assert.equal(chat.status,200);assert.equal(before.chat,'verified');assert(before.capabilities.includes('chat'));assert.equal(tools.status,502);assert.equal(after.chat,'failed');assert(!after.capabilities.includes('chat'));
 const out={fixture:'HTTP API capability probe: chat succeeds; tools returns upstream400',source:auditSource(),chatProbeHttp:chat.status,toolProbeHttp:tools.status,before,after};await writeFile(process.argv[2] ?? '/tmp/yed1z-rc5-readiness-probe.json',JSON.stringify(out,null,2)+'\n');console.log(JSON.stringify(out,null,2));
}finally{await app.close();await rm(directory,{recursive:true,force:true});}
