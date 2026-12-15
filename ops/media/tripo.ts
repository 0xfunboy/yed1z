import {execFileSync,spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {lstat,mkdir,readFile} from 'node:fs/promises';
import {release} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import type {WorkerPayload} from '../../src/media/worker.ts';
import {tripoAtlas,tripoMesh} from './tripo-geometry.ts';
import {tripoForeground} from './tripo-input.ts';
import inventory from './tripo-weights.json' with {type:'json'};

const root=join(import.meta.dirname,'tripo');
const source=join(root,'source');
const commit='107cefdc244c39106fa830359024f6a2f1c78871';

async function checkInstallation(signal:AbortSignal) {
    const git=(...args:string[])=>execFileSync('/usr/bin/git',['-C',source,...args],{encoding:'utf8'}).trim();
    if (git('rev-parse','HEAD')!==commit || git('status','--porcelain','--untracked-files=no'))
        throw Error('TripoSR revision mismatch');
    for (const weight of inventory.triposr) {
        signal.throwIfAborted();
        let parent=join(root,'weights');
        if (weight.file==='config.json') {
            const repo=join(root,'hf/hub/models--facebook--dino-vitb16');
            if (await readFile(join(repo,'refs/main'),'utf8')!==weight.revision) throw Error('DINO revision mismatch');
            parent=join(repo,'snapshots',weight.revision);
        }
        const path=join(parent,weight.file),stat=await lstat(path);
        if (!stat.isFile() || stat.size!==weight.bytes) throw Error('TripoSR file mismatch');
        const digest=createHash('sha256');
        for await (const chunk of createReadStream(path,{signal,highWaterMark:1024**2})) digest.update(chunk);
        if (digest.digest('hex')!==weight.sha256) throw Error('TripoSR digest mismatch');
    }
}

async function prepareInput(bytes:Buffer,dir:string) {
    if (bytes.length>64*1024**2) throw Error('Oversized image');
    const image=sharp(bytes,{limitInputPixels:32_000_000,failOn:'error'});
    const meta=await image.metadata();
    if (!['png','jpeg','webp'].includes(meta.format) || (meta.pages??1)!==1) throw Error('Expected one still image');
    // Match the upstream default foreground ratio on a neutral RGB canvas
    // without starting a background-removal model or fetching extra weights.
    const {data,info}=await image.clone().rotate().resize(1024,1024,{fit:'inside',withoutEnlargement:true})
        .toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject:true});
    const bounds=tripoForeground(data,info.width,info.height);
    const background={r:127,g:127,b:127};
    const framed=bounds ? sharp(data,{raw:info}).extract(bounds) : image.rotate();
    const size=bounds ? Math.round(512*0.85) : 512;
    framed.flatten({background}).resize(size,size,{fit:'contain',background});
    if (bounds) {
        const padding=Math.floor((512-size)/2);
        framed.extend({top:padding,left:padding,right:512-size-padding,bottom:512-size-padding,background});
    }
    await framed.toColourspace('srgb').png().toFile(join(dir,'input.png'));
    // run.py does not create its numbered subdirectory with --no-remove-bg.
    await mkdir(join(dir,'0'));
}

async function reconstruct(dir:string,resolution:number,signal:AbortSignal,progress:(value:number)=>void) {
    signal.throwIfAborted();
    const child=spawn('/usr/bin/setpriv',['--pdeathsig','KILL','--',join(root,'venv/bin/python'),'-u','-B','run.py',
        join(dir,'input.png'),'--device','cpu','--no-remove-bg','--pretrained-model-name-or-path',join(root,'weights'),
        '--model-save-format','glb','--output-dir',dir,'--mc-resolution',String(resolution),'--chunk-size','8192'],
        {cwd:source,stdio:['ignore','pipe','pipe'],env:{
            PATH:'/usr/bin:/bin',LANG:'C.UTF-8',HOME:dir,TMPDIR:dir,XDG_CACHE_HOME:dir,
            CUDA_VISIBLE_DEVICES:'',HIP_VISIBLE_DEVICES:'',ROCR_VISIBLE_DEVICES:'',
            HF_HOME:join(root,'hf'),HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',HF_HUB_DISABLE_TELEMETRY:'1',
            PYTHONNOUSERSITE:'1',PYTHONHASHSEED:'0',TORCH_FORCE_WEIGHTS_ONLY_LOAD:'1',
            OMP_NUM_THREADS:'8',MKL_NUM_THREADS:'8',OPENBLAS_NUM_THREADS:'1',NUMBA_NUM_THREADS:'2'
        }});
    const stop=()=>{child.kill('SIGKILL');};
    signal.addEventListener('abort',stop,{once:true});
    function log(chunk:Buffer) {
        const line=chunk.toString();
        if (process.env.YED1Z_MEDIA_DIAG==='1') process.stderr.write(line);
        if (line.includes('Initializing model ...')) progress(20);
        if (line.includes('Running model ...')) progress(35);
        if (line.includes('Extracting mesh ...')) progress(65);
        if (line.includes('Exporting mesh ...')) progress(85);
    }
    child.stdout.on('data',log);
    child.stderr.on('data',log);
    try {
        const status=await new Promise<number|null>((resolve,reject)=>{
            child.once('error',reject);
            child.once('close',resolve);
        });
        signal.throwIfAborted();
        if (status!==0) throw Error('TripoSR reconstruction failed');
    } finally { signal.removeEventListener('abort',stop); }
}

/** Single-image reconstruction on the private CPU runtime. The feed-forward
 * model does not condition on text or a seed. The polygon target controls
 * marching-cubes resolution and is approximate, not a decimation limit. */
export async function makeTripo(request:WorkerPayload,signal:AbortSignal,dir:string) {
    signal.throwIfAborted();
    if (request.type!=='mesh.from_image'||request.modelId!=='triposr'||request.inputs.length!==1)
        throw Error('Expected one TripoSR input');
    const target=request.params.target_polygons??24000;
    if (!Number.isSafeInteger(target) || target<100 || target>1_000_000) throw Error('Invalid triangle target');
    const resolution=Math.max(32,Math.min(192,Math.round(Math.sqrt(target/2))));
    const progress=(value:number)=>{
        if(!signal.aborted) process.stdout.write(JSON.stringify({progress:value})+'\n');
    };
    await prepareInput(Buffer.from(request.inputs[0].base64,'base64'),dir);
    progress(6);
    await checkInstallation(signal);
    progress(12);
    await reconstruct(dir,resolution,signal,progress);
    const path=join(dir,'0/mesh.glb'),stat=await lstat(path);
    if (!stat.isFile() || stat.size>64*1024**2) throw Error('Invalid TripoSR mesh');
    signal.throwIfAborted();
    const {mesh,rgb,size}=tripoAtlas(await readFile(path));
    progress(92);
    const png=await sharp(rgb,{raw:{width:size,height:size,channels:3}}).png().toBuffer();
    signal.throwIfAborted();
    const {bytes,triangles}=tripoMesh(mesh,png,resolution);
    return {outputs:[{name:'mesh.glb',base64:bytes.toString('base64')}],metrics:{peak_vram_mb:null,triangles},
        host:{gpu:'CPU',driver:'Linux '+release(),cuda:null}};
}
