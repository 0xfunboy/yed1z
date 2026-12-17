import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {deflateSync,crc32} from 'node:zlib';
import {Application} from '../src/server.ts';
import {defaultConfig} from '../src/config.ts';
import {hash,id,now} from '../src/util.ts';
import {buildMarea,comfyImage,godotFiles} from '../src/studio/adapters.ts';

function pngFixture(){
    const n=(v:number)=>{const a=Buffer.alloc(4);a.writeUInt32BE(v);return a;};
    const chunk=(type:string,data:Buffer)=>{
        const bytes=Buffer.concat([Buffer.from(type),data]);
        return Buffer.concat([n(data.length),bytes,n(crc32(bytes))]);
    };
    return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
        chunk('IHDR',Buffer.concat([n(512),n(512),Buffer.from([8,0,0,0,0])])),
        chunk('IDAT',deflateSync(Buffer.alloc(513*512))),chunk('IEND',Buffer.alloc(0))]);
}

test('Comfy via the media queue binds one approved request to its private verified artifact',async t=>{
    const directory=await mkdtemp(join(tmpdir(),'studio-media-'));
    const bytes=pngFixture();
    let calls=0;
    const app=new Application({directory,staticDir:directory,
        config:{...defaultConfig(),providers:[],port:0,resourceGroups:[],targets:[]},
        media:{registry:()=>[{id:'flux-2-klein-4b',types:['image.generate','image.texture'],name:'Fixture',source:'fixture',
            revision:'a'.repeat(40),code_commit:'b'.repeat(40),license:'fixture',vram_mb:2048,node:'EVO02'}],
        worker:async data=>{
            calls++;
            assert.equal(data.modelId,'flux-2-klein-4b');
            assert.equal(data.params.steps,4);
            return {outputs:[{name:'lantern.png',base64:bytes.toString('base64')}],metrics:{},host:{gpu:'fixture',driver:'fixture',cuda:null}};
        }}});
    await app.listen();
    t.after(async()=>{await app.close();await rm(directory,{recursive:true,force:true});});
    const {user}=app.store.createUser('Artist','admin');
    const project=app.store.put('project',{id:id('p'),ownerId:user.id,memberIds:[],name:'Marea',description:'',routes:{},
        verifyRecipeIds:[],createdAt:now(),updatedAt:now()});
    const chat=app.store.put('conversation',{id:id('c'),ownerId:user.id,projectId:project.id,title:'A',messages:[],createdAt:now(),updatedAt:now()});
    const turn={user,conversationId:chat.id,runId:id('run'),callId:id('action'),signal:t.signal,revalidate:()=>{}};
    const input={workflow:'image.generate',prompt:'Blue lantern',seed:42};
    for(const bad of [{graph:{}},{model:'other'},{workflow:'exec'},{seed:-1}]){
        await assert.rejects(comfyImage(app.media!,turn,{...input,...bad}),{code:'STUDIO_WORKFLOW'});
    }
    await assert.rejects(comfyImage(app.media!,{...turn,revalidate:()=>{throw Error('revoked');}},input),/revoked/);
    assert.equal(calls,0);
    const output=await comfyImage(app.media!,turn,input);
    assert.equal(output.file.sha256,hash(bytes));
    assert.deepEqual(output.bytes,bytes);
    await assert.rejects(comfyImage(app.media!,turn,{...input,prompt:'Red lantern'}),{code:'STUDIO_RESULT'});
    await writeFile(join(directory,'media',output.job.job_id,'lantern.png'),'changed');
    await assert.rejects(comfyImage(app.media!,turn,input),{code:'MEDIA_DIGEST'});
    assert.equal(calls,1);
});

test('native adapter refuses unknown toolchain before executing and has only flat project files',async t=>{
    const kit=await mkdtemp(join(tmpdir(),'studio-kit-'));
    t.after(()=>rm(kit,{recursive:true,force:true}));
    await writeFile(join(kit,'godot'),'different');
    await assert.rejects(buildMarea(kit,t.signal,()=>{}),/Kit studio/);
    await assert.rejects(buildMarea(kit,AbortSignal.abort(),()=>{}),{name:'AbortError'});
    const files=godotFiles();
    for(const name of Object.keys(files))assert.match(name,/^[a-zA-Z0-9_]+\.[a-z]+$/);
    for(const [,name] of files['island.tscn'].matchAll(/path="res:\/\/([^"]+)"/g))assert.ok(files[name]);
});
