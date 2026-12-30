import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {lstat, open, readdir, realpath} from 'node:fs/promises';
import {join, dirname} from 'node:path';
import {binary, game, map, sequence, preset, tests, requireBuild} from './plan.ts';

export const MiB = 1024**2;
export const digest = (bytes:Buffer) => createHash('sha256').update(bytes).digest('hex');


// Validate the drive path before touching storage. Reject namespace, UNC, ADS and device aliases.
export function windowsDrivePath(path:string) {
    return /^[A-Za-z]:\\/.test(path) && path.slice(3).split('\\').every(part=>
        part && !/[:*?"<>|/\u0000-\u001f]|[. ]$/u.test(part) &&
        !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part));
}

export async function canonical(path:string) {
    if(process.platform==='win32') {
        requireBuild(windowsDrivePath(path),'Require a local drive path with ordinary filenames');
        for(let item=path;item!==dirname(item);item=dirname(item))
            requireBuild(!(await lstat(item)).isSymbolicLink(),'Unexpected file alias');
        return (await realpath(path)).toLowerCase()===path.toLowerCase();
    }
    return await realpath(path)===path;
}

export async function bounded(path:string, limit:number) {
    requireBuild(await canonical(path),'Unexpected file alias');
    const fd = await open(path, constants.O_RDONLY|constants.O_NONBLOCK|constants.O_NOFOLLOW);
    try {
        const a = await fd.stat({bigint:true});
        requireBuild(a.isFile() && a.nlink===1n && a.size>0n && a.size<=BigInt(limit),'Unsafe or oversized build input or result');
        const result=Buffer.alloc(Number(a.size));
        for (let position=0; position<result.length;) {
            const {bytesRead} = await fd.read(result,position,result.length-position,position);
            requireBuild(bytesRead>0,'Truncated file');
            position+=bytesRead;
        }
        const b = await fd.stat({bigint:true});
        requireBuild(a.size===b.size && a.ctimeNs===b.ctimeNs && b.nlink===1n,'File changed during verification');
        return result;
    } finally { await fd.close(); }
}

export async function proof(root:string, file:string, kind:'elf'|'asset'|'other'='other') {
    requireBuild(file.split('/').every(part=>/^[a-zA-Z0-9_+-][a-zA-Z0-9._+-]*$/.test(part)&&!part.endsWith('.')),
        'Invalid output path');
    const path=join(root,file);
    requireBuild(await canonical(path),'Unexpected result alias');
    const fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try{
        const stat=await fd.stat({bigint:true});
        requireBuild(stat.isFile() && stat.nlink===1n && stat.size>64n && stat.size<=BigInt(16*1024*MiB),'Unexpected output');
        const header=Buffer.alloc(64);
        requireBuild((await fd.read(header,0,64,0)).bytesRead===64,'Missing header');
        if (kind==='elf') requireBuild(stat.size>4096 && header.subarray(0,6).toString('hex')==='7f454c460201'
            && header.readUInt16LE(18)===62 && [2,3].includes(header.readUInt16LE(16)), 'Expected Linux x64 ELF output');
        if (kind==='asset') requireBuild(header.readUInt32LE(0)===0x9e2a83c1,'Expected an Unreal asset package');
        const sha=createHash('sha256');
        for await(const part of fd.createReadStream({start:0,end:Number(stat.size)-1,autoClose:false})) sha.update(part);
        const end=await fd.stat({bigint:true});
        requireBuild(end.size===stat.size && end.ctimeNs===stat.ctimeNs && end.nlink===1n,'Result changed during verification');
        return {file,size:Number(stat.size),sha256:sha.digest('hex'),executable:!!(stat.mode & 0o111n)};
    }finally{await fd.close();}
}
export function checkImport(bytes:Buffer, sources:Map<string,Buffer>, engine:string) {
    const data=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));
    const matches=(name:string, actual:unknown)=>typeof actual==='string' &&
        createHash('sha1').update(sources.get('SourceArt/'+name+'.glb')!).digest('hex')===actual.toLowerCase();
    const counts=[data.staticMeshes,data.skeletalMeshes,data.materials];
    requireBuild(data.version===1 && data.success===true && typeof data.engine==='string' &&
        data.engine.split(/[-+]/,1)[0]===engine && data.map===map && data.sequence===sequence &&
        data.moviePreset===preset && data.blueprint==='/Game/Yed1z/Blueprints/BP_Harbor' &&
        counts.every(n=>Number.isSafeInteger(n) && n>0) && data.cameraCuts===1 && data.fps===30 && data.frames===90 &&
        matches('asset',data.assetSha1) && matches('character',data.characterSha1),'Import receipt does not match the project');
    const clips:string[]=JSON.parse(sources.get('Yed1zStudio.json')!.toString()).art.character.animations;
    requireBuild(Number.isSafeInteger(data.bones) && data.bones>=21 && Array.isArray(data.animations) &&
        clips.length===data.animations.length && clips.every((clip,i)=>typeof data.animations[i]==='string' &&
        data.animations[i].toLowerCase().endsWith(clip.toLowerCase())),'Missing imported skeleton or animation');
    const packages:string[]=data.packages;
    requireBuild(Array.isArray(packages) && packages.length<=1024 && new Set(packages).size===packages.length &&
        packages.every(name=>typeof name==='string' && /^\/Game\/Yed1z(?:\/[a-zA-Z0-9_-]+)+$/.test(name)) &&
        [sequence,preset,data.blueprint,'/Game/Yed1z/Generated/M_Harbor'].every(name=>packages.includes(name)) &&
        ['Interchange','InterchangeAssets','MovieRenderPipeline'].every(name=>data.enabledPlugins?.[name]===true),
        'Missing or invalid asset package or plugin');
    return {receiptSha256:digest(bytes),staticMeshes:counts[0],skeletalMeshes:counts[1],materials:counts[2],bones:data.bones,clips,packages};
}

// Recompute every staged file from the authorized revision. This also covers
// the native build rules, plugin and project descriptor outside SourceArt.
export async function verifyStaged(project:string, files:Map<string,Buffer>){
    let latest=0n;
    for(const [name,expected] of files){
        const path=join(project,name);
        requireBuild((await bounded(path,16*MiB)).equals(expected),'Staged source differs from approved ZIP');
        const {mtimeNs}=await lstat(path,{bigint:true});
        if(mtimeNs>latest)latest=mtimeNs;
    }
    return latest;
}

// Preserve the editor's v1 correlation fields for existing Studio archives.
// The v2 operator receipt binds the approved archive and staged GLBs by SHA-256.
export async function verifyImport(project:string, files:Map<string,Buffer>, archiveSha256:string, engine:string){
    const latest=await verifyStaged(project,files);
    const path=join(project,'Saved/Yed1z/Import.json');
    await lstat(path+'.partial').then(()=>requireBuild(false,'Incomplete import receipt'),error=>{
        requireBuild(error.code==='ENOENT','Cannot confirm import completion');
    });
    const data=await bounded(path,MiB);
    requireBuild((await lstat(path,{bigint:true})).mtimeNs>=latest,'Stale import receipt');
    const receipt=checkImport(data,files,engine);
    const assets=[await proof(project,'Content/Yed1z/Maps/Harbor.umap','asset')];
    for(const name of receipt.packages)
        assets.push(await proof(project,'Content/'+name.slice('/Game/'.length)+'.uasset','asset'));
    const binding={archiveSha256,assetSha256:digest(files.get('SourceArt/asset.glb')!),
        characterSha256:digest(files.get('SourceArt/character.glb')!),engine,...receipt,assets};
    return {version:2,...binding,bindingSha256:digest(Buffer.from(JSON.stringify(binding)))};
}

export function checkTests(bytes:Buffer) {
    const data=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));
    requireBuild(Array.isArray(data.tests) && data.tests.length===tests.length && data.failed===0 &&
        [data.succeeded,data.succeededWithWarnings].every(n=>Number.isSafeInteger(n)&&n>=0) &&
        data.succeeded+data.succeededWithWarnings===tests.length && data.notRun===0 && data.inProcess===0 &&
        tests.every(name=>data.tests.some((t:Record<string,unknown>)=>
            t.fullTestPath===name && t.state==='Success' && t.errors===0)),'Missing or failed Harbor automation tests');
    return {tests:[...tests],warnings:data.succeededWithWarnings,reportSha256:digest(bytes)};
}

export async function packageProof(root:string) {
    const elf=await proof(root,binary,'elf');
    requireBuild(elf.executable,'Packaged game is not executable');
    const paks='Package/Linux/'+game+'/Content/Paks';
    const names=(await readdir(join(root,paks))).filter(n=>/^[\w.\-]+\.(pak|ucas|utoc)$/.test(n)).sort();
    requireBuild(names.length<=128 && names.some(n=>n.endsWith('.pak')),'No packaged game data');
    const containers=[];
    for (const n of names) containers.push(await proof(root,paks+'/'+n));
    return {elf,containers};
}

export function checkPlaytest(log:string) {
    const ready=log.indexOf('YED1Z_HARBOR_READY'), finished=log.indexOf('YED1Z_HARBOR_PLAYTEST_OK');
    requireBuild(ready>=0 && finished>ready && !/YED1Z_HARBOR_PLAYTEST_FAIL|Fatal error:/.test(log),'Packaged playtest did not complete');
    return {ready:true,completed:true};
}
