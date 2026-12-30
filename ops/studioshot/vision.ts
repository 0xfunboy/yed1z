import {createRequire} from 'node:module';
import {realpathSync,statSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {digest,inputFile,requireShot} from './contract.ts';
import type {Shot} from './contract.ts';
import {readLayer,type stageSources} from './codec.ts';
import {reframe} from './composite.ts';
import {clamp,ease} from './proxy.ts';

const depth='model_quantized.onnx',mask='u2netp.onnx';
const moduleFile='onnxruntime_binding.node';
function pins(segment:boolean){return {
    ...(segment?{[mask]:'309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8'}:{[depth]:'fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d'}),
    [moduleFile]:'e3a108803b8bd33c8e9691b52921c37bede7a6886251aa41219f053d268ee231',
    'libonnxruntime.so.1':'f19a4da48c4c65e0cdccff82354482f657fa91a3455b66174195b94ca55b0e6f',
}}
const revision='4472b7362082ad9968fee890ca0f1e5aca36b93d';
const threads=2;

class Tensor {
    type:string;
    data:Float32Array;
    dims:number[];
    location='cpu';
    constructor(type:string,data:Float32Array,dims:number[]){this.type=type;this.data=data;this.dims=dims}
}
interface NativeSession{
    loadModel(data:ArrayBufferLike,start:number,size:number,options:Record<string,unknown>):Promise<void>;
    run(input:Record<string,Tensor>,outputs:Record<string,null>,options:object):Record<string,Tensor>;
    dispose():void;
}
interface Binding {
    initOrtOnce(level:number,tensor:typeof Tensor,main:boolean):void;
    InferenceSession:new()=>NativeSession;
}

async function start(segment:boolean){
    const names=pins(segment),model=segment?mask:depth;
    const root=process.env.YED1Z_SHOT_DEPTH_DIR;
    requireShot(process.platform==='linux' && process.arch==='x64' && root && isAbsolute(root)
        && realpathSync(root)===root && !process.env.LD_PRELOAD && !process.env.LD_LIBRARY_PATH,
        'A pinned isolated CPU vision kit is required');
    let bytes:Buffer|undefined;
    for(const [name,sha] of Object.entries(names)){
        const path=join(root,name);
        requireShot(realpathSync(path)===path && !(statSync(path).mode&0o022),'Unexpected asset permissions');
        const b=inputFile(root,name);
        requireShot(digest(b)===sha,'Vision asset hash mismatch');
        if(name===model)bytes=b;
    }
    requireShot(bytes,'Missing vision checkpoint');
    // Bind only the reviewed Linux CPU payload, without npm installation hooks or remote provider code.
    const ort=createRequire(import.meta.url)(join(root,moduleFile)) as Binding;
    ort.initOrtOnce(3,Tensor,true);
    const session=new ort.InferenceSession();
    try{
        await session.loadModel(bytes.buffer,bytes.byteOffset,bytes.byteLength,{
            executionProviders:['cpu'],executionMode:'sequential',intraOpNumThreads:threads,interOpNumThreads:1,
        });
        return session;
    }catch(error){session.dispose();throw error}
}

type Axis={at:Int32Array;weight:Float32Array};
function axis(src:number,dst:number):Axis {
    const at=new Int32Array(dst*4),weight=new Float32Array(dst*4);
    for(let i=0;i<dst;i++){
        const point=(i+.5)*src/dst-.5,k=Math.floor(point);
        for(let j=0;j<4;j++){
            const offset=i*4+j,index=k+j-1;
            const d=Math.abs(index-point);
            at[offset]=Math.max(0,Math.min(src-1,index));
            weight[offset]=d<1?(1.5*d-2.5)*d*d+1:((-.5*d+2.5)*d-4)*d+2;
        }
    }
    return {at,weight};
}

const means=[.485,.456,.406],stds=[.229,.224,.225];
function prepare(s:Shot,w:number,h:number,segment:boolean){
    const u=axis(s.width,w),v=axis(s.height,h);
    const rows=new Float32Array(w*s.height*3);
    const tensor=new Float32Array(w*h*3);
    return (rgba:Buffer)=>{
        for(let y=0;y<s.height;y++)for(let x=0;x<w;x++){
            for(let c=0;c<3;c++){
                let sum=0;
                for(let j=4*x;j<4*x+4;j++){
                    const p=(y*s.width+u.at[j])*4;
                    sum+=rgba[p+c]*rgba[p+3]*u.weight[j];
                }
                rows[(y*w+x)*3+c]=sum/65025;
            }
        }
        let peak=segment?1e-6:1;
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
            for(let c=0;c<3;c++){
                let sum=0;
                for(let j=4*y;j<4*y+4;j++)sum+=rows[(v.at[j]*w+x)*3+c]*v.weight[j];
                tensor[c*w*h+y*w+x]=clamp(sum);
                if(segment)peak=Math.max(peak,clamp(sum));
            }
        }
        for(let c=0;c<3;c++)for(let i=c*h*w;i<(c+1)*h*w;i++)tensor[i]=(tensor[i]/peak-means[c])/stds[c];
        return new Tensor('float32',tensor,[1,3,h,w]);
    };
}

type Plane={low:number;high:number;data:Uint16Array};
function plane(output:Tensor,w:number,h:number,segment:boolean):Plane {
    requireShot(output.type==='float32' && output.data.length===w*h && output.dims.join(',')===(segment?'1,1,':'1,')+h+','+w,
        'Unexpected model tensor');
    let low=Infinity,high=-Infinity;
    for(const v of output.data){low=Math.min(low,v);high=Math.max(high,v)}
    requireShot(Number.isFinite(low)&&Number.isFinite(high),'Invalid model output');
    if(segment){low=0;high=1}
    requireShot(high-low>1e-5,'No usable depth contrast');
    const data=new Uint16Array(w*h);
    for(let i=0;i<data.length;i++){
        const value=segment?ease((output.data[i]-.2)/.6):clamp((output.data[i]-low)/(high-low));
        data[i]=Math.round(65535*value);
    }
    return {low,high,data};
}

function mapToCanvas(s:Shot,w:number,h:number,plane:Plane,low:number,high:number,index:number){
    const rgba=Buffer.alloc(s.width*s.height*4,255);
    const gain=(plane.high-plane.low)/(65535*(high-low)),bias=(plane.low-low)/(high-low);
    for(let y=0;y<s.height;y++){
        const sy=Math.max(0,(y+.5)*h/s.height-.5),y0=Math.floor(sy),ty=sy-y0;
        for(let x=0;x<s.width;x++){
            const sx=Math.max(0,(x+.5)*w/s.width-.5),x0=Math.floor(sx),tx=sx-x0;
            const a=y0*w+x0,b=a+(x0<w-1?1:0),c=a+(y0<h-1?w:0),d=c+b-a;
            const p=plane.data;
            const v=(p[a]*(1-tx)+p[b]*tx)*(1-ty)+(p[c]*(1-tx)+p[d]*tx)*ty;
            const dst=(y*s.width+x)*4;
            rgba[dst]=rgba[dst+1]=rgba[dst+2]=Math.round(255*clamp(v*gain+bias));
        }
    }
    if(s.camera!=='locked'){
        const moved=Buffer.alloc(s.width*s.height*3);
        reframe(s,index,rgba,moved);
        for(let p=0;p<s.width*s.height;p++)rgba[p*4]=rgba[p*4+1]=rgba[p*4+2]=moved[p*3];
    }
    return rgba;
}

/** One range per cut avoids per-frame contrast pumping. Keep only the bounded 16-bit intermediate planes. */
export async function estimate(s:Shot,sources:ReturnType<typeof stageSources>,cancelled:()=>boolean,segment=false){
    const w=segment?320:14*Math.round(37*s.width/Math.max(s.width,s.height)),h=segment?320:14*Math.round(37*s.height/Math.max(s.width,s.height));
    const input=prepare(s,w,h,segment);
    const session=await start(segment);
    const inputName=segment?'input.1':'pixel_values',outputName=segment?'1959':'predicted_depth';
    const renderers:((index:number)=>Buffer)[]=[];
    const ranges:{low:number;high:number;inferences:number}[]=[];
    const timings:number[]=[];
    try{
        for(const cut of s.cuts){
            const src=sources.get(cut.source??'');
            requireShot(src,'Estimation requires an image or clip');
            const layer=readLayer(src,s,cut.startFrame,src.video?cut.frames:1)!;
            const planes:Plane[]=[];
            let low=Infinity,high=-Infinity;
            for await(const frame of layer){
                requireShot(!cancelled(),'Cancelled');
                const tensor=input(frame);
                const start=performance.now();
                const result=session.run({[inputName]:tensor},{[outputName]:null},{});
                timings.push(Math.round((performance.now()-start)*10)/10);
                const p=plane(result[outputName],w,h,segment);
                low=Math.min(low,p.low);high=Math.max(high,p.high);
                planes.push(p);
            }
            ranges.push({low,high,inferences:planes.length});
            for(let i=0;i<cut.frames;i++){
                const p=planes[src.video?i:0];
                renderers.push(index=>mapToCanvas(s,w,h,p,low,high,index));
            }
        }
    }finally{session.dispose()}
    requireShot(renderers.length===s.frames,'Map timeline mismatch');
    return {frame:(index:number)=>renderers[index](index),
        report:{model:segment?'U2NETP':'onnx-community/depth-anything-v2-small',
            revision:segment?'danielgatis/rembg/v0.0.0':revision,assets:pins(segment),
            engine:'ONNX Runtime 1.31.1',provider:'cpu',threads,tensorWidth:w,tensorHeight:h,
            units:segment?'saliency smoothstep 0.2-0.8, white subject, black background':'relative, white near, black far',ranges,runMs:timings}};
}
