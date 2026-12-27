import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, open, realpath, unlink } from 'node:fs/promises';
import path from 'node:path';
import { MAX_EXPLORER_UPLOAD_BYTES } from '../shared/explorer-upload.ts';
import { validFolderName } from '../shared/folder-name.ts';
import { AppError, assert } from '../util.ts';
import { directoryIdentity, workbenchProtectedPath } from './workbench-protection.ts';
import { sha256 } from './workspace.ts';

export interface UploadReceipt { path:string; bytes:number; sha256:string }

export function assertUploadDestination(parent:unknown,name:unknown) {
    assert(typeof parent==='string' && parent.length<=4096 && path.isAbsolute(parent) && path.resolve(parent)===parent &&
        !/[\0\r\n]/u.test(parent) && Buffer.from(parent).toString()===parent && (process.platform==='win32' || !parent.includes('\\')),
        400,'UPLOAD_NAME','Select an absolute folder from Explorer.');
    assert(validFolderName(name) && Buffer.byteLength(name)<=255 && Buffer.from(name).toString()===name &&
        path.join(parent,name).length<=4096,400,'UPLOAD_NAME','Choose a single portable filename.');
    assert(!workbenchProtectedPath(path.join(parent,name)),403,'PROTECTED_PATH','This location is protected.');
}

export function parseUpload(input:Record<string,unknown>) {
    const {parent,name,content}=input;
    assert(Object.keys(input).every(key=>['parent','name','content'].includes(key)) &&
        typeof parent==='string' && typeof name==='string' && typeof content==='string',400,'UPLOAD_DATA','Invalid upload request.');
    assertUploadDestination(parent,name);
    assert(content.length<=4*Math.ceil(MAX_EXPLORER_UPLOAD_BYTES/3),413,'UPLOAD_SIZE','The file exceeds 5 MiB.');
    const bytes=Buffer.from(content,'base64');
    assert(bytes.length<=MAX_EXPLORER_UPLOAD_BYTES,413,'UPLOAD_SIZE','The file exceeds 5 MiB.');
    assert(bytes.toString('base64')===content,400,'UPLOAD_DATA','Expected canonical base64.');
    return {parent,name,bytes,sha256:sha256(bytes)};
}

const changed=()=>new AppError(409,'WORKSPACE_CHANGED','The destination changed. Refresh Explorer.');
const conflict=()=>new AppError(409,'FILE_EXISTS','An entry with that name already exists.');
const failed=()=>new AppError(409,'UPLOAD_FAILED','Could not save this file. Check the destination and permissions.');

/** Publish a verified private inode without replacing an existing entry.
 * The caller owns authorization and binds the selection to its original host
 * and directory. Linux also keeps the actual directory open across all I/O. */
export async function createUploadFile(parent:string,name:string,bytes:Buffer,digest:string,assertWritable:()=>Promise<void>,
    signal?:AbortSignal):Promise<UploadReceipt> {
    assertUploadDestination(parent,name);
    assert(Buffer.isBuffer(bytes) && bytes.length<=MAX_EXPLORER_UPLOAD_BYTES && sha256(bytes)===digest,
        400,'UPLOAD_DATA','The uploaded file does not match the authorized bytes.');
    signal?.throwIfAborted();
    const identity=async()=>{
        const entry=await lstat(parent).catch(()=>undefined);
        if (!entry?.isDirectory() || entry.isSymbolicLink() || await realpath(parent).catch(()=>undefined)!==parent) throw changed();
        return directoryIdentity(entry);
    };
    const original=await identity();
    const check=async()=>{
        await assertWritable();
        if (await identity()!==original) throw changed();
        signal?.throwIfAborted();
    };
    await check();
    const directory=process.platform==='linux'
        ? await open(parent,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW).catch(()=>{throw changed();})
        : undefined;
    const base=directory ? '/proc/self/fd/'+directory.fd : parent;
    const temporary=path.join(base,'.yed1z-upload-'+randomUUID()+'.tmp'), destination=path.join(base,name);
    let published=false;
    try {
        if (directory && directoryIdentity(await directory.stat())!==original) throw changed();
        const exists=await lstat(destination).catch(error=>{if(error.code!=='ENOENT')throw error;});
        if (exists) throw conflict();
        const file=await open(temporary,'wx+',0o600);
        try {
            const inode=await file.stat();
            const owns=async (location:string)=>{
                const current=await lstat(location).catch(()=>undefined);
                return current?.isFile() && current.dev===inode.dev && current.ino===inode.ino;
            };
            try {
                await file.writeFile(bytes,{signal});
                await file.sync();
                await check();
                const verified=Buffer.alloc(bytes.length);
                let offset=0;
                while (offset<verified.length) {
                    const {bytesRead}=await file.read(verified,offset,verified.length-offset,offset);
                    if (!bytesRead) throw failed();
                    offset+=bytesRead;
                }
                if (sha256(verified)!==digest) throw failed();
                const ready=await file.stat();
                if (ready.nlink!==1 || ready.size!==bytes.length || !await owns(temporary) || await identity()!==original) throw changed();
                signal?.throwIfAborted();
                await link(temporary,destination).catch(error=>{if(error.code==='EEXIST')throw conflict();throw error;});
                published=true;
                if (!await owns(destination) || await identity()!==original) throw changed();
                return {path:path.join(parent,name),bytes:bytes.length,sha256:digest};
            } finally {
                if (await owns(temporary)) await unlink(temporary);
            }
        } finally { await file.close(); }
    } catch (error) {
        if (published) throw new AppError(409,'UPLOAD_UNCERTAIN','The file was linked but confirmation failed. Refresh Explorer before retrying.');
        if (error instanceof AppError) throw error;
        throw failed();
    } finally { await directory?.close().catch(()=>{}); }
}
