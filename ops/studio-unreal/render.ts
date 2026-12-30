import {crc32, inflateSync} from 'node:zlib';
import {readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {bounded,digest,MiB} from './evidence.ts';
import {requireBuild} from './plan.ts';

// Compare decoded pixels so a change in metadata cannot stand in for motion.
export function pixels(bytes:Buffer) {
    const invalid='Expected one complete 1280 by 720 RGB or RGBA PNG';
    requireBuild(bytes.length>=45 && bytes.length<=8*MiB && bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a',invalid);
    let at=8, channels=0, end=false, count=0;
    const data:Buffer[]=[];
    while(at+12<=bytes.length) {
        const n=bytes.readUInt32BE(at), tag=bytes.toString('latin1',at+4,at+8), next=at+12+n;
        requireBuild(++count<4096 && next<=bytes.length && crc32(bytes.subarray(at+4,next-4))===bytes.readUInt32BE(next-4),invalid);
        if (tag==='IHDR') {
            requireBuild(at===8 && n===13 && bytes.readUInt32BE(16)===1280 && bytes.readUInt32BE(20)===720 &&
                bytes[24]===8 && [2,6].includes(bytes[25]) && !bytes[26] && !bytes[27] && !bytes[28],invalid);
            channels=bytes[25]===6?4:3;
        } else if (tag==='IDAT') data.push(bytes.subarray(at+8,next-4));
        else if (tag==='IEND') { requireBuild(!n && next===bytes.length,invalid); end=true; break; }
        else requireBuild(/^[a-z][a-zA-Z]{3}$/.test(tag) && !['acTL','fcTL','fdAT','tRNS'].includes(tag),invalid);
        at=next;
    }
    requireBuild(end && channels && data.length,invalid);
    const stride=1280*channels, size=(stride+1)*720;
    const input=inflateSync(Buffer.concat(data),{maxOutputLength:size});
    requireBuild(input.length===size,invalid);
    const image=Buffer.alloc(720*stride);
    let detail=false;
    for(let y=0;y<720;y++) {
        const line=y*(stride+1), filter=input[line];
        requireBuild(filter<=4,invalid);
        for(let x=0;x<stride;x++){
            const i=y*stride+x, left=x>=channels?image[i-channels]:0, top=y?image[i-stride]:0;
            const corner=x>=channels && y?image[i-stride-channels]:0;
            const a=Math.abs(top-corner),b=Math.abs(left-corner),c=Math.abs(left+top-2*corner);
            const paeth=a<=b && a<=c ? left : b<=c ? top : corner;
            image[i]=input[line+x+1]+(filter===0?0:filter===1?left:filter===2?top:filter===3?(left+top)>>1:paeth);
            if(i%channels<3 && image[i]!==image[i%channels]) detail=true;
        }
    }
    requireBuild(detail,'Empty render frame');
    return digest(image);
}

export async function frameProof(root:string) {
    const dir=join(root,'Project/Saved/Yed1z/Frames');
    requireBuild((await readdir(dir)).length===90,'Expected 90 movie frames');
    const frames=[], distinct=new Set<string>();
    for(let i=0;i<90;i++) {
        const file='Harbor_'+String(i).padStart(4,'0')+'.png';
        const bytes=await bounded(join(dir,file),8*MiB);
        distinct.add(pixels(bytes));
        frames.push({file,sha256:digest(bytes),size:bytes.length});
    }
    requireBuild(distinct.size>=3,'Movie contains too few distinct frames');
    return {width:1280,height:720,fps:30,distinct:distinct.size,frames};
}
