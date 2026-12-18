import { createHash } from 'node:crypto';
import { constants, type BigIntStats } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { ExecutionRequest, ExecutionResult, Operation } from './types.ts';
import { sha256, Workspace, workspaceRoot } from './workspace.ts';
import { workbenchProtectedPath } from './workbench-fs.ts';

type Inspect = Extract<Operation,{kind:'hash-file'}>;
const MAX_BYTES=256*1024**3;
export const INSPECTION_DURATION_MS=7*24*3600_000;
const digest=/^[a-f0-9]{64}$/iu;

function observation(op:Inspect,bytes:number,sha256:string) {
    return {path:op.path,bytes,sha256,...(op.sha256!==undefined && {matches:sha256===op.sha256.toLowerCase()})};
}

function unchanged(original:BigIntStats,now:BigIntStats) {
    if (!now.isFile() || now.nlink!==1n || original.dev!==now.dev || original.ino!==now.ino ||
        original.size!==now.size || original.ctimeNs!==now.ctimeNs || original.mtimeNs!==now.mtimeNs)
        throw new Error('File changed during SHA-256 verification.');
}

/** No decoding, shell, payload transfer or journal admission. Keep one bounded
 * buffer on the owning host even when verifying a many-GiB model shard. */
export async function inspectFile(request:ExecutionRequest,workspace:Workspace,op:Inspect) {
    if (op.sha256!==undefined && (typeof op.sha256!=='string' || !digest.test(op.sha256)))
        throw new Error('Expected SHA-256 must consist of 64 hexadecimal digits.');
    const signal=AbortSignal.any([request.signal,AbortSignal.timeout(INSPECTION_DURATION_MS)]);
    const check=async()=>{
        signal.throwIfAborted();
        await request.assertReadable?.();
        signal.throwIfAborted();
    };
    await check();
    const file=await workspace.resolve(op.path);
    // Managed worktrees are created by the coordinator under the git metadata
    // directory. The exemption covers only that exact workspace root.
    const projectRoot=workspace.root.replace(/\/\.git\/yed1z-worktrees\/run_[a-f0-9]{32}$/u,'');
    if (workbenchProtectedPath(projectRoot) || workbenchProtectedPath(op.path) || file!==path.resolve(workspace.root,op.path))
        throw new Error('Protected workspace path.');
    const state=request.target.runnerStateDirectory;
    if (state) {
        const journal=await realpath(state).catch((error:NodeJS.ErrnoException)=>{
            if(error.code!=='ENOENT') throw error;
            return path.resolve(state);
        });
        if (file===journal || file.startsWith(journal+path.sep)) throw new Error('The persistent runner journal is private.');
    }
    const original=await lstat(file,{bigint:true});
    if (!original.isFile() || original.nlink!==1n || original.size<0n || original.size>BigInt(MAX_BYTES))
        throw new Error('Expected a regular file up to 256 GiB. Hard links are not allowed.');
    const bytes=Number(original.size);
    const handle=await open(file,constants.O_RDONLY|constants.O_NONBLOCK|(constants.O_NOFOLLOW??0));
    try {
        unchanged(original,await handle.stat({bigint:true}));
        const hash=createHash('sha256'), buffer=Buffer.allocUnsafe(Math.min(bytes,1024**2));
        let offset=0,nextProgress=0;
        const progress=()=>{
            request.onEvent?.({type:'execution',targetId:request.target.id,kind:op.kind,message:`SHA-256 · ${offset} / ${bytes} byte`});
            nextProgress=performance.now()+5_000;
            signal.throwIfAborted();
        };
        while (offset<bytes) {
            signal.throwIfAborted();
            if (performance.now()>=nextProgress) {
                if (offset>0) await check();
                unchanged(original,await handle.stat({bigint:true}));
                progress();
            }
            const {bytesRead}=await handle.read(buffer,0,Math.min(buffer.length,bytes-offset),offset);
            if (!bytesRead) throw new Error('File changed during SHA-256 verification.');
            hash.update(buffer.subarray(0,bytesRead));
            offset+=bytesRead;
        }
        await check();
        if (await workspaceRoot(request.target.workspaceRoot,request.workspace)!==workspace.root ||
            await workspace.resolve(op.path)!==file) throw new Error('Workspace changed during SHA-256 verification.');
        unchanged(original,await lstat(file,{bigint:true}));
        unchanged(original,await handle.stat({bigint:true}));
        progress();
        return observation(op,bytes,hash.digest('hex'));
    } finally { await handle.close(); }
}

/** Accept only metadata bound to this exact operation. In particular a mismatch
 * remains a failed check, with both bytes and observed digest available. */
export function validateFileInspection(request:ExecutionRequest,op:Inspect,result:ExecutionResult) {
    const data=result.data as {bytes:number;sha256:string}|undefined,receipt=result.evidence[0];
    if (data && Number.isSafeInteger(data.bytes) && data.bytes>=0 && data.bytes<=MAX_BYTES &&
        typeof data.sha256==='string' && /^[a-f0-9]{64}$/u.test(data.sha256) &&
        receipt && Number.isFinite(Date.parse(receipt.startedAt)) && Number.isFinite(Date.parse(receipt.finishedAt))) {
        const expected=observation(op,data.bytes,data.sha256),output=JSON.stringify(expected);
        if (isDeepStrictEqual(result,{ok:expected.matches!==false,data:expected,output,evidence:[{
            kind:op.kind,targetId:request.target.id,workspace:request.workspace??'.',
            startedAt:receipt.startedAt,finishedAt:receipt.finishedAt,outputSha256:sha256(output)
        }]})) return;
    }
    throw new Error('Invalid remote file inspection receipt.');
}
