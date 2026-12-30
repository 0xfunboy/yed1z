import {crc32,deflateSync} from 'node:zlib';
import {closeSync,fsyncSync,openSync,writeSync} from 'node:fs';
import {requireShot} from './contract.ts';

function be(n:number){const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
function pngChunk(name:string,data:Buffer){
    const type=Buffer.from(name);
    return Buffer.concat([be(data.length),type,data,be(crc32(data,crc32(type)))]);
}
export function png(width:number,height:number,pixels:Buffer,alpha=false,srgb=true){
    const stride=width*(alpha?4:3);
    requireShot(pixels.length===height*stride,'Incorrect PNG shape');
    const data=Buffer.alloc(height*(stride+1));
    for(let i=0;i<height;i++)pixels.copy(data,i*(stride+1)+1,i*stride,(i+1)*stride);
    return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
        pngChunk('IHDR',Buffer.concat([be(width),be(height),Buffer.from([8,alpha?6:2,0,0,0])])),
        ...(srgb?[pngChunk('sRGB',Buffer.from([0]))]:[]),pngChunk('IDAT',deflateSync(data)),pngChunk('IEND',Buffer.alloc(0))]);
}

/** A single-pass ZIP for already compressed, fixed-name EXR frames. Avoid retaining the master in memory. */
export function archive(path:string,limit:number) {
    const fd=openSync(path,'wx',0o600);
    const entries:Buffer[]=[];
    let size=0,closed=false,indexBytes=22;
    function write(b:Buffer){
        let offset=0;
        while(offset<b.length){
            const n=writeSync(fd,b,offset,b.length-offset);
            requireShot(n>0,'Master archive write failed');offset+=n;
        }
        size+=b.length;
    }
    function close(){
        if(!closed){closed=true;closeSync(fd)}
    }
    return {
        add(name:string,data:Buffer){
            requireShot(/^(?:frames\/F\d{4}\.exr|edit\.json|frames\.json)$/.test(name),'Invalid archive entry');
            const local=Buffer.alloc(30+name.length),central=Buffer.alloc(46+name.length);
            indexBytes+=central.length;
            requireShot(size+indexBytes+local.length+data.length<=limit,'Master exceeds byte budget');
            local.writeUInt32LE(0x04034b50);
            local.writeUInt16LE(20,4);
            local.writeUInt16LE(0x21,12); // 1980-01-01. No wall clock in reproducible archives.
            local.writeUInt32LE(crc32(data),14);
            local.writeUInt32LE(data.length,18);
            local.writeUInt32LE(data.length,22);
            local.writeUInt16LE(name.length,26);
            local.write(name,30);
            central.writeUInt32LE(0x02014b50);
            central.writeUInt16LE(20,4);
            local.copy(central,6,4,30);
            central.writeUInt32LE(size,42);
            central.write(name,46);
            entries.push(central);
            write(local);write(data);
        },
        finish(){
            const end=Buffer.alloc(22),start=size;
            for(const b of entries)write(b);
            end.writeUInt32LE(0x06054b50);
            end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);
            end.writeUInt32LE(size-start,12);end.writeUInt32LE(start,16);
            write(end);fsyncSync(fd);close();
        },
        close,
    };
}
