import { MAX_FILE_BYTES, sha256 } from './workspace.ts';

/** Every edit addresses the originally read revision; inserted text never becomes a later match. */
export function applyTextEdits(bytes:Buffer,expected:string,edits:unknown):string {
    if (!/^[a-f0-9]{64}$/u.test(expected) || sha256(bytes)!==expected) throw new Error('The source hash has changed. Read the file again.');
    if (bytes.length>MAX_FILE_BYTES || bytes.includes(0)) throw new Error('Patching requires a text file within the size limit.');
    const content=new TextDecoder('utf8',{fatal:true,ignoreBOM:true}).decode(bytes);
    if (!Array.isArray(edits) || !edits.length || edits.length>32) throw new Error('Provide between one and 32 edits.');
    const spans=edits.map(edit=>{
        if (!edit || typeof edit.before!=='string' || !edit.before || typeof edit.after!=='string') throw new Error('Each edit requires exact non-empty source text and its replacement.');
        const at=content.indexOf(edit.before);
        if (at<0 || content.indexOf(edit.before,at+1)>=0) throw new Error('Source text must have exactly one match. Include more surrounding context.');
        return {at,end:at+edit.before.length,after:edit.after as string};
    }).sort((a,b)=>a.at-b.at);
    let end=0;
    const parts:string[]=[];
    for (const span of spans) {
        if (span.at<end) throw new Error('Patch edits overlap.');
        parts.push(content.slice(end,span.at),span.after);
        end=span.end;
    }
    const text=parts.join('')+content.slice(end);
    if (Buffer.byteLength(text)>MAX_FILE_BYTES || text.includes('\0')) throw new Error('Patched text exceeds the file limit or contains a null byte.');
    return text;
}
