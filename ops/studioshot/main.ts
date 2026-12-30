import {createHash} from 'node:crypto';
import {createReadStream,lstatSync,mkdirSync,mkdtempSync,renameSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {archive} from './archive.ts';
import {encodePreview,readLayer,stageSources,stopTools,verifyExr,versions} from './codec.ts';
import {estimate} from './vision.ts';
import {compose} from './composite.ts';
import {digest,fps,jobPaths,parseShot,recipe,requireShot} from './contract.ts';
import {place,tracker,type Position} from './effects.ts';
import {channels,exr} from './exr.ts';
import {view} from './proxy.ts';
import {review,witness} from './quality.ts';

const json=(data:unknown)=>Buffer.from(JSON.stringify(data,null,2)+'\n');
type Layer=ReturnType<typeof readLayer>;
async function take(layer:Layer){
    if(!layer)return;
    const next=await layer.next();
    requireShot(!next.done,'Layer ended before the cut');
    return next.value;
}
async function end(layer:Layer){
    requireShot(!layer||(await layer.next()).done,'Unconsumed layer');
}
async function fileRecord(root:string,path:string){
    const hash=createHash('sha256');
    let bytes=0;
    for await(const chunk of createReadStream(join(root,path))){
        bytes+=chunk.length;
        hash.update(chunk);
    }
    requireShot(bytes>0 && bytes===statSync(join(root,path)).size,'Output size changed');
    return {path,bytes,sha256:hash.digest('hex')};
}

async function run(){
    process.umask(0o077);
    const {root,request:s,out,parent}=jobPaths(process.argv.slice(2),parseShot);
    requireShot(!lstatSync(out,{throwIfNoEntry:false}),'Choose a new output directory');
    const tools=versions();
    const temp=mkdtempSync(join(parent,'.shot-'));
    const stage=join(temp,'publish');
    let master:ReturnType<typeof archive>|undefined;
    let cancelled=false;
    const cancel=()=>{cancelled=true;stopTools()};
    process.once('SIGINT',cancel);process.once('SIGTERM',cancel);
    try{
        mkdirSync(stage,{mode:0o700});
        const inputs=stageSources(root,temp,s);
        const automatic=s.depth==='auto'?await estimate(s,inputs,()=>cancelled):undefined;
        const segmented=s.mask==='auto'?await estimate({...s,camera:'locked',
            cuts:[{source:s.overlay,startFrame:0,frames:s.frames}]},inputs,()=>cancelled,true):undefined;
        const layer=(name?:string)=>readLayer(name?inputs.get(name):undefined,s);
        const follow=tracker(s),mask=layer(s.mask),depth=layer(s.depth),overlay=layer(s.overlay);
        const preview=join(stage,'preview.mp4');
        const encoder=encodePreview(preview,s);
        const expected:Buffer[]=[];
        const index:{index:number;cut:number;sourceFrame:number;coverage:number;track?:Position;camera:ReturnType<typeof view>;
            rgbSha256:string;exrSha256?:string}[]=[];
        const masterChecks=s.master?[0,Math.floor(s.frames/2),s.frames-1]:[];
        if(s.master)master=archive(join(stage,'master.zip'),s.maxBytes);
        let i=0;
        for(const [cut,segment] of s.cuts.entries()){
            const src=segment.source?inputs.get(segment.source):undefined;
            const stream=readLayer(src,s,segment.startFrame,segment.frames);
            for(let j=0;j<segment.frames;j++){
                requireShot(!cancelled,'Cancelled');
                const image=await take(stream);
                const track=image?follow?.(image):undefined;
                const subject=await take(overlay),matte=segmented?segmented.frame(i):await take(mask);
                const result=compose(s,i,{image,imageTransfer:src?.transfer,
                    overlay:subject?place(subject,s,track,s.key):undefined,
                    overlayTransfer:s.overlay?inputs.get(s.overlay)?.transfer:undefined,
                    depth:automatic?automatic.frame(i):await take(depth),matte:matte?place(matte,s,track):undefined});
                expected.push(witness(result.output,s,3));
                await encoder.frame(result.output);
                const data=master?exr(s.width,s.height,result.planes):undefined;
                if(data && masterChecks.includes(i))verifyExr(temp,data,s,result.planes);
                if(data)master!.add('frames/F'+String(i).padStart(4,'0')+'.exr',data);
                index.push({index:i,cut,sourceFrame:src?.video?segment.startFrame+j:src?0:i,coverage:result.coverage,track,
                    camera:view(s,i),rgbSha256:digest(result.output),exrSha256:data?digest(data):undefined});
                i++;
            }
            await end(stream);
        }
        await end(overlay);await end(mask);await end(depth);
        await encoder.finish();
        const {contact,report,hashes}=await review(s,preview,expected);
        const frameList=index.map((entry,j)=>({...entry,decodedSha256:hashes[j]}));
        const edit=json({version:1,recipe:recipe(s),tools,depthModel:automatic?.report,maskModel:segmented?.report,inputs:Array.from(inputs.values(),asset=>({
            name:asset.name,sha256:asset.sha256,bytes:asset.bytes,width:asset.width,height:asset.height,
            frames:asset.count,transfer:asset.transfer,matrix:asset.matrix
        })),timeline:{fps,start:0,endExclusive:s.frames,cameraTime:'delivery',sourceTime:'cut'},
            colour:{preview:'sRGB / BT.709 matrix / limited range',working:'linear RGB / Rec.709 primaries',
                unknownTransfer:'assume sRGB',primaryAlpha:'display over black',matte:'luma times alpha',depth:'relative 0 far, 1 near'},
            master:s.master?{channels,format:'OpenEXR ZIP HALF',composition:'effect.rgb + (1 - effect.A) * plate.rgb'}:null,
            verification:{...report,masterChecks},frames:frameList});
        writeFileSync(join(stage,'edit.json'),edit,{flag:'wx'});
        writeFileSync(join(stage,'contact.png'),contact,{flag:'wx'});
        if(master){
            master.add('edit.json',edit);
            master.finish();
        }
        const names=['preview.mp4','contact.png','edit.json',...(master?['master.zip']:[])];
        const files=await Promise.all(names.map(name=>fileRecord(stage,name)));
        requireShot(files.reduce((n,f)=>n+f.bytes,0)<=s.maxBytes,'Delivery exceeds byte budget');
        requireShot(!cancelled && !lstatSync(out,{throwIfNoEntry:false}),'Publication cancelled');
        renameSync(stage,out);
        return {version:1,task:s.task,files,report:{...report,masterChecks,depthModel:automatic?.report,maskModel:segmented?.report}};
    }finally{
        stopTools();
        master?.close();
        rmSync(temp,{recursive:true,force:true});
        process.removeListener('SIGINT',cancel);process.removeListener('SIGTERM',cancel);
    }
}

run().then(result=>process.stdout.write(JSON.stringify(result)+'\n')).catch(e=>{
    const message=e instanceof Error && e.constructor===Error && !('code' in e) && /^[\w ,.-]{1,100}$/.test(e.message)
        ?e.message:'Shot request or local processing failed';
    process.stderr.write(message+'\n');
    process.exitCode=1;
});
