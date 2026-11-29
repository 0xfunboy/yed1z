import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const hash = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');
type Entry = {name:string;bytes:number;sha256:string};

/** All files served or executed from dist, except the self-describing manifest. */
export function runtimeIdentity(root: string) {
    const files: Entry[] = [];
    function visit(relative: string) {
        for (const entry of readdirSync(path.join(root,relative),{withFileTypes:true}).sort((a,b)=>Buffer.compare(Buffer.from(a.name),Buffer.from(b.name)))) {
            const name=path.posix.join(relative,entry.name);
            if (name==='build.json') continue;
            if (entry.isDirectory()) {visit(name);continue;}
            if (!entry.isFile()) throw new Error('Invalid runtime entry: '+name);
            const bytes=readFileSync(path.join(root,name));
            files.push({name,bytes:bytes.length,sha256:hash(bytes)});
        }
    }
    visit('');
    return {files,artifactDigest:hash(JSON.stringify(files))};
}

export function verifyRuntime(root:string, version:string, expected?:string): string {
    const manifest=JSON.parse(readFileSync(path.join(root,'build.json'),'utf8'));
    const observed=runtimeIdentity(root);
    if(manifest.version!==version || manifest.artifactDigest!==observed.artifactDigest ||
       JSON.stringify(manifest.files)!==JSON.stringify(observed.files) || (expected && expected!==observed.artifactDigest))
       throw new Error('Runtime digest mismatch: install the complete approved dist directory.');
    return observed.artifactDigest;
}
