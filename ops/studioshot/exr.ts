import {deflateSync} from 'node:zlib';
import {requireShot} from './contract.ts';

const le=(n:number)=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b};
const zero=Buffer.of(0);
const string=(s:string)=>Buffer.from(s+'\0');
function attr(name:string,type:string,value:Buffer){return Buffer.concat([string(name),string(type),le(value.length),value])}

// Single-part OpenEXR. Each scan line stores alphabetical, planar HALF channels.
export const channels=['B','G','R','depth.near','effect.A','effect.B','effect.G','effect.R','plate.B','plate.G','plate.R'];
function header(w:number,h:number){
    const bounds=Buffer.concat([le(0),le(0),le(w-1),le(h-1)]);
    const list=channels.map(name=>Buffer.concat([string(name),le(1),le(0),le(1),le(1)]));
    return Buffer.concat([le(20000630),le(2),
        attr('channels','chlist',Buffer.concat([...list,zero])),
        attr('compression','compression',Buffer.of(3)),
        attr('dataWindow','box2i',bounds),attr('displayWindow','box2i',bounds),
        attr('lineOrder','lineOrder',zero),attr('pixelAspectRatio','float',le(0x3f800000)),
        attr('screenWindowCenter','v2f',Buffer.alloc(8)),attr('screenWindowWidth','float',le(0x3f800000)),zero]);
}

function pack(raw:Buffer){
    // ZIP predictor. Every second byte is placed in the second half before delta coding.
    const delta=Buffer.allocUnsafe(raw.length),half=raw.length/2;
    let last=raw[0];
    delta[0]=last;
    for(let i=1;i<raw.length;i++){
        const next=raw[i<half?2*i:2*(i-half)+1];
        delta[i]=next-last+128;last=next;
    }
    const zipped=deflateSync(delta,{level:3});
    return zipped.length<raw.length?zipped:raw;
}

const half=new Uint16Array(65536);
for(let i=1;i<half.length;i++){
    const x=i/65535,e=Math.floor(Math.log2(x));
    half[i]=e< -14?Math.round(x*2**24):(e+15)*1024+Math.round((x*2**(-e)-1)*1024);
}

export function exr(w:number,h:number,planes:Uint16Array[]){
    requireShot(planes.length===channels.length && planes.every(p=>p.length===w*h),'Unexpected EXR channels');
    const start=header(w,h),count=Math.ceil(h/16),index=Buffer.alloc(count*8);
    const chunks:Buffer[]=[start,index];
    let offset=start.length+index.length;
    for(let k=0;k<count;k++){
        const y=k*16,rows=Math.min(16,h-y);
        const block=Buffer.allocUnsafe(rows*w*2*planes.length);
        let cursor=0;
        for(let row=0;row<rows;row++){
            for(const values of planes){
                const first=(y+row)*w;
                for(let x=0;x<w;x++){
                    const bits=half[values[first+x]];
                    block[cursor++]=bits;block[cursor++]=bits>>8;
                }
            }
        }
        const data=pack(block);
        index.writeBigUInt64LE(BigInt(offset),k*8);
        chunks.push(le(y),le(data.length),data);
        offset+=8+data.length;
    }
    return Buffer.concat(chunks);
}
