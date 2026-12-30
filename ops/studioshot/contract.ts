import {createHash} from 'node:crypto';
import {closeSync,constants,fstatSync,openSync,readSync,realpathSync} from 'node:fs';
import {basename,dirname,join,resolve} from 'node:path';

export const fps=24;
const MiB=1024**2;
export const deliveryLimit=512*MiB;
export type Camera='locked'|'push'|'pan';
export type Cut={source?:string;startFrame:number;frames:number};
export type Shot={
    version:1;task:'shot'|'vfx';width:number;height:number;frames:number;cuts:Cut[];
    camera:Camera;foreground:'leaf'|'none';overlay?:string;mask?:string;depth?:string;
    opacity:number;foregroundDepth:number;effectStart:number;effectEnd:number;
    master:boolean;maxBytes:number;key?:{rgb:string;tolerance:number;softness:number};
    track?:{x:number;y:number;radius:number}
};

export function requireShot(ok:unknown,reason:string):asserts ok {
    if(!ok)throw new Error(reason);
}

function record(value:unknown,keys:string[]):Record<string,unknown> {
    requireShot(value!==null && typeof value==='object' && !Array.isArray(value) &&
        Object.keys(value).every(key=>keys.includes(key)),'Unsupported shot property');
    return value as Record<string,unknown>;
}

function integer(n:unknown,min:number,max:number):number {
    requireShot(typeof n==='number' && Number.isSafeInteger(n) && n>=min && n<=max,'Invalid integer or range');
    return n;
}

function fraction(n:unknown):number {
    requireShot(typeof n==='number' && Number.isFinite(n) && n>=0 && n<=1,'Invalid fraction');
    return n;
}

function source(value:unknown):string {
    requireShot(typeof value==='string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,89}\.(?:png|jpe?g|mp4)$/i.test(value) &&
        !value.includes('..'),'Expected a staged PNG, JPEG or MP4 basename');
    return value;
}

function optionalSource(value:unknown) {
    return value===undefined?undefined:source(value);
}
const optional=(v:unknown,fallback:unknown)=>v===undefined?fallback:v;

export function parseShot(input:unknown):Shot {
    const b=record(input,['version','task','width','height','source','cuts','frames','startFrame','camera',
        'foreground','overlay','mask','depth','opacity','foregroundDepth','effectStart','effectEnd','master','maxBytes','key','track']);
    requireShot(b.version===1 && (b.task==='shot'||b.task==='vfx'),'Invalid shot contract');
    const width=integer(optional(b.width,512),256,1280);
    const height=integer(optional(b.height,320),256,720);
    requireShot(width%16===0 && height%16===0,'Dimensions must be multiples of 16');
    const cuts:Cut[]=[];
    if(b.cuts!==undefined){
        requireShot(Array.isArray(b.cuts) && b.cuts.length>0 && b.cuts.length<=8 &&
            b.source===undefined && (b.startFrame===undefined||b.startFrame===0),'Choose one source or up to eight cuts');
        for(const x of b.cuts){
            const r=record(x,['source','startFrame','frames']);
            cuts.push({source:source(r.source),startFrame:integer(optional(r.startFrame,0),0,3599),frames:integer(r.frames,1,240)});
        }
    }else{
        cuts.push({source:optionalSource(b.source),startFrame:integer(optional(b.startFrame,0),0,3599),
            frames:integer(optional(b.frames,96),24,240)});
    }
    const frames=integer(cuts.reduce((n,c)=>n+c.frames,0),24,240);
    requireShot(b.frames===undefined || b.frames===frames,'Delivery length must match all cuts');
    for(const c of cuts)requireShot(c.startFrame===0 || /\.mp4$/i.test(c.source??''),'Only video has a source frame offset');
    const camera=optional(b.camera,cuts[0]?.source?'locked':'push');
    requireShot(camera==='locked'||camera==='push'||camera==='pan','Unsupported camera');
    const overlay=optionalSource(b.overlay);
    const foreground=optional(b.foreground,overlay?'none':'leaf');
    requireShot((foreground==='leaf'&&!overlay)||foreground==='none','Choose one foreground');
    const mask=b.mask==='auto'?'auto':optionalSource(b.mask),depth=b.depth==='auto'?'auto':optionalSource(b.depth);
    requireShot(mask!=='auto' || !!overlay,'Automatic segmentation requires an overlay');
    requireShot(depth!=='auto' || !!cuts[0]?.source,'The built-in scene already supplies analytic depth');
    requireShot((overlay||foreground==='leaf') || !(mask||depth||b.opacity!==undefined||b.foregroundDepth!==undefined||
        b.effectStart!==undefined||b.effectEnd!==undefined),'Effects need a foreground');
    const effectStart=integer(optional(b.effectStart,0),0,frames-1);
    const effectEnd=integer(optional(b.effectEnd,frames),effectStart+1,frames);
    let key:Shot['key'],track:Shot['track'];
    if(b.key!==undefined){
        const k=record(b.key,['rgb','tolerance','softness']);
        requireShot(overlay && typeof k.rgb==='string' && /^#[a-fA-F0-9]{6}$/.test(k.rgb),'Keying needs an overlay and RGB key');
        key={rgb:k.rgb,tolerance:fraction(optional(k.tolerance,.16)),softness:fraction(optional(k.softness,.12))};
        requireShot(key.softness>0 && key.tolerance+key.softness<=1,'Invalid key range');
    }
    if(b.track!==undefined){
        const a=record(b.track,['x','y','radius']);
        requireShot(overlay && camera==='locked' && cuts.length===1 && /[.]mp4$/i.test(cuts[0].source??''),
            'Track an overlay on one locked video plate');
        track={x:integer(a.x,8,width-9),y:integer(a.y,8,height-9),radius:integer(optional(a.radius,8),1,16)};
    }
    const master=optional(b.master,true);
    requireShot(typeof master==='boolean','Invalid master selection');
    return {version:1,task:b.task,width,height,cuts,frames,camera,foreground,overlay,mask,depth,
        opacity:fraction(optional(b.opacity,1)),foregroundDepth:fraction(optional(b.foregroundDepth,.72)),
        effectStart,effectEnd,key,track,master,maxBytes:integer(optional(b.maxBytes,deliveryLimit),1024,deliveryLimit)};
}

/** Renderable without touching the original request, including the built-in scene and clean plates. */
export function recipe(s:Shot){
    const {cuts,opacity,foregroundDepth,effectStart,effectEnd,...base}=s;
    return {...base,...(cuts[0].source&&{cuts}),
        ...((s.foreground==='leaf'||s.overlay)&&{opacity,foregroundDepth,effectStart,effectEnd})};
}

export function digest(data:Uint8Array){return createHash('sha256').update(data).digest('hex')}

export function inputFile(root:string,name:string,max=64*MiB) {
    requireShot(basename(name)===name && name!=='.' && name!=='..','Invalid local filename');
    const fd=openSync(join(root,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try{
        const stat=fstatSync(fd);
        requireShot(stat.isFile() && stat.nlink===1 && stat.size>=1 && stat.size<=max,'Invalid staged file');
        const b=Buffer.alloc(stat.size);
        let offset=0;
        while(offset<b.length) {
            const n=readSync(fd,b,offset,b.length-offset,offset);
            requireShot(n>0,'Incomplete input');
            offset+=n;
        }
        const after=fstatSync(fd);
        requireShot(stat.size===after.size && stat.ctimeMs===after.ctimeMs,'Input changed');
        return b;
    }finally{closeSync(fd)}
}

export function jobPaths<T>(args:string[],parse:(data:unknown)=>T) {
    requireShot(args.length===4 && args[0]==='--request' && args[2]==='--output','Expected --request FILE --output DIRECTORY');
    const file=resolve(args[1]),out=resolve(args[3]),root=dirname(file);
    requireShot(root===realpathSync(root) && dirname(out)===realpathSync(dirname(out)) && out!==file,'Use canonical job paths');
    const request=parse(JSON.parse(inputFile(root,basename(file),16*1024).toString('utf8')));
    return {request,root,out,parent:dirname(out)};
}
