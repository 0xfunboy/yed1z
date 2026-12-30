import {constants} from 'node:fs';
import {open,mkdir,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {ensure,type Clip,type Part} from './types.ts';
import {gauge,keeper,prepare} from './model.ts';
import {readScene} from './read.ts';
import {encodeScene} from './write.ts';
import {fitRig} from './rig.ts';
import {readSoma} from './soma.ts';
import {simplify} from './simplify.ts';
import {unrealZip} from './unreal/index.ts';
import {bundleGame} from './game.ts';
import {material} from '../studioshot/material.ts';

type Task='inspect'|'asset'|'character'|'game'|'unreal';
interface Request {
    version:1; task:Task; source?:string; character?:string; motion?:string; height?:number; material?:string; triangleBudget?:number;
}
const digest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
const MiB=1024**2;

async function regular(path:string,max:number) {
    const fd=await open(path,constants.O_RDONLY|constants.O_NONBLOCK|constants.O_NOFOLLOW);
    try {
        const first=await fd.stat({bigint:true});
        ensure(first.isFile()&&first.nlink===1n&&first.size>0n&&first.size<=BigInt(max),'Expected a bounded private file');
        const result=Buffer.alloc(Number(first.size));
        let end=0;
        while(end<result.length){
            const r=await fd.read(result,end,result.length-end,end);
            ensure(r.bytesRead,'Input changed while reading');
            end+=r.bytesRead;
        }
        const again=await fd.stat({bigint:true});
        ensure(first.ctimeNs===again.ctimeNs&&first.size===again.size,'Input changed while reading');
        return result;
    }finally{await fd.close();}
}
function request(bytes:Buffer):Request {
    const a=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    ensure(a?.version===1&&typeof a.task==='string'&&['inspect','asset','character','game','unreal'].includes(a.task),'Invalid Studio 3D task');
    const keys=['version','task','source'];
    if(a.task!=='inspect')keys.push('material','triangleBudget');
    const scene=a.task==='game'||a.task==='unreal';
    if(scene)keys.push('character');
    if(a.task==='character'||scene)keys.push('motion','height');
    ensure(Object.keys(a).every(k=>keys.includes(k)),'Unsupported task parameter');
    ensure(a.task!=='inspect'||a.source!==undefined,'Inspection requires an input GLB');
    for(const key of ['source','character','motion','material']){
        const value=a[key];
        const suffix=key==='material'?/\.png$/i:key==='motion'?/\.(glb|npz)$/i:/\.glb$/i;
        ensure(value===undefined||typeof value==='string'&&/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,88}\.[a-z]{3}$/i.test(value)&&
            !value.includes('..')&&suffix.test(value),'Expected a staged GLB, material PNG or motion NPZ basename');
    }
    ensure(a.height===undefined||Number.isFinite(a.height)&&a.height>=1.4&&a.height<=2.1,'Height must be between 1.4 and 2.1 metres');
    ensure(a.triangleBudget===undefined||Number.isSafeInteger(a.triangleBudget)&&a.triangleBudget>=512&&
        a.triangleBudget<=(scene?24000:300000),'Invalid triangle budget');
    return a;
}
function coat(parts:Part[],maps?:ReturnType<typeof material>){
    if(maps)for(const p of parts){
        p.surface={...p.surface,metallic:0,roughness:1,png:maps.albedo,orm:maps.orm,normal:maps.normal,ao:maps.orm};
    }
    return parts;
}
function character(parts:Part[]|undefined,height:number,clips?:Clip[],maps?:ReturnType<typeof material>,limit=300000){
    return encodeScene({parts:coat(simplify(prepare(parts??keeper(),false,height),limit),maps),rig:fitRig(height,clips)},!parts&&!maps);
}

/** The caller owns authorization, locking and an isolated, private per-job directory. */
export async function runStudio3d(requestPath:string,outputPath:string) {
    const input=resolve(requestPath),folder=dirname(input),out=resolve(outputPath);
    ensure(await realpath(folder)===folder&&await realpath(dirname(out))===dirname(out),'The job root must be canonical');
    const bytes=await regular(input,16384),req=request(bytes);
    const sources:Record<string,string>={};
    const outputs=new Map<string,Buffer>();
    async function load(key:'source'|'character'|'motion'|'material'){
        const file=req[key];
        if(!file)return;
        const b=await regular(join(folder,file),16*MiB);
        sources[key]=digest(b);
        return b;
    }
    const sourceFile=await load('source');
    const source=sourceFile&&readScene(sourceFile);
    const task=req.task,scene=task==='game'||task==='unreal';
    const swatch=await load('material');
    const maps=swatch&&material(swatch);
    const height=req.height??1.814;
    const motion=await load('motion');
    const soma=req.motion?.toLowerCase().endsWith('.npz');
    const clips=motion&&(soma?readSoma(motion,fitRig(height).bones):readScene(motion,true).clips);
    const actorFile=await load('character');
    // Keep authored clothing and equipment anchors when chaining our own templates.
    const actorBytes=task==='character'?sourceFile:actorFile;
    const original=actorBytes?.equals(character(undefined,height));
    const actor=original?undefined:task==='character'?source:actorFile&&readScene(actorFile);
    // Keep additional motion tracks across a Studio character → Unreal handoff.
    // Always re-encode geometry. Never forward uploaded GLB metadata to native tools.
    const extra=task==='unreal'&&actor&&actor.clips.length>4&&
        ['Idle','Walk','Turn','Reach'].every((name,i)=>actor.clips[i]?.name===name)?actor.clips.slice(4):undefined;
    const animation=clips??extra;
    const limit=req.triangleBudget??(scene?24000:300000);
    const propLimit=scene?Math.max(Math.floor(limit/2),limit-(actor?.report.triangles??3428)):limit;
    const actorLimit=scene?Math.max(limit-Math.floor(limit/2),limit-(source?.report.triangles??2224)):limit;
    let body:Buffer|undefined,asset:Buffer|undefined;
    if(task==='asset'||scene) {
        asset=encodeScene({parts:coat(simplify(prepare(source?.parts??gauge(),true),propLimit),maps)},!source&&!maps);
        outputs.set('asset.glb',asset);
    }
    if(task==='character'||scene){
        body=character(actor?.parts,height,animation,task==='character'?maps:undefined,actorLimit);
        outputs.set('character.glb',body);
    }
    const bodyInfo=body?readScene(body).report:undefined,assetInfo=asset?readScene(asset).report:undefined;
    if(scene&&body&&asset){
        ensure(bodyInfo!.triangles+assetInfo!.triangles<=limit&&body.length+asset.length<=8*MiB,'Optimize meshes for the interactive preview first');
        if(task==='unreal')outputs.set('unreal.zip',unrealZip(asset,body));
        else {
            const game=bundleGame(body,asset);
            outputs.set('game.zip',game.zip);
            outputs.set('index.html',game.html);
        }
    }
    const primary=bodyInfo??assetInfo??source?.report;
    ensure(primary,'Empty delivery');
    const report={...primary,task,sourceHashes:sources,requestSha256:digest(bytes),
        ...(task!=='inspect'&&{triangleBudget:limit}),
        ...(maps&&{material:{width:maps.width,height:maps.height,target:task==='character'?'character':'asset'}}),
        ...(bodyInfo&&{rig:'A-pose',authoredClips:['Idle','Walk','Turn','Reach'],retargeted:animation?.length??0,
            ...(motion&&{motionFormat:soma?'SOMA77':'GLB'}),
            binding:actor?'normalized-segment-fit':'authored-keeper'}),
        ...(scene&&{prop:assetInfo}),
        ...(task==='unreal'&&{engine:'5.8',delivery:'source',nativeValidation:'pending'}),
        ...(source&&task!=='inspect'&&{input:source.report}),
        reviewRequired:true};
    outputs.set('report.json',Buffer.from(JSON.stringify(report,null,2)+'\n'));
    ensure([...outputs.values()].reduce((s,x)=>s+x.length,0)<=64*MiB,'Delivery exceeds the job limit');
    await mkdir(out,{mode:0o700});
    try{
        const files=[];
        for(const [path,b] of outputs){
            const dest=join(out,path);
            await writeFile(dest,b,{flag:'wx',mode:0o600});
            const sha256=digest(b);
            ensure(digest(await readFile(dest))===sha256,'Write verification failed');
            files.push({path,bytes:b.length,sha256});
        }
        return {version:1,task,files,report};
    }catch(error){await rm(out,{recursive:true,force:true});throw error;}
}
