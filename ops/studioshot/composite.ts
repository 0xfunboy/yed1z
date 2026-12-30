import type {Shot} from './contract.ts';
import {channels} from './exr.ts';
import {clamp,leaf,proxy,view} from './proxy.ts';

const srgb=new Uint16Array(256),bt709=new Uint16Array(256),display=new Uint8Array(65536);
for(let i=0;i<256;i++){
    const c=i/255;
    srgb[i]=Math.round(65535*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4));
    bt709[i]=Math.round(65535*(c<.081?c/4.5:((c+.099)/1.099)**(1/.45)));
}
for(let i=0;i<display.length;i++){
    const c=i/65535;
    display[i]=Math.round(255*(c<=.0031308?c*12.92:1.055*c**(1/2.4)-.055));
}

const linear=(transfer?:string)=>transfer==='bt709'?bt709:srgb;
const luma=(pixels:Buffer,o:number)=>(2126*pixels[o]+7152*pixels[o+1]+722*pixels[o+2])/2550000;

export type Plates={
    image?:Buffer;imageTransfer?:string;overlay?:Buffer;overlayTransfer?:string;
    matte?:Buffer;depth?:Buffer
};

/** Reframe a flat supplied plate. The proxy uses its own perspective camera. */
export function reframe(s:Shot,i:number,source:Buffer,out:Buffer) {
    const {pan,push}=view(s,i);
    const scale=s.camera==='pan'?1.16:1+.16*push;
    const w=s.width,h=s.height;
    const dx=(w-w/scale)*(.5+pan*.485),dy=(h-h/scale)/2;
    for(let y=0;y<h;y++){
        const sy=Math.min(h-1,(y+.5)/scale-.5+dy),y0=Math.floor(sy);
        const ay=sy-y0;
        for(let x=0;x<w;x++){
            const sx=Math.min(w-1,(x+.5)/scale-.5+dx),x0=Math.floor(sx);
            const ax=sx-x0;
            const a=(y0*w+x0)*4,b=a+(x0<w-1?4:0),c=a+(y0<h-1?4*w:0),d=c+b-a;
            // Flatten the primary plate over black. Invisible RGB must never bleed through the filter.
            const wa=(1-ax)*(1-ay)*source[a+3],wb=ax*(1-ay)*source[b+3];
            const wc=(1-ax)*ay*source[c+3],wd=ax*ay*source[d+3];
            for(let k=0;k<3;k++){
                out[(y*w+x)*3+k]=Math.round((source[a+k]*wa+source[b+k]*wb+source[c+k]*wc+source[d+k]*wd)/255);
            }
        }
    }
}

export function compose(s:Shot,i:number,input:Plates){
    const count=s.width*s.height;
    const background=Buffer.alloc(count*3),near=Buffer.alloc(count);
    if(input.image)reframe(s,i,input.image,background);
    else proxy(s,i,background,near);
    const output=Buffer.alloc(count*3);
    const fx=input.overlay??Buffer.alloc(count*4);
    const inRange=i>=s.effectStart && i<s.effectEnd;
    if(inRange && s.foreground==='leaf')leaf(s,i,fx);
    const planes=s.master?channels.map(()=>new Uint16Array(count)):[];
    const bgLinear=linear(input.imageTransfer),fgLinear=linear(input.overlayTransfer);
    let coverage=0;
    for(let p=0;p<count;p++){
        const o=p*4;
        const depth=input.depth?luma(input.depth,o):near[p]/255;
        const visibility=depth>s.foregroundDepth?0:1;
        const mask=input.matte?luma(input.matte,o)*input.matte[o+3]/255:1;
        const alpha=inRange?clamp(s.opacity*fx[o+3]/255*mask*visibility):0;
        if(alpha>0)coverage++;
        if(s.master){
            planes[3][p]=Math.round(65535*depth);
            planes[4][p]=Math.round(65535*alpha);
        }
        for(let j=0;j<3;j++){
            const k=p*3+j,base=bgLinear[background[k]],effect=Math.round(alpha*fgLinear[fx[o+j]]);
            const v=Math.min(65535,Math.round((1-alpha)*base+effect));
            output[k]=display[v];
            if(s.master){
                planes[2-j][p]=v;
                planes[7-j][p]=effect;
                planes[10-j][p]=base;
            }
        }
    }
    return {output,planes,coverage};
}
