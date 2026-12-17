import {constants} from 'node:fs';
import {open,mkdir,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {hash} from '../util.ts';

const digest=/^[a-f0-9]{64}$/;
function valid(name:string){
    return /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,100}$/.test(name) && !name.includes('..') && !name.endsWith('.');
}
async function read(dir:string,name:string,limit:number) {
    if(!valid(name))throw Error('Nome file non valido');
    const fd=await open(join(dir,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try {
        const info=await fd.stat();
        if(!info.isFile() || info.size>limit)throw Error('File non valido o troppo grande');
        const result=await fd.readFile();
        if(result.length!==info.size)throw Error('File cambiato durante la verifica');
        return result;
    }finally{await fd.close();}
}

// Private operator directories. No symlinks, extraction paths, overwrite,
// executables or external URLs from the manifest are accepted on restore.
export async function archiveProject(source:string,store:string,receipt:'studio.json'|'receipt.json'){
    const bytes=await read(source,receipt,1024**2);
    const data=JSON.parse(bytes.toString('utf8'));
    const rows=receipt==='studio.json'?data.assets:data.files;
    if(!Array.isArray(rows)||!rows.length||rows.length>128)throw Error('Manifesto non valido');
    await mkdir(store,{mode:0o700,recursive:true});
    const names=new Set<string>();
    const entries=[];
    let left=512*1024**2;
    for(const row of [...rows,{name:receipt,sha256:hash(bytes),bytes:bytes.length}]) {
        const name=row.path??row.name;
        if(typeof name!=='string'||!valid(name)||names.has(name.toLowerCase()))throw Error('Nome file non valido');
        names.add(name.toLowerCase());
        const content=await read(source,name,left);
        left-=content.length;
        const sha256=hash(content);
        if(sha256!==row.sha256 || content.length!==row.bytes)throw Error('Contenuto diverso dalla ricevuta');
        await put(store,sha256,content);
        entries.push({name,sha256,bytes:content.length});
    }
    const index=Buffer.from(JSON.stringify({version:1,release:'unapproved',entries}));
    const revision=hash(index);
    await put(store,revision,index);
    return revision;
}

async function put(store:string,key:string,content:Buffer) {
    try{await writeFile(join(store,key),content,{flag:'wx',mode:0o600});}
    catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;}
    if(hash(await read(store,key,content.length))!==key)throw Error('Archivio non integro');
}

export async function restoreProject(store:string,revision:string,destination:string){
    if(!digest.test(revision))throw Error('Revisione non valida');
    const index=await read(store,revision,1024**2);
    if(hash(index)!==revision)throw Error('Indice non integro');
    const {entries,version,release}=JSON.parse(index.toString('utf8'));
    if(version!==1||release!=='unapproved'||!Array.isArray(entries)||!entries.length||entries.length>129)
        throw Error('Indice non valido');
    await mkdir(destination,{mode:0o700});
    try{
        let left=512*1024**2;
        for(const {name,sha256,bytes} of entries){
            if(typeof name!=='string'||!valid(name)||typeof sha256!=='string'||!digest.test(sha256))throw Error('Indice non valido');
            const content=await read(store,sha256,left);
            left-=content.length;
            if(hash(content)!==sha256||content.length!==bytes)throw Error('Archivio non integro');
            await writeFile(join(destination,name),content,{flag:'wx',mode:0o600});
        }
    }catch(error){await rm(destination,{recursive:true,force:true});throw error;}
}
