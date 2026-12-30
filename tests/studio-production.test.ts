import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {Application} from '../src/server.ts';
import {defaultConfig} from '../src/config.ts';
import {hash,id,now} from '../src/util.ts';
import type {Conversation,Project} from '../src/contracts.ts';
import type {Worker} from '../src/media/worker.ts';
import {installedFinishing,type Finishing} from '../src/studio/finishing.ts';
import {requestedMediaOutput} from '../src/shared/intent.ts';
import {verifiedMedia} from '../src/orchestration/delivery.ts';
import {reserveMedia} from '../src/media/storage.ts';

const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const worker:Worker=async()=>({outputs:[{name:'example.png',base64:png}],metrics:{},host:{gpu:'fixture',driver:'fixture',cuda:null}});
const image={id:'concept',modelId:'fixture',type:'image.generate',prompt:'Original concept'};
const edit={id:'paint',modelId:'fixture',type:'image.edit',prompt:'Green',input:{stageId:'concept'}};
const asset={id:'prop',modelId:'studio-asset',type:'mesh.prepare',prompt:'Vessel'};
const hero={id:'hero',modelId:'studio-character',type:'character.animate',prompt:'Keeper'};
const game={id:'game',modelId:'studio-game',type:'scene.game',prompt:'Lantern Quay',input:{stageId:'prop'},auxiliary:{character:{stageId:'hero'}}};
const shot={id:'shot',modelId:'studio-shot',type:'shot.render',prompt:'Echo',width:256,height:256,params:{frames:24}};
const root='/api/studio/plans';
const fake:Finishing={worker,registry:()=>[]};
async function fixture(t:TestContext,run=worker,finishing=fake){
    const directory=mkdtempSync(join(tmpdir(),'yed1z-test-'));
    const options={directory,staticDir:directory,config:{...defaultConfig(),providers:[],port:0,resourceGroups:[],targets:[]},
        media:{worker:run,registry:()=>[{id:'fixture',name:'Fixture',revision:'a',source:'example',code_commit:'a',
            types:['image.generate','image.edit'],license:'fixture',node:'EVO02',vram_mb:100}],finishing}};
    const app=new Application(options);
    const {user,token}=app.store.createUser('Operator','admin');
    const project=app.store.put<Project>('project',{id:id('p'),ownerId:user.id,memberIds:[],name:'Project',description:'',routes:{},verifyRecipeIds:[],createdAt:now(),updatedAt:now()});
    const c=app.store.put<Conversation>('conversation',{id:id('c'),ownerId:user.id,projectId:project.id,title:'A',messages:[],createdAt:now(),updatedAt:now()});
    const port=await app.listen();
    t.after(async()=>{await app.close();rmSync(directory,{recursive:true,force:true});});
    const api=(path:string,data?:unknown,key=token)=>fetch('http://127.0.0.1:'+port+path,{
        method:data===undefined?'GET':'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(data)});
    const request=(steps:unknown[],requestId=id('request'))=>({conversationId:c.id,requestId,steps});
    async function read(path:string,data?:unknown){
        const r=await api(path,data);
        const b=await r.json();
        assert.ok(r.ok,JSON.stringify(b));
        return b;
    }
    async function wait(key:string,state='succeeded'){
        for(let i=0;i<1200;i++){
            const item=await read(root+'/'+key);
            if(item.state!=='running'){
                assert.equal(item.state,state,JSON.stringify(item));
                return item;
            }
            await delay(50);
        }
        throw new Error('Production did not settle');
    }
    return {api,app,c,user,token,directory,read,request,wait};
}

test('Studio checks the complete graph, ownership, idempotency, review and source digests',async t=>{
    let calls=0;
    const {api,app,c,directory,request,read,wait}=await fixture(t,async(...args)=>{calls++;return worker(...args);});
    for(const broken of [{...edit,input:{stageId:'future'}},{...edit,input:{stageId:'concept',index:2}},{...edit,params:{shell:'no'}},{...edit,ownerId:'another'},{...edit,id:'concept'}])
        assert.equal((await api(root,request([image,broken]))).status,400);
    assert.equal(calls,0);
    const body=request([{...image,review:true},edit]);
    const plan=await read(root,body),item=await wait(plan.id,'review');
    assert.equal((await read(root,body)).id,plan.id);
    assert.equal((await api(root,{...body,steps:[image]})).status,409);
    assert.equal(calls,1);
    const key=root+'/'+item.id,jobId=item.steps[0].jobId,path='/api/media/'+jobId;
    assert.equal((await read(root+'?conversationId='+c.id)).length,1);
    const guest=app.store.createUser('Other','admin');
    for(const route of [key,path,path+'/files/example.png'])assert.ok([403,404].includes((await api(route,undefined,guest.token)).status));
    assert.equal((await api(key+'/approve',{version:item.version-1})).status,409);
    const file=join(directory,'media',jobId,'example.png');
    writeFileSync(file,'changed');
    assert.equal((await api(key+'/approve',{version:item.version})).status,409);
    writeFileSync(file,Buffer.from(png,'base64'));
    assert.equal((await read(path+'/retain',{retain:true})).retained,true);
    await read(key+'/approve',{version:item.version});
    const final=await wait(plan.id);
    assert.equal(calls,2);
    assert.equal((await read('/api/media/'+final.steps[1].jobId)).parentJobId,jobId);
    assert.equal((await read(path+'/retain',{retain:false})).retained,false);
    app.store.put('conversation',{...c,historyRevision:1});
    for(const route of [key,path])assert.equal((await api(route)).status,409);
    assert.deepEqual(await read(root+'?conversationId='+c.id),[]);
});

test('retry does not replay a successful stage and a restart reconciles a committed result',async t=>{
    let calls=0;
    const {app,request,read,wait}=await fixture(t,async(...args)=>{if(++calls===2)throw new Error('service failure');return worker(...args);});
    const p=await read(root,request([image,edit]));
    const stopped=await wait(p.id,'failed');
    await read(root+'/'+p.id+'/retry',{version:stopped.version});
    const result=await wait(p.id);
    assert.equal(result.steps[1].attempt,2);
    assert.equal(calls,3);
    const record=app.store.get('studio-plan',p.id);
    app.store.put('studio-plan',{...record,state:'running',position:1});
    app.media!.plans.recover();
    const reviewed=await wait(p.id,'review');
    await read(root+'/'+p.id+'/approve',{version:reviewed.version});
    await wait(p.id);
    assert.equal(calls,3);
});

test('cancellation and role loss fence running and dependent stages',async t=>{
    let calls=0;
    const {app,user,request,read,wait,api}=await fixture(t,async(...args)=>{
        calls++;await delay(180,undefined,{signal:args[1]});return worker(...args);
    });
    const first=await read(root,request([image,edit]));
    await read(root+'/'+first.id+'/cancel',{version:first.version});
    await wait(first.id,'cancelled');
    const second=await read(root,request([image,edit]));
    app.store.put('user',{...user,role:'viewer'});
    assert.equal((await api(root+'/'+second.id)).status,403);
    await delay(300);
    app.store.put('user',user);
    await wait(second.id,'failed');
    assert.equal(calls,2);
});
test('unfinished reservations count against backup budgets',async t=>{
    const {app,user}=await fixture(t);
    for(let i=0;i<16;i++)app.store.put('media-job',{id:id('media'),ownerId:user.id,job:{inputs:[],status:'running'}});
    assert.throws(()=>reserveMedia(app.store,user.id,0),/Spazio/);
    reserveMedia(app.store,'other',0);
});

test('an image input is not the requested model format',()=>{
    const goal='Converti una immagine PNG in un modello 3D GLB';
    assert.equal(requestedMediaOutput(goal),'mesh.from_image');
    assert.ok(verifiedMedia({goal,id:'r',conversationId:'c'},{type:'mesh.from_image',runId:'r',conversationId:'c',status:'succeeded',metrics:{triangles:2},
        outputs:[{name:'mesh.glb',bytes:22,sha256:'a'.repeat(64)}]}));
});
if(process.env.YED1Z_STUDIO_TEST_DIST && process.env.YED1Z_SHOT_BIN)
test('signed-in production path through actual isolated binaries including game, shots, cuts and master',async t=>{
    const real=installedFinishing(process.env.YED1Z_STUDIO_TEST_DIST!,process.env.YED1Z_SHOT_BIN,process.env.YED1Z_SHOT_DEPTH_DIR);
    const {app,read,api,request,wait,directory}=await fixture(t,worker,real);
    const montage={...shot,id:'mix',type:'shot.vfx',modelId:'studio-vfx',params:{frames:24,master:true,opacity:.6,...(process.env.YED1Z_SHOT_DEPTH_DIR&&{depth:'auto'})},
        cuts:[{stageId:'shot',frames:12,startFrame:12},{stageId:'shot',frames:12}]};
    const p=await read(root,request([asset,hero,game,shot,montage]));
    const done=await wait(p.id);
    for(const stage of done.steps){
        for(const file of stage.outputs){
            const r=await api('/api/media/'+stage.jobId+'/files/'+file.name);
            assert.equal(r.status,200);
            assert.equal(hash(Buffer.from(await r.arrayBuffer())),file.sha256);
            assert.equal(hash(readFileSync(join(directory,'media',stage.jobId,file.name))),file.sha256);
        }
        t.diagnostic(stage.id+' '+stage.outputs.map(f=>f.name+' '+f.bytes).join(' '));
    }
    assert.equal(done.steps[4].outputs[2].name,'master.zip');
    const unreal={...game,type:'scene.unreal',modelId:'studio-unreal'};
    const ue=await wait((await read(root,request([asset,hero,unreal]))).id);
    const stage=ue.steps.at(-1);
    assert.deepEqual(stage.outputs.map(f=>f.name),['unreal.zip','asset.glb','character.glb']);
    const {verifyUnrealZip}=await import('../ops/studio3d/unreal/index.ts');
    const filePath='/api/media/'+stage.jobId+'/files/unreal.zip';
    const guest=app.store.createUser('Separate owner','admin');
    for(const credential of [guest.token,''])assert.ok([401,403,404].includes((await api(filePath,undefined,credential)).status));
    const zip=await api(filePath);
    assert.equal(zip.status,200);
    const bytes=Buffer.from(await zip.arrayBuffer());
    assert.equal(hash(bytes),stage.outputs[0].sha256);
    const files=verifyUnrealZip(bytes);
    for(const f of stage.outputs.slice(1))assert.equal(hash(files.get('SourceArt/'+f.name)),f.sha256);
    t.diagnostic('Unreal Engine source ZIP '+bytes.length+' bytes, '+files.size+' project files');
});
test('five-second montage uses two trims and keeps Wan within its native frame grid',async()=>{
    const {blueprint,productions}=await import('../web/chat/production-recipes.ts');
    const {readSteps}=await import('../src/studio/plan-schema.ts');
    const models=[{modelId:'wan22-ti2v-5b',types:['video.generate']},{modelId:'studio-vfx',types:['shot.vfx']}];
    const plan=blueprint(productions.find(r=>r.id==='cut')!,models,{prompt:'Test',review:true,width:512,height:320,seed:1,
        foreground:'none',opacity:0,camera:'locked',frames:96,startFrame:0,master:false,autoDepth:false});
    const result=readSteps(plan,models.map(m=>({...m,id:m.modelId})),()=>assert.fail(),()=>0);
    assert.deepEqual(result.map(s=>s.params.frames),[61,61,120]);
    assert.deepEqual(result[2].cuts.map(x=>x.frames),[60,60]);
    assert.equal(result[2].params.frames/24,5);
    plan[2].cuts[1].startFrame=2;
    assert.throws(()=>readSteps(plan,models.map(m=>({...m,id:m.modelId})),()=>assert.fail(),()=>0));
});

if(process.env.YED1Z_STUDIO_TEST_DIST && process.env.YED1Z_SHOT_BIN && process.env.YED1Z_SHOT_DEPTH_DIR)
test('signed-in foreground, matte, relative depth, material and cancellation use the confined Studio worker',async t=>{
    const real=installedFinishing(process.env.YED1Z_STUDIO_TEST_DIST!,process.env.YED1Z_SHOT_BIN,process.env.YED1Z_SHOT_DEPTH_DIR);
    const {png}=await import('../ops/studioshot/archive.ts');
    const pixels=Buffer.alloc(256*256*3,45);
    for(let x=80;x<150;x++)for(let y=42;y<120;y++)pixels[(y*256+x)*3]=250;
    const swatch={name:'tile.png',base64:png(256,256,pixels).toString('base64')};
    const {read,app,c,user}=await fixture(t,worker,real);
    const submit=async body=>{
        const job=await read('/api/media',{...body,conversationId:c.id});
        const done=await app.media.wait(user,job.job_id);
        assert.equal(done.status,'succeeded',done.error);
        return done;
    };
    const surface=await submit({...asset,auxiliary:{material:swatch},params:{triangleBudget:4500}});
    assert.equal(surface.sources[0].role,'material');
    const composite=await submit({...shot,inputs:[swatch],auxiliary:{overlay:swatch},params:{frames:24,mask:'auto',depth:'auto'}});
    assert.equal(composite.metrics.frames,24);
    const running=await read('/api/media',{...shot,conversationId:c.id,params:{frames:240,master:true}});
    await delay(175);
    const stopped=await read('/api/media/'+running.job_id+'/cancel',{});
    assert.equal(stopped.status,'cancelled');
    assert.deepEqual(stopped.outputs,[]);
    const still=await submit({...hero,params:{actorHeight:1.55}});
    assert.equal(still.metrics.bones,21);
});
test('dismissed plans cannot recycle kept receipts and project deletion cleans the exact media directory',async t=>{
    const {app,user,c,read,wait,api,request,directory}=await fixture(t);
    const {deleteProject}=await import('../src/project-deletion.ts');
    const body=request([image]);
    const plan=await wait((await read(root,body)).id);
    const key=plan.steps[0].jobId;
    await read('/api/media/'+key+'/retain',{retain:true});
    assert.throws(()=>app.media!.remove(user,key),{code:'STUDIO_RETAIN'});
    await read(root+'/'+plan.id+'/remove',{version:plan.version});
    const reused=await api(root,{...body,steps:[{...image,prompt:'different'}]});
    assert.equal(reused.status,409);
    const file=join(directory,'media',key,'example.png');
    assert.equal(existsSync(file),true);
    deleteProject(app.store,user.id,c.projectId,false);
    app.knowledge.collectDeletedProjectBlobs();
    assert.equal(existsSync(file),false);
});
test('a project cannot disappear under a pending media operation',async t=>{
    const {app,user,c}=await fixture(t);
    const {deleteProject}=await import('../src/project-deletion.ts');
    for(const state of [{status:'queued'},{status:'running'},{status:'failed',uncertain:true}]){
        const key=id('media');
        app.store.put('media-job',{id:key,projectId:c.projectId,ownerId:user.id,uncertain:state.uncertain,job:{status:state.status}});
        assert.throws(()=>deleteProject(app.store,user.id,c.projectId,false),{code:'MEDIA_ACTIVE'});
        app.store.remove('media-job',key);
    }
});
test('the VS Code bridge accepts a 5 MiB file only for media and still caps the total HTTP body',async t=>{
    const {api,token}=await fixture(t);
    const {GatewayClient}=await import('../vscode/src/client.ts');
    const client=new GatewayClient(new URL((await api('/api/media')).url).origin,token);
    const signal=new AbortController().signal;
    const upload={inputs:[{name:'a.png',base64:Buffer.alloc(5*1024**2).toString('base64')}]};
    const sent=await client.request('POST','/api/media',upload,signal);
    assert.equal(sent.status,400);
    await sent.arrayBuffer();
    await assert.rejects(client.request('POST','/api/other',upload,signal),/grande/);
    await assert.rejects(client.request('POST','/api/media',{value:'a'.repeat(7*1024**2)},signal),/grande/);
});
test('review does not bypass the four active plan limit or consume the approval',async t=>{
    const {app,user,c,api,request,read,wait}=await fixture(t);
    const plan=await wait((await read(root,request([{...image,review:true},edit]))).id,'review');
    const keys=Array.from({length:4},()=>id('plan'));
    for(const key of keys)app.store.put('studio-plan',{id:key,projectId:c.projectId,ownerId:user.id,state:'running'});
    const path=root+'/'+plan.id;
    assert.equal((await api(path+'/approve',{version:plan.version})).status,429);
    assert.deepEqual(await read(path),plan);
    for(const key of keys)app.store.remove('studio-plan',key);
    await read(path+'/approve',{version:plan.version});
    await wait(plan.id);
});

test('the Studio trial restricts both plans and direct CPU requests without widening team access',async t=>{
    const users=new Set<string>();
    const {app,user,c,api,request,read}=await fixture(t,worker,{worker,users,registry:()=>[{
        id:'studio-asset',name:'Asset',revision:'a',source:'example',code_commit:'a',
        types:['mesh.prepare'],license:'fixture',node:'Studio CPU',vram_mb:0
    }]});
    const models=async()=> (await read('/api/media')).models.map((m:{id:string})=>m.id);
    const list=root+'?conversationId='+c.id;
    assert.deepEqual(await models(),['fixture']);
    assert.equal((await api(list)).status,409);
    assert.equal((await api(root,request([image]))).status,409);
    assert.equal((await api('/api/media',{...asset,conversationId:c.id})).status,409);
    users.add(user.id);
    assert.deepEqual(await models(),['fixture','studio-asset']);
    assert.equal((await api(list)).status,200);
    const {token,user:other}=app.store.createUser('Other','admin');
    assert.equal((await api(list,undefined,token)).status,409);
    app.config.inferenceTeamUserIds=[other.id];
    assert.deepEqual(await models(),[]);
    assert.equal((await api(list)).status,409);
    app.config.inferenceTeamUserIds=[user.id];
    app.store.put('user',{...user,role:'viewer'});
    assert.deepEqual(await models(),[]);
    assert.equal((await api(list)).status,403);
});
