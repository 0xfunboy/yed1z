import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile,mkdir,lstat,statfs} from 'node:fs/promises';
import {closeSync,openSync,readSync,realpathSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {extname,join,resolve} from 'node:path';
import type {Worker,WorkerPayload} from '../media/worker.ts';
import type {Registry} from '../media/catalog.ts';
import {AppError,assert,hash,object} from '../util.ts';
import {shotType,studioId,studioType,studioTypes,taskOf,type StudioType} from './operations.ts';

export interface Finishing {registry:Registry;worker:Worker;readonly users?:ReadonlySet<string>}

// Only omission selects the entire eligible inference team. A malformed scope
// invalidates the whole CPU configuration before we open any runtime assets.
export function studioUsers(value?:string):ReadonlySet<string>|undefined {
    if(value===undefined)return;
    const ids=value.split(',');
    const users=new Set(ids);
    assert(ids.length<=128 && users.size===ids.length && ids.every(v=>/^usr_[a-f0-9]{32}$/.test(v)),
        503,'STUDIO_CONFIG','Elenco utenti Studio non valido.');
    return users;
}
const MiB=2**20;
const releases={
    ffmpeg:'435742141dfce2c60b59f902b0779c7d857659f12bd83d2ef07cb7cc6f85e774',
    ffprobe:'a1186a6f8d9d36a20c9108b35c71aa59b0858eb7d7b425f3359fa3879c67f631'
};
const depthFiles={
    'u2netp.onnx':'309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8',
    'libonnxruntime.so.1':'f19a4da48c4c65e0cdccff82354482f657fa91a3455b66174195b94ca55b0e6f',
    'model_quantized.onnx':'fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d',
    'onnxruntime_binding.node':'e3a108803b8bd33c8e9691b52921c37bede7a6886251aa41219f053d268ee231'
};
const names:Record<StudioType,string>={
    'mesh.prepare':'Studio · GLB','character.animate':'Studio · Humanoid','scene.game':'Studio · Godot + Web',
    'scene.unreal':'Studio · Unreal Engine 5.8',
    'shot.render':'Studio · Camera','shot.vfx':'Studio · VFX'
};
const primary:Record<StudioType,string>={
    'mesh.prepare':'asset.glb','character.animate':'character.glb','scene.game':'game.zip','scene.unreal':'unreal.zip',
    'shot.render':'preview.mp4','shot.vfx':'preview.mp4'
};
const fail=()=>new AppError(422,'STUDIO_WORKER','Elaborazione non riuscita. Controlla formato, dimensioni e compatibilità della sorgente.');
function fingerprint(path:string){
    const s=statSync(path,{bigint:true});
    if(!s.isFile()||realpathSync(path)!==path||(s.mode&0o022n)||![0n,BigInt(process.getuid!())].includes(s.uid))throw fail();
    return [s.dev,s.ino,s.size,s.ctimeNs].join('.');
}
function pin(path:string,sha?:string){
    const before=fingerprint(path);
    const digest=createHash('sha256'),buf=Buffer.alloc(1<<20),fd=openSync(path,'r');
    try{for(let n;(n=readSync(fd,buf,0,buf.length,null))>0;)digest.update(buf.subarray(0,n));}
    finally{closeSync(fd);}
    const actual=digest.digest('hex');
    if(sha && actual!==sha || before!==fingerprint(path))throw fail();
    return {path,sha:actual,valid:()=>{try{return fingerprint(path)===before;}catch{return false;}}};
}

/** The approved runtime supplies both scripts. Never accept executables or paths from proposals. */
export function installedFinishing(runtime:string,bin?:string,depth?:string,trialUsers?:string):Finishing {
    const users=studioUsers(trialUsers);
    const dir=resolve(runtime);
    const three=pin(join(dir,'studio3d.mjs'));
    const film=bin?[pin(join(dir,'studioshot.mjs')),pin(resolve(bin,'ffmpeg'),releases.ffmpeg),pin(resolve(bin,'ffprobe'),releases.ffprobe)]:[];
    if(bin&&depth)for(const [name,sha] of Object.entries(depthFiles))film.push(pin(resolve(depth,name),sha));
    const media=(type:StudioType)=>shotType(type)?film:[three];
    const registry:Registry=()=>studioTypes.flatMap(type=>{
        const parts=media(type);
        if(!parts.length||!parts.every(p=>p.valid()))return [];
        const rev=hash(JSON.stringify(parts.map(p=>p.sha)));
        return [{id:studioId(type),...(shotType(type)&&depth&&{autoDepth:true}),types:[type],name:names[type],source:'YED1Z Studio',node:'Studio CPU',
            license:'Project and source rights apply',vram_mb:0,procedural:true,revision:rev,code_commit:parts[0].sha}];
    });
    const worker:Worker=async(payload,signal,progress)=>{
        const type=payload.type;
        if(!studioType(type)||payload.modelId!==studioId(type))throw fail();
        const parts=media(type);
        if(!parts.length||!parts.every(p=>p.valid()))throw fail();
        const dir=await mkdtemp(join(tmpdir(),'studio-work-'));
        try{
            const info=await statfs(dir);
            assert(info.bavail*info.bsize>=2**30,503,'STUDIO_DISK','Spazio temporaneo insufficiente.');
            const input=join(dir,'in'),output=join(dir,'out');
            await Promise.all([input,output].map(p=>mkdir(p,{mode:0o700})));
            const request=await jobRequest(input,type,payload);
            await writeFile(join(input,'request.json'),JSON.stringify(request),{flag:'wx',mode:0o600});
            progress(12);
            const manifest=await sandbox(parts.map(p=>p.path),input,output,signal);
            signal.throwIfAborted();progress(88);
            if(!parts.every(p=>p.valid()))throw fail();
            return await verifiedResult(type,payload,manifest,join(output,'result'));
        }finally{await rm(dir,{recursive:true,force:true});}
    };
    return {registry,worker,users};
}
async function jobRequest(input:string,type:StudioType,payload:WorkerPayload){
    const {prompt:_,...controls}=payload.params;
    const r:Record<string,unknown>={version:1,task:taskOf[type],...(shotType(type)?{...controls,maxBytes:64*MiB}:{height:controls.actorHeight,triangleBudget:controls.triangleBudget})};
    for(const [i,file] of payload.inputs.entries()){
        const role=payload.roles?.[i]??'source';
        if(!['source','character','motion','depth','mask','overlay','material','cut'].includes(role))throw fail();
        const ext=extname(file.name).toLowerCase();
        if(!['.png','.jpg','.jpeg','.glb','.mp4','.npz'].includes(ext))throw fail();
        const name='input'+i+ext;
        await writeFile(join(input,name),Buffer.from(file.base64,'base64'),{flag:'wx',mode:0o600});
        if(role==='cut'){
            const cut=payload.cuts?.[i];
            if(!cut)throw fail();
            (r.cuts??=[] as unknown[]);
            (r.cuts as unknown[]).push({...cut,source:name});
        }else r[role]=name;
    }
    return r;
}
function sandbox(paths:string[],input:string,output:string,signal:AbortSignal){
    signal.throwIfAborted();
    const [script,encoder,probe]=paths;
    const assets=paths.slice(3).flatMap((path,i)=>['--ro-bind',path,'/depth/'+Object.keys(depthFiles)[i]]);
    const args=['-n','15','/usr/bin/prlimit','--cpu=420:430','--fsize=201326592','--nofile=256','--core=0','--',
        '/usr/bin/bwrap','--unshare-all','--new-session','--die-with-parent','--clearenv','--cap-drop','ALL',
        '--ro-bind','/usr/lib','/usr/lib','--symlink','usr/lib','/lib','--ro-bind','/usr/lib64','/usr/lib64','--symlink','usr/lib64','/lib64',
        '--ro-bind','/etc/ld.so.cache','/etc/ld.so.cache','--dev','/dev','--proc','/proc','--size',String(384*MiB),'--tmpfs','/tmp',
        '--ro-bind',process.execPath,'/tools/node','--ro-bind',script,'/tools/task.mjs',
        ...encoder?['--ro-bind',encoder,'/tools/ffmpeg','--ro-bind',probe,'/tools/ffprobe','--setenv','YED1Z_SHOT_BIN','/tools']:[],
        ...assets,...assets.length?['--setenv','YED1Z_SHOT_DEPTH_DIR','/depth']:[],
        '--ro-bind',input,'/input','--bind',output,'/output','--setenv','LANG','C.UTF-8','--setenv','HOME','/tmp',
        '--setenv','PATH','/tools','--chdir','/tmp','/tools/node','--max-old-space-size=512','/tools/task.mjs',
        '--request','/input/request.json','--output','/output/result'];
    return new Promise<Record<string,unknown>>((resolve,reject)=>{
        const child=spawn('/usr/bin/nice',args,{env:{},stdio:['ignore','pipe','ignore']});
        let data='',excess=false;
        const stop=()=>{child.kill('SIGKILL');};
        const timer=setTimeout(stop,480000);
        signal.addEventListener('abort',stop,{once:true});
        child.stdout.setEncoding('utf8');
        child.stdout.on('data',(s:string)=>{if(data.length+s.length>512*1024){excess=true;stop();}else data+=s;});
        child.on('error',()=>{excess=true;});
        child.on('close',code=>{
            clearTimeout(timer);
            signal.removeEventListener('abort',stop);
            if(signal.aborted)return reject(signal.reason);
            try{if(code!==0||excess)throw fail();resolve(object(JSON.parse(data)));}
            catch{reject(fail());}
        });
    });
}

async function verifiedResult(type:StudioType,payload:WorkerPayload,result:Record<string,unknown>,out:string){
    if(result.version!==1||result.task!==taskOf[type]||!Array.isArray(result.files)||result.files.length>32||
        !(await lstat(out)).isDirectory())throw fail();
    const report=object(result.report);
    const wanted=primary[type];
    const extra=type==='scene.game'||type==='scene.unreal'?['asset.glb','character.glb']:shotType(type)?
        ['contact.png',...(payload.params.master?['master.zip']:[])]:[];
    const outputs=[];
    let total=0;
    for(const name of [wanted,...extra]){
        const entries=result.files.filter(f=>f?.path===name);
        if(entries.length!==1)throw fail();
        const item=entries[0],file=join(out,name);
        const info=await lstat(file);
        if(!info.isFile()||info.nlink!==1||info.size!==item.bytes||!info.size||(total+=info.size)>64*MiB)throw fail();
        const bytes=await readFile(file);
        if(hash(bytes)!==item.sha256)throw fail();
        outputs.push({name,base64:bytes.toString('base64')});
    }
    if(shotType(type)){
        if(report.width!==payload.width||report.height!==payload.height||report.fps!==24||report.frames!==payload.params.frames)throw fail();
    }else{
        const positive=(n:unknown)=>Number.isSafeInteger(n)&&Number(n)>0;
        if(!positive(report.triangles)||(type==='character.animate'||type==='scene.game'||type==='scene.unreal')&&(!positive(report.bones)||!positive(report.animations)))throw fail();
    }
    return {outputs,metrics:{triangles:report.triangles,bones:report.bones,animations:report.animations,frames:report.frames,fps:report.fps},
        host:{gpu:'CPU',driver:'Isolated Studio worker',cuda:null}};
}
