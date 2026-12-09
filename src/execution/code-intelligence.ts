import { readFile, stat } from 'node:fs/promises';
import { Worker } from 'node:worker_threads';
import { Workspace, relativePath, workspaceRoot, sha256 } from './workspace.ts';
import type { CodeQuery, SourceSnapshot } from './typescript-worker.ts';
import type { ExecutionRequest, ExecutionResult } from './types.ts';

const inSource=import.meta.url.endsWith('.ts');
const workerUrl=new URL(inSource?'./typescript-worker.ts':'./typescript-worker.cjs',import.meta.url);
const accepted=/\.(?:ts|tsx|cts|mts|js|jsx|mjs|cjs)$/iu;
let library:Promise<string>|undefined;
let active=0;

export async function queryTypeScript(args:Record<string,unknown>,request:Omit<ExecutionRequest,'operation'>,readRemote?: (file:string,signal:AbortSignal)=>Promise<Buffer>):Promise<ExecutionResult>{
    if(request.target.kind==='ssh' && !readRemote)throw new Error('Remote source reads require the SSH transport.');
    if(typeof args.path!=='string' || !accepted.test(args.path) || !['symbols','definition','references','diagnostics'].includes(String(args.mode)))throw new Error('Expected a TS/JS source and supported analysis.');
    const entry=relativePath(args.path);
    if(args.files!==undefined && (!Array.isArray(args.files) || args.files.length>23 || !args.files.every(f=>typeof f==='string' && accepted.test(f))))throw new Error('Supply up to 23 related TS/JS files.');
    const paths=[...new Set([entry,...((args.files as string[]|undefined)??[]).map(f=>relativePath(f))])].sort();
    if(paths.some(p=>p.split('/').some(s=>!s || s==='.') || /[\x00-\x1f\x7f]/u.test(p)))throw new Error('Non-canonical source path.');
    const mode=args.mode as CodeQuery['mode'];
    const query:CodeQuery={file:entry,mode};
    if(mode==='references'||mode==='definition'){
        if(!Number.isSafeInteger(args.line)||Number(args.line)<1||!Number.isSafeInteger(args.column)||Number(args.column)<1) throw new Error('Use one-based line and column numbers.');
        query.line=Number(args.line);query.column=Number(args.column);
    }
    if(active>=2)throw new Error('TypeScript analysis is busy. Try again after an active query finishes.');
    const signal=AbortSignal.any([request.signal,AbortSignal.timeout(readRemote ? 30000 : 6000)]),start=new Date().toISOString();
    active++;
    try{
        signal.throwIfAborted();await request.assertReadable?.();
        const workspace=readRemote ? undefined : new Workspace(await workspaceRoot(request.target.workspaceRoot,request.workspace),signal);
        const sources:SourceSnapshot[]=[];let bytes=0;
        for(const file of paths) {
            signal.throwIfAborted();await request.assertReadable?.();
            if(workspace && (await stat(await workspace.resolve(file))).size>256000)throw new Error('Each analysis source must fit within 256 KB.');
            const blob=readRemote ? await readRemote(file,signal) : await workspace!.readOutput(file);bytes+=blob.length;
            if(bytes>1000000 || blob.length>256000 || blob.includes(0))throw new Error('Analysis supports at most 1 MB of UTF-8 sources.');
            sources.push({path:file,text:new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(blob),sha256:sha256(blob)});
        }
        const libUrl=inSource?new URL('lib.es5.d.ts',import.meta.resolve('typescript')):new URL('./typescript-libs/lib.es5.d.ts',import.meta.url);
        const standardLibrary=await (library??=readFile(libUrl,'utf8'));
        signal.throwIfAborted();
        const worker=new Worker(workerUrl,{workerData:{query,sources,standardLibrary},env:{},execArgv:[],resourceLimits:{maxOldGenerationSizeMb:112,maxYoungGenerationSizeMb:16,stackSizeMb:3}});
        try{
            const data=await new Promise<unknown>((resolve,reject)=>{
                const abort=()=>reject(signal.reason);
                signal.addEventListener('abort',abort,{once:true});
                worker.once('exit',code=>{signal.removeEventListener('abort',abort);reject(new Error('Language service exited with status '+code));});
                worker.once('error',reject);
                worker.once('message',reply=>reply?.ok?resolve(reply.data):reject(new Error(String(reply?.message??'Language service failed.'))));
            });
            signal.throwIfAborted();await request.assertReadable?.();
            const output=JSON.stringify(data);
            return {ok:true,data,output,evidence:[{kind:'query_typescript',targetId:request.target.id,workspace:request.workspace??'.',startedAt:start,finishedAt:new Date().toISOString(),outputSha256:sha256(output)}]};
        } finally {await worker.terminate();}
    } finally {active--;}
}
