import { auditSource } from './provenance.ts';
import { mkdtemp,rm,writeFile } from 'node:fs/promises';
import { Application } from '../../src/server.ts';
import { defaultConfig } from '../../src/config.ts';
import { archiveIndex } from '../../src/chat-archive.ts';
import assert from 'node:assert/strict';
const root=await mkdtemp('/tmp/yed1z-archive-probe-');
const app=new Application({directory:root,config:{...defaultConfig(),port:0,nodes:[],links:[],resourceGroups:[],providers:[],targets:[],defaultEmbeddingProviderId:undefined}});
try {
 const {user,token}=app.store.createUser('Fixture','operator');
 const p={id:'p',ownerId:user.id,memberIds:[],name:'Fixture',description:'',routes:{},verifyRecipeIds:[],createdAt:'2026-01-01',updatedAt:'2026-01-01'};
 app.store.put('project',p);
 app.store.transaction(()=>{for(let i=0;i<300;i++)app.store.put('conversation',{id:'c_'+String(i).padStart(4,'0'),ownerId:user.id,projectId:'p',title:'Conversation '+i,createdAt:new Date(2026,0,1,0,0,i).toISOString(),updatedAt:new Date(2026,0,1,0,0,i).toISOString(),messages:[]});});
 const first=archiveIndex(app.store,user,250);
 const hidden=first.chatArchive.ids.find(id=>!first.conversations.some(c=>c.id===id))!;
 const selected=archiveIndex(app.store,user,250,hidden);
 const url='http://127.0.0.1:'+await app.listen();
 const response=await fetch(url+'/api/bootstrap?threads=index&limit=251',{headers:{Authorization:'Bearer '+token}});
 const error=await response.json();
 assert.equal(first.chatArchive.ids.length,300);assert.equal(first.conversations.length,250);assert.equal(selected.conversations.some(c=>c.id===hidden),true);assert.equal(response.status,400);
 const out={source:auditSource(),fixtureConversations:300,uiMaximum:250,returnedMetadata:first.conversations.length,omittedMetadata:300-first.conversations.length,knownIds:first.chatArchive.ids.length,nextCursor:Object.hasOwn(first,'nextCursor'),uiIncrementAtCap:Math.min(250,250+24),loadMoreStillShown:300>250,hiddenConversationStillRetrievableById:selected.conversations.some(c=>c.id===hidden),limit251Http:response.status,error};
 await writeFile(process.argv[2] ?? '/tmp/yed1z-rc5-archive-probe.json',JSON.stringify(out,null,2)+'\n');console.log(JSON.stringify(out,null,2));
} finally {await app.close();await rm(root,{recursive:true,force:true});}
