#!/usr/bin/env -S /usr/bin/flock -n -F /home/funboy/yed1z-media/runtime.lock /usr/bin/node
import {execFileSync,spawn,spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {mkdir,mkdtemp,readFile,rm} from 'node:fs/promises';
import {createServer} from 'node:net';
import {hostname,release} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import sharp from 'sharp';
import type {WorkerPayload} from '../../src/media/worker.ts';
import {prepare} from './workflow.ts';
import {makeSprite} from './sprite.ts';
import {makeTripo} from './tripo.ts';
import {verifyWeight} from './verify.ts';
import {encodeVideo} from './video.ts';
import {watchJob} from './deadline.ts';

const root=import.meta.dirname;
const comfy=join(root,'ComfyUI');
const commit='81ede5430d11d1b4020e8bf0d84fbf990896696e';
const controller=new AbortController();
const {signal}=controller;
const cancel=()=>controller.abort(Error('Cancelled'));
process.umask(0o077);
process.on('SIGINT',cancel).on('SIGTERM',cancel).on('SIGHUP',cancel);
process.stdout.on('error',cancel);
process.stdin.on('end',cancel).on('error',cancel);

function readRequest():Promise<WorkerPayload>{
    // EOF is cancellation, including a dropped SSH channel. Keep stdin flowing after the first line.
    return new Promise((resolve,reject)=>{
        let size=0,submitted=false;
        const chunks:Buffer[]=[];
        signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
        process.stdin.on('data',(data:Buffer)=>{
            if(submitted || (size+=data.length)>260*1024**2)return cancel();
            const end=data.indexOf(10);
            if(end<0){chunks.push(data);return;}
            if(end!==data.length-1)return cancel();
            submitted=true;
            chunks.push(data.subarray(0,end));
            try {resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));}
            catch {reject(Error('Invalid request'));}
            chunks.length=0;
        });
    });
}

function checkDevice() {
    const processMatch=spawnSync('/usr/bin/pgrep',['-f','(^|/)(strix-deepseek41[^ /]*|ds4-server|ds4|launch-worker.sh)( |$)'],{stdio:'ignore'});
    const compute=spawnSync('/usr/bin/fuser',['/dev/kfd'],{stdio:'ignore'});
    if(processMatch.status!==1||compute.status!==1)throw Error('GPU busy');
    const git=(...args:string[])=>execFileSync('/usr/bin/git',['-C',comfy,...args],{encoding:'utf8'}).trim();
    if(git('rev-parse','HEAD')!==commit || git('status','--porcelain'))
        throw Error('ComfyUI revision mismatch');
}

/** Strix Halo uses both VRAM and GTT for GPU allocations. Sample their increase over the idle baseline. */
function gpuBytes(){
    const drm='/sys/class/drm/card0/device/mem_info_';
    const bytes=(domain:string)=>Number(readFileSync(drm+domain+'_used','utf8'));
    return bytes('vram')+bytes('gtt');
}

async function localPort(){
    const server=createServer();
    return new Promise<number>((resolve,reject)=>{
        server.on('error',reject);
        server.listen(0,'127.0.0.1',()=>{
            const address=server.address();
            server.close(()=>typeof address==='object'&&address?resolve(address.port):reject(Error('No loopback port')));
        });
    });
}

async function run(request:WorkerPayload,dir:string) {
    if(hostname().toLowerCase()!=='02-evo-x3')throw Error('Incorrect worker');
    if(request.type==='mesh.from_image' && request.modelId==='triposr')return makeTripo(request,signal,dir);
    if(request.type==='mesh.from_image'||request.type==='rig.auto'){
        process.stdout.write('{"progress":5}\n');
        return makeSprite(request,signal);
    }
    const {graph,files,models,outputs,video}=prepare(request);
    const cache=join(root,'cache');
    await mkdir(cache,{recursive:true});
    for(const model of models){
        const path=join(root,'models',model.file.slice('split_files/'.length));
        await verifyWeight(path,model,cache,signal);
    }
    await mkdir(join(dir,'input'));
    for(const [i,name] of files.entries()){
        signal.throwIfAborted();
        const bytes=Buffer.from(request.inputs[i]!.base64,'base64');
        if(bytes.length>64*1024**2)throw Error('Oversized image');
        const image=sharp(bytes,{limitInputPixels:32_000_000,failOn:'error'});
        const meta=await image.metadata();
        if(!['png','jpeg','webp'].includes(meta.format)||(meta.pages??1)!==1)throw Error('Expected one still image');
        await image.rotate().flatten({background:'white'}).png().toFile(join(dir,'input',name));
    }
    const {advance}=watch;
    const port=await localPort();
    const origin='127.0.0.1:'+port;
    const api='http://'+origin;
    checkDevice();
    signal.throwIfAborted();
    const baseline=gpuBytes();
    let peak=baseline;
    const sample=setInterval(()=>{peak=Math.max(peak,gpuBytes());},200);
    const child=spawn('/usr/bin/setpriv',['--pdeathsig','KILL','--',join(root,'venv/bin/python'),'-u','main.py',
        '--listen','127.0.0.1','--port',String(port),'--base-directory',dir,'--models-directory',join(root,'models'),
        '--database-url','sqlite:///:memory:','--offline','--disable-all-custom-nodes','--disable-auto-launch',
        '--disable-assets','--disable-product-tips','--disable-metadata','--disable-dynamic-vram','--deterministic'],
        {cwd:comfy,stdio:['ignore','pipe','pipe'],env:{HOME:root,PATH:'/usr/bin:/bin',LANG:'C.UTF-8',
            ROCM_PATH:join(root,'venv/lib/python3.14/site-packages/_rocm_sdk_devel'),
            CPATH:[join(root,'support/usr/include/python3.14'),join(root,'support/usr/include')].join(':'),
            XDG_CACHE_HOME:join(root,'cache'),HF_HUB_OFFLINE:'1',PYTHONNOUSERSITE:'1',OMP_NUM_THREADS:'8'}});
    let ready=false;
    function log(chunk:Buffer) {
        const line=chunk.toString();
        if(line.includes('To see the GUI go to: '+api))ready=true;
        if(process.env.YED1Z_MEDIA_DIAG==='1')process.stderr.write(line);
    }
    child.stderr.on('data',log);
    child.stdout.on('data',log);
    const closed=new Promise<void>(resolve=>{
        child.on('error',err=>controller.abort(err));
        child.on('close',()=>resolve());
    });
    const check=()=>{
        signal.throwIfAborted();
        if(child.exitCode!==null||child.signalCode!==null)throw Error('ComfyUI stopped');
    };
    let socket:WebSocket|undefined;
    async function stopComfy(){
        clearInterval(sample);
        socket?.close();
        child.kill('SIGTERM');
        const hardStop=setTimeout(()=>child.kill('SIGKILL'),3000);
        await closed;
        clearTimeout(hardStop);
    }
    try {
        advance(2);
        const until=Date.now()+120000;
        while(!ready){
            check();
            if(Date.now()>until)throw Error('ComfyUI startup timeout');
            await delay(200,undefined,{signal});
        }
        check();
        const stats=await (await fetch(api+'/system_stats',{signal})).json();
        const device=stats.devices[0], torch=String(stats.system.pytorch_version);
        if(device?.type!=='cuda'||!torch.includes('+rocm'))throw Error('Expected PyTorch ROCm');
        const host={gpu:String(device.name).replace(/^cuda:\d+ /,'').replace(/ : .*$/,''),
            driver:'amdgpu '+release()+' / ROCm '+torch.split('+rocm')[1],cuda:null};
        const client=randomUUID();
        const ws=socket=new WebSocket('ws://'+origin+'/ws?clientId='+client);
        await new Promise<void>((resolve,reject)=>{
            ws.onopen=()=>resolve();
            ws.onerror=()=>reject(Error('ComfyUI progress unavailable'));
            signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
        });
        const fractions=new Map<string,number>();
        ws.onmessage=({data})=>{
            if(typeof data!=='string')return;
            const event=JSON.parse(data);
            if(event.type==='progress' && /^sample\d+$/.test(event.data.node) && event.data.max>0){
                fractions.set(event.data.node,Math.min(1,event.data.value/event.data.max));
                const total=[...fractions.values()].reduce((a,b)=>a+b,0);
                advance(10+82*total/outputs.length);
            }
        };
        advance(8);
        const response=await fetch(api+'/prompt',{method:'POST',signal,headers:{'content-type':'application/json'},
            body:JSON.stringify({client_id:client,prompt:graph})});
        if(!response.ok){
            if(process.env.YED1Z_MEDIA_DIAG==='1')console.error(await response.text());
            throw Error('ComfyUI rejected workflow');
        }
        const {prompt_id:id}=await response.json();
        advance(10);
        while(true){
            check();
            await delay(800,undefined,{signal});
            const history=await (await fetch(api+'/history/'+id,{signal})).json();
            const item=history[id];
            if(!item)continue;
            if(item.status?.status_str!=='success')throw Error('Workflow failed');
            advance(95);
            if(video){
                if(item.outputs.save0?.images?.length!==video.frames)throw Error('Incomplete frame sequence');
                await stopComfy();
                const encoded=await encodeVideo(join(dir,'output'),video,request.width,request.height,signal);
                return {outputs:encoded.outputs,metrics:{...encoded.metrics,peak_vram_mb:Math.ceil((peak-baseline)/1024**2)},host};
            }
            const images=[];
            for(const [i,name] of outputs.entries()){
                const file=item.outputs['save'+i]?.images?.[0];
                if(file?.type!=='output'||file.subfolder||!/^asset\d+_\d+_\.png$/.test(file.filename))
                    throw Error('Invalid output path');
                const bytes=await readFile(join(dir,'output',file.filename));
                if(bytes.readUInt32BE(16)!==request.width||bytes.readUInt32BE(20)!==request.height)
                    throw Error('Invalid output dimensions');
                images.push({name,base64:bytes.toString('base64')});
            }
            return {outputs:images,metrics:{peak_vram_mb:Math.ceil((peak-baseline)/1024**2)},host};
        }
    } finally {
        if(!child.killed)await stopComfy();
    }
}

const watch=watchJob(controller,progress=>process.stdout.write(JSON.stringify({progress})+'\n'));
try {
    const request=await readRequest();
    const dir=await mkdtemp(join(root,'job-'));
    const result=await run(request,dir).finally(()=>rm(dir,{recursive:true,force:true}));
    signal.throwIfAborted();
    process.stdout.write(JSON.stringify(result)+'\n');
} catch(caught) {
    const error=signal.aborted?signal.reason:caught;
    process.stderr.write((error instanceof Error?error.message:'Media execution failed')+'\n');
    process.exitCode=1;
} finally {
    watch.close();
    process.stdin.destroy();
}
