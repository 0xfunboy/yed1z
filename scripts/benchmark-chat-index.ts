import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import type { Conversation, Project } from '../src/contracts.ts';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const output=process.argv[2], directory=await mkdtemp(path.join(tmpdir(),'yed1z-index-'));
const app=new Application({directory,config:{...defaultConfig(),bind:'127.0.0.1',port:0,
    nodes:[],links:[],resourceGroups:[],targets:[],providers:[],inferenceListener:undefined}});
const percentile=(values:number[],p:number)=>Number([...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1]!.toFixed(2));
try {
    const accounts=[app.store.createUser('A','operator'),app.store.createUser('B','operator')], time=new Date().toISOString();
    for(const {user} of accounts) {
        const project=app.store.put<Project>('project',{id:'p'+user.id,name:'Scale fixture',ownerId:user.id,memberIds:[],description:'',routes:{},verifyRecipeIds:[],createdAt:time,updatedAt:time});
        const messages=Array.from({length:70},(_,i)=>({id:'m'+i,createdAt:time,role:'user' as const,text:'Observe the invariant. '.repeat(13)+i}));
        for(let i=0;i<125;i++) app.store.put<Conversation>('conversation',{id:user.id+'-'+i,ownerId:user.id,projectId:project.id,title:'Thread '+i,createdAt:time,updatedAt:time,messages});
    }
    const port=await app.listen(), series=[];
    for(const clients of [2,4]) {
        const durations:number[]=[], sizes:number[]=[], rss=process.memoryUsage().rss;
        for(let round=0;round<13;round++) await Promise.all(Array.from({length:clients},async(_,i)=>{
            const actor=accounts[i%accounts.length]!;
            const start=performance.now();
            const response=await fetch('http://127.0.0.1:'+port+'/api/bootstrap?threads=index',{headers:{Authorization:'Bearer '+actor.token}});
            const text=await response.text(), bootstrap=JSON.parse(text);
            assert.equal(response.status,200);assert.equal(bootstrap.conversations.length,24);assert.equal(bootstrap.chatArchive.ids.length,125);
            assert.equal(bootstrap.conversations.some((c:Conversation)=>c.ownerId!==actor.user.id || c.messages.length>0),false);
            if(round>0){durations.push(performance.now()-start);sizes.push(Buffer.byteLength(text));}
        }));
        series.push({clients,samples:durations.length,warmup:clients,p50Ms:percentile(durations,.5),p95Ms:percentile(durations,.95),maxBytes:Math.max(...sizes),processRssBeforeBytes:rss,processRssAfterBytes:process.memoryUsage().rss});
    }
    const report={at:new Date().toISOString(),conditions:'Synthetic HTTP loopback, shared process client/server, no provider calls. 2 operators, 125 chats each, 70 messages per chat. 2 and 4 parallel opens; synthetic concurrency.',series};
    if(output)await writeFile(output,JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify(report));
} finally {await app.close();await rm(directory,{recursive:true,force:true});}
