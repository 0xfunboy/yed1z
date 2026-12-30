import {requireShot} from './contract.ts';
import type {Shot} from './contract.ts';
import {ease} from './proxy.ts';

export type Position={x:number;y:number;dx:number;dy:number;meanError:number};

/** Bounded translational tracking for an operator-selected, textured 17 × 17 patch.
 * Hold the first patch fixed to limit drift and fail closed on ambiguous matches.
 */
export function tracker(s:Shot){
    const anchor=s.track;
    if(!anchor)return;
    const {width:w,height:h}=s;
    let x=anchor.x,y=anchor.y;
    let ref:Int16Array|undefined;
    function patch(image:Buffer,x:number,y:number,dst:Int16Array){
        let sum=0,k=0;
        for(let v=y-8;v<=y+8;v++)for(let u=x-8;u<=x+8;u++){
            const offset=(v*w+u)*4;
            const luma=(image[offset]*54+image[offset+1]*183+image[offset+2]*19)>>8;
            dst[k++]=luma;sum+=luma;
        }
        const mean=Math.round(sum/k);
        for(let j=0;j<k;j++)dst[j]-=mean;
    }
    return (image:Buffer):Position=>{
        const target=new Int16Array(289);
        let meanError=0;
        if(!ref){
            patch(image,x,y,target);
            const variance=target.reduce((sum,v)=>sum+v*v,0)/target.length;
            requireShot(variance>=64,'Insufficient detail at tracking point');
            ref=target;
        }else{
            let best=Infinity,bx=x,by=y;
            const costs:{x:number;y:number;cost:number}[]=[];
            for(let v=Math.max(8,y-anchor.radius);v<=Math.min(h-9,y+anchor.radius);v++){
                for(let u=Math.max(8,x-anchor.radius);u<=Math.min(w-9,x+anchor.radius);u++){
                    patch(image,u,v,target);
                    let cost=0;
                    for(let j=0;j<ref.length;j++)cost+=Math.abs(target[j]-ref[j]);
                    costs.push({x:u,y:v,cost});
                    if(cost<best){best=cost;bx=u;by=v}
                }
            }
            meanError=best/target.length;
            requireShot(meanError<=24 && !costs.some(p=>(Math.abs(p.x-bx)>2||Math.abs(p.y-by)>2)&&p.cost<=best*1.08+32),
                'Lost or ambiguous tracking point');
            x=bx;y=by;
        }
        return {x,y,dx:x-anchor.x,dy:y-anchor.y,meanError:Math.round(1000*meanError)/1000};
    };
}

/** Return a fresh layer. Still images can share the same source buffer across frames. */
export function place(pixels:Buffer,s:Shot,position?:Position,key?:Shot['key']){
    if(!position&&!key)return pixels;
    const dx=position?.dx??0,dy=position?.dy??0;
    const output=Buffer.alloc(pixels.length);
    const {width:w,height:h}=s;
    for(let y=Math.max(0,dy);y<Math.min(h,h+dy);y++){
        const start=((y-dy)*w+Math.max(0,-dx))*4;
        pixels.copy(output,(y*w+Math.max(0,dx))*4,start,start+(w-Math.abs(dx))*4);
    }
    if(key){
        const [r,g,b]=[1,3,5].map(i=>parseInt(key.rgb.slice(i,i+2),16));
        for(let p=0;p<output.length;p+=4){
            const distance=Math.hypot(output[p]-r,output[p+1]-g,output[p+2]-b)/(255*Math.sqrt(3));
            output[p+3]=Math.round(output[p+3]*ease((distance-key.tolerance)/key.softness));
        }
    }
    return output;
}
