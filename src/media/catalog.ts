import {readFileSync,statSync} from 'node:fs';
import {assert,object,str,integer} from '../util.ts';
import type {MediaModel,MediaType} from '../media-contracts.ts';
import {studioType} from '../studio/operations.ts';
import {requiredOutput} from './files.ts';

export type MediaDefinition=Omit<MediaModel,'busy'|'queue'>;
export type Registry=()=>MediaDefinition[];

function parse(raw:unknown):MediaDefinition[]{
    const input=object(raw).models;
    assert(Array.isArray(input)&&input.length<=64,400,'MEDIA_REGISTRY','Catalogo non valido.');
    const ids=new Set<string>();
    const https=(v:unknown)=>{
        const source=str(v,'Origine',300);
        assert(/^https:\/\/(?:huggingface.co|github.com)\/[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(source),400,'MEDIA_SOURCE','Origine non valida.');
        return source;
    };
    const revision=(v:unknown,n=40)=>{
        assert(typeof v==='string' && v.length===n && /^[a-f0-9]+$/.test(v),400,'MEDIA_HASH','Digest non valido.');
        return v;
    };
    return input.map(entry=>{
        const m=object(entry);
        const id=str(m.id,'Modello',80);
        const procedural=m.procedural===true && (id==='sprite-extrude'||id==='sprite-rig');
        assert(!ids.has(id)&&/^[a-z0-9][a-z0-9.-]+$/.test(id)&&m.verified===true&&m.node==='EVO02'
            && Array.isArray(m.types)&&m.types.length&&m.types.every(t=>typeof t==='string'&&Object.hasOwn(requiredOutput,t)&&!studioType(t as MediaType))
            && Array.isArray(m.weights)&&(procedural||m.weights.length>0)&&m.weights.length<=24,400,'MEDIA_REGISTRY','Profilo incompleto.');
        ids.add(id);
        const weights=m.weights.map(v=>{
            const w=object(v);
            return {source:https(w.source),revision:revision(w.revision),file:str(w.file,'File',250),sha256:revision(w.sha256,64)};
        });
        return {id,name:str(m.name,'Nome',100),...(procedural&&{procedural}),
            ...(m.description!==undefined&&{description:str(m.description,'Descrizione',300)}),types:[...new Set<MediaType>(m.types)],source:https(m.source),
            revision:revision(m.revision),code_commit:revision(m.code_commit),license:str(m.license,'Licenza',80),
            vram_mb:procedural||id==='triposr'?0:integer(m.vram_mb,0,1,131072),node:m.node,weights};
    });
}

/** Only an operator can publish the pinned, smoke-tested inventory. An invalid
 * update disables new dispatches without taking text conversations offline. */
export function installedMedia(file:string):Registry {
    let identity='',last:MediaDefinition[]=[];
    return ()=>{
        try {
            const info=statSync(file,{bigint:true});
            const version=[info.ino,info.mtimeNs,info.ctimeNs].join('.');
            if(!info.isFile() || info.size>512n*1024n || (info.mode&0o022n)!==0n ||
                process.getuid && info.uid!==BigInt(process.getuid()))return [];
            if(version!==identity) {
                last=parse(JSON.parse(readFileSync(file,'utf8')));
                identity=version;
            }
            return last;
        }catch{return [];}
    };
}
