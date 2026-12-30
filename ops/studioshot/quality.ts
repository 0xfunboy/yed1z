import {png} from './archive.ts';
import {inspectPreview,readPreview} from './codec.ts';
import {digest,requireShot} from './contract.ts';
import type {Shot} from './contract.ts';

const side=24;

/** Sparse area samples detect visual changes after H.264 encode/decode without retaining raw frames. */
export function witness(pixels:Buffer,s:Shot,step:3|4) {
    const bins=Buffer.alloc(side*side*3);
    for(let j=0;j<side;j++){
        for(let i=0;i<side;i++){
            const start=(j*side+i)*3;
            const rgb=[0,0,0];
            for(let yy=0;yy<4;yy++)for(let xx=0;xx<4;xx++){
                const y=Math.floor((j+(yy+.5)/4)*s.height/side);
                const x=Math.floor((i+(xx+.5)/4)*s.width/side);
                const p=(y*s.width+x)*step;
                rgb[0]+=pixels[p];rgb[1]+=pixels[p+1];rgb[2]+=pixels[p+2];
            }
            for(let k=0;k<3;k++)bins[start+k]=Math.round(rgb[k]/16);
        }
    }
    return bins;
}

export async function review(s:Shot,path:string,expected:Buffer[]){
    const stream=inspectPreview(path,s);
    const cellW=256,cellH=Math.round(cellW*s.height/s.width);
    const selected=[0,.24,.42,.5,.56,.64,.78,1].map(t=>Math.round((s.frames-1)*t));
    const sheet=Buffer.alloc(cellW*4*cellH*2*3);
    let frame=0,maxMeanError=0;
    const hashes:string[]=[];
    for await(const decoded of readPreview(path,s)){
        const reference=expected[frame],seen=witness(decoded,s,4);
        let mae=0;
        for(let p=0;p<seen.length;p++)mae+=Math.abs(seen[p]-reference[p]);
        maxMeanError=Math.max(maxMeanError,mae/seen.length);
        const pos=selected.indexOf(frame);
        if(pos!==-1){
            const x0=pos%4*cellW,y0=Math.floor(pos/4)*cellH;
            for(let y=0;y<cellH;y++)for(let x=0;x<cellW;x++){
                const p=(Math.floor(y*s.height/cellH)*s.width+Math.floor(x*s.width/cellW))*4;
                const o=((y0+y)*cellW*4+x0+x)*3;
                sheet[o]=decoded[p];sheet[o+1]=decoded[p+1];sheet[o+2]=decoded[p+2];
            }
        }
        hashes.push(digest(decoded));frame++;
    }
    requireShot(frame===s.frames && maxMeanError<=14,'Decoded picture mismatch');
    return {contact:png(cellW*4,cellH*2,sheet),hashes,report:{...stream,
        durationMs:Math.round(1000*frame/stream.fps),decodedFrames:frame,contactFrames:selected,
        maxMeanError:Math.round(maxMeanError*1000)/1000,distinctDecodedFrames:new Set(hashes).size}};
}
