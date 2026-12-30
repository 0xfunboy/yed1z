import {link, lstat, mkdir, unlink, writeFile} from 'node:fs/promises';
import {basename, dirname, join, resolve} from 'node:path';
import {bounded, canonical, windowsDrivePath, verifyImport, checkPlaytest, checkTests, digest, verifyStaged, MiB, packageProof, proof} from './evidence.ts';
import {engineIdentity, inspectEngine, inspectLimits, runIsolated, wallTimeMs} from './linux.ts';
import {frameProof} from './render.ts';
import {commands, game, OperatorError, parse, requireBuild, type Stage} from './plan.ts';

const create = (path:string, content:Buffer|string)=>writeFile(path,content,{flag:'wx',mode:0o600});
const folder = (path:string)=>mkdir(path,{mode:0o700});
async function fresh(path:string) {
    await lstat(path).then(()=>{throw new OperatorError('An output already exists. Choose a fresh directory.');},
        e=>requireBuild(e.code==='ENOENT','Cannot confirm output location'));
}

async function newDirectory(output:string) {
    const parent=dirname(output);
    requireBuild((process.platform!=="win32" || windowsDrivePath(output)) && await canonical(parent) && /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(basename(output)) &&
        !output.endsWith('.'),'Use a simple new directory within a canonical private folder');
    const info=await lstat(parent);
    requireBuild(info.isDirectory() && (process.platform==='win32' ||
        info.uid===process.getuid?.() && !(info.mode&0o077)),'Use a private parent directory owned by the operator');
    await fresh(output);
    await folder(output);
    requireBuild(await canonical(output),'Unexpected output alias');
}

async function stageFiles(project:string, files:Map<string,Buffer>) {
    for(const [name,data] of files) {
        const path=join(project,name);
        await mkdir(dirname(path),{recursive:true,mode:0o700});
        await create(path,data);
    }
    await verifyStaged(project,files);
}

async function confirm(stage:Stage,root:string, files:Map<string,Buffer>,engine:string,archiveSha256:string) {
    const work=join(root,'work');
    switch(stage) {
        case 'compile': return {modules:await Promise.all([
            proof(work,'Project/Binaries/Linux/libUnrealEditor-'+game+'.so','elf'),
            proof(work,'Project/Plugins/Yed1zStudio/Binaries/Linux/libUnrealEditor-Yed1zStudio.so','elf')
        ])};
        case 'import': return verifyImport(join(work,'Project'),files,archiveSha256,engine);
        case 'automation': return checkTests(await bounded(join(work,'Tests/index.json'),8*MiB));
        case 'package': return packageProof(work);
        case 'playtest': return checkPlaytest((await bounded(join(root,'playtest.log'),32*MiB)).toString());
        case 'render': return frameProof(work);
    }
}

export async function operate(argv:string[], signal:AbortSignal=new AbortController().signal) {
    const request=parse(argv);
    if(request.mode==='run')signal=AbortSignal.any([signal,AbortSignal.timeout(wallTimeMs)]);
    signal.throwIfAborted();
    if(request.mode==='check') {
        const host=await inspectEngine(request.engine,request.render);
        return {status:'tools-present',version:host.version,versionSha256:host.versionSha256,tools:host.tools,executed:false};
    }
    if(request.mode==='plan' && !request.archive)
        return {status:'planned',executed:false,steps:commands(request.render)};
    const bytes=await bounded(resolve(request.archive!),16*MiB);
    const archiveSha256=digest(bytes);
    requireBuild(request.mode==='plan' || archiveSha256===request.approve,'ZIP digest does not match the authorized revision');
    const {verifyUnrealZip}=await import('../studio3d/unreal/index.ts');
    let files:Map<string,Buffer>;
    try {files=verifyUnrealZip(bytes);}
    catch {throw new OperatorError('Invalid or incompatible Unreal source archive');}
    const source={archiveSha256,entries:files.size};
    if(request.mode==='plan') return {status:'source-verified',...source,executed:false,steps:commands(request.render)};
    if(request.mode==='verify-import'){
        const identity=await engineIdentity(resolve(request.engine));
        const receipt=await verifyImport(resolve(request.project),files,archiveSha256,identity.version);
        return {...receipt,status:'import-verified',platform:process.platform,executed:false,
            engineVersionSha256:identity.versionSha256,tools:identity.tools};
    }
    const output=resolve(request.output);
    signal.throwIfAborted();
    if(request.mode==='extract') {
        await newDirectory(output);
        await stageFiles(output,files);
        return {status:'source-staged',...source,executed:false};
    }
    const host=await inspectEngine(request.engine,request.render);
    const limits=await inspectLimits(dirname(output));
    signal.throwIfAborted();
    const work=join(output,'work'), scratch=join(output,'private');
    await newDirectory(output);
    await folder(work);
    await folder(scratch);
    await folder(join(scratch,'home'));
    await folder(join(scratch,'home/runtime'));
    await create(join(scratch,'passwd'),'studio:x:'+process.getuid!()+':'+process.getgid!()+':Studio:/home/studio:/bin/sh\n');
    await create(join(scratch,'group'),'studio:x:'+process.getgid!()+':\n');
    await stageFiles(join(work,'Project'),files);
    const steps=[];
    let importBinding='';
    let packageDigest='';
    const fingerprint=(value:unknown)=>digest(Buffer.from(JSON.stringify(value)));
    for(const step of commands(request.render)) {
        signal.throwIfAborted();
        await verifyStaged(join(work,'Project'),files);
        const start=performance.now();
        const expected={compile:'Project/Binaries',import:'Project/Saved/Yed1z/Import.json',
            automation:'Tests',package:'Package',render:'Project/Saved/Yed1z/Frames'};
        if(step.stage!=='playtest') await fresh(join(work,expected[step.stage]));
        await runIsolated(host,output,step,signal);
        signal.throwIfAborted();
        const evidence=await confirm(step.stage,output,files,host.version,archiveSha256);
        if(step.stage==='import')importBinding=fingerprint(evidence);
        if(step.stage==='package')packageDigest=fingerprint(evidence);
        signal.throwIfAborted();
        const record={stage:step.stage,elapsedMs:Math.round(performance.now()-start),...evidence};
        await create(join(output,step.stage+'.json'),JSON.stringify(record,null,2)+'\n');
        steps.push(record);
    }
    signal.throwIfAborted();
    requireBuild(importBinding===fingerprint(await verifyImport(join(work,'Project'),files,archiveSha256,host.version)),
        'Imported artifacts changed after verification');
    requireBuild(packageDigest===fingerprint(await packageProof(work)),'Packaged artifacts changed during the playtest');
    const finalHost=await inspectEngine(request.engine,request.render);
    requireBuild(fingerprint(host)===fingerprint(finalHost),'Engine or build tools changed during execution');
    signal.throwIfAborted();
    const result={version:2,status:'package-tested',...source,engine:host.version,engineVersionSha256:host.versionSha256,
        tools:host.tools,limits,operatorNode:process.version,
        platform:'Linux',configuration:'Development',render:request.render?'verified':'omitted',steps};
    const partial=join(output,'receipt.json.partial');
    await create(partial,JSON.stringify(result,null,2)+'\n');
    signal.throwIfAborted();
    await link(partial,join(output,'receipt.json'));
    await unlink(partial);
    return result;
}

if(import.meta.main) {
    process.umask(0o077);
    const stop=new AbortController();
    for(const event of ['SIGINT','SIGTERM'] as const) process.once(event,()=>stop.abort());
    operate(process.argv.slice(2),stop.signal).then(result=>console.log(JSON.stringify(result)),error=>{
        console.error(error instanceof OperatorError ? error.message :
            'Unreal operation failed. Check source, protected installation, private output and stage evidence.');
        process.exitCode=1;
    });
}
