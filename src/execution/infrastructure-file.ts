import { constants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { requireInfrastructureOperation, type InfrastructurePolicy } from './infrastructure-policy.ts';
import { visibleToolText } from '../shared/turn-trace.ts';

/** Explicitly published, digest-pinned text only. No path, offset or glob from the caller. */
export async function readInfrastructureFile(resource:string, policy:InfrastructurePolicy, signal:AbortSignal) {
    requireInfrastructureOperation({kind:'inspect-infrastructure',tool:'infra_read_file',resource},policy);
    const file=policy.files![resource]!;
    signal.throwIfAborted();
    try {
        if (await realpath(file.path) !== file.path) throw new Error();
        const handle=await open(file.path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
        try {
            const stat=await handle.stat();
            const limit=16*1024;
            if (!stat.isFile() || stat.nlink!==1 || stat.size>limit || await realpath('/proc/self/fd/'+handle.fd)!==file.path) throw new Error();
            const bytes=Buffer.alloc(limit+1);
            const {bytesRead}=await handle.read(bytes);
            if (bytesRead!==stat.size) throw new Error();
            const body=bytes.subarray(0,bytesRead);
            if (createHash('sha256').update(body).digest('hex')!==file.sha256) throw new Error();
            // Preserve a leading BOM so the coordinator can verify the exact published bytes.
            const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(body);
            if (/[\0-\x08\x0b-\x1f\x7f]|(?:secret|token|password|credential|private.key|authorization|api[_-]?key)\b/iu.test(text) ||
                visibleToolText(text)!==text) throw new Error();
            signal.throwIfAborted();
            return {resource,text,verified:true};
        } finally { await handle.close(); }
    } catch {
        signal.throwIfAborted();
        throw new Error('File infrastruttura non disponibile o modificato. Verifica la versione autorizzata.');
    }
}
