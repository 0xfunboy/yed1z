import { constants, type Stats } from 'node:fs';
import { lstat, mkdtemp, open, readlink, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

interface Group {
    file: Stats;
    paths: string[];
}

const maxFile = 16 * 1024 * 1024;
const maxCopies = 128 * 1024 * 1024;
const same = (a:Stats,b:Stats) => b.isFile() && a.dev===b.dev && a.ino===b.ino &&
    a.nlink===b.nlink && a.ctimeMs===b.ctimeMs && a.size===b.size;

// Only directories already admitted by the command's workspace traversal
// participate. Never inspect a hidden directory or follow a storeDir from
// package metadata. One unaccounted name disqualifies the whole inode.
export class DependencyLinks {
    private groups = new Map<string,Group>();
    private stage?: string;
    private remaining = maxCopies;

    collect(relative:string,file:Stats) {
        const parts=relative.split('/');
        const index=parts.findIndex(name=>name==='node_modules' || name==='vendor');
        if (index<0 || index===parts.length-1) return false;
        const project=parts.slice(0,index).join('/');
        const key=JSON.stringify([project,file.dev,file.ino]);
        const group=this.groups.get(key) ?? {file,paths:[]};
        group.paths.push(relative);
        this.groups.set(key,group);
        return true;
    }

    /** Only after approval. Verify each distinct directory entry and read
     * from the pinned file. Bubblewrap only sees a private read-only copy,
     * never an untrusted source pathname or the shared inode itself. */
    private async copy(root:string,group:Group,index:number,signal:AbortSignal) {
        const {file,paths}=group;
        const names=new Set<string>();
        for (const relative of paths) {
            signal.throwIfAborted();
            const directory=path.dirname(path.join(root,relative)),name=path.basename(relative);
            const parent=await open(directory,constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
            try {
                const stats=await parent.stat(),pinned='/proc/self/fd/'+parent.fd;
                if (!Number.isSafeInteger(stats.ino) || await readlink(pinned)!==directory ||
                    !same(file,await lstat(path.join(pinned,name)))) return;
                names.add(JSON.stringify([stats.dev,stats.ino,name]));
            } finally { await parent.close(); }
        }
        // The same directory can appear more than once via a bind mount.
        if (names.size!==file.nlink) return;
        const source=path.join(root,paths[0]!);
        const handle=await open(source, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        try {
            if (!same(file,await handle.stat()) || await readlink('/proc/self/fd/'+handle.fd)!==source) return;
            const bytes=Buffer.alloc(file.size);
            for (let at=0; at<bytes.length;) {
                signal.throwIfAborted();
                const {bytesRead}=await handle.read(bytes,at,bytes.length-at,at);
                if (!bytesRead) return;
                at+=bytesRead;
            }
            if (!same(file,await handle.stat()) || await readlink('/proc/self/fd/'+handle.fd)!==source) return;
            this.stage ??= await mkdtemp('/tmp/yed1z-deps-');
            const snapshot=path.join(this.stage,String(index));
            await writeFile(snapshot,bytes,{flag:'wx',mode:file.mode & 0o100 ? 0o500 : 0o400,signal});
            return snapshot;
        } finally { await handle.close(); }
    }

    async mount(root:string,signal:AbortSignal,approved:boolean,bind:(source:string,relative:string)=>void) {
        let readOnly=0, masked=0, index=0;
        for (const group of this.groups.values()) {
            signal.throwIfAborted();
            const {file,paths}=group;
            let source:string|undefined;
            if (file.nlink===paths.length && Number.isSafeInteger(file.ino) && file.size<=Math.min(maxFile,this.remaining) &&
                paths.some(p=>p.split('/').includes('node_modules')) && root!=='/' && root!=='/tmp') {
                // Reserve argument space in preflight without opening any data.
                this.remaining-=file.size;
                source=approved ? await this.copy(root,group,index++,signal).catch(()=>{
                    signal.throwIfAborted();
                    return undefined;
                }) : '/tmp/yed1z-deps-XXXXXX/100000';
            }
            if (source) readOnly+=paths.length;
            else masked+=paths.length;
            for (const relative of paths) bind(source ?? '/dev/null',relative);
        }
        return readOnly || masked ? {readOnly,masked} : undefined;
    }

    async dispose() {
        if (this.stage) await rm(this.stage,{recursive:true,force:true});
    }
}
