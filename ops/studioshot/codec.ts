import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {existsSync,closeSync,openSync,unlinkSync,writeFileSync} from 'node:fs';
import {extname,isAbsolute,join} from 'node:path';
import {digest,fps,inputFile,requireShot} from './contract.ts';
import type {Shot} from './contract.ts';

const env={LANG:'C',PATH:'/usr/bin:/bin',OMP_NUM_THREADS:'1',HOME:'/nonexistent'};
const binaries=process.env.YED1Z_SHOT_BIN||'/usr/bin';
const log=['-hide_banner','-v','error','-max_alloc','134217728'];
const limited=[...log,'-nostdin','-xerror','-filter_threads','1','-filter_complex_threads','1'];
const tools=(name:string)=>join(binaries,name);
const children=new Set<ReturnType<typeof spawn>>();
export function stopTools(){
    // A failed tracker can leave a decoder suspended at yield with unread
    // output. Close the parent descriptors even if the child has exited.
    for(const proc of children){
        proc.stdin?.destroy();
        proc.stdout?.destroy();
        if(proc.exitCode===null && proc.signalCode===null)proc.kill('SIGKILL');
    }
}

export function versions(){
    requireShot(isAbsolute(binaries),'Missing absolute tool directory');
    return ['ffprobe','ffmpeg'].map(name=>{
        const result=spawnSync(tools(name),['-version'],{env,timeout:5000,maxBuffer:16384});
        requireShot(result.status===0,'Local video tool unavailable');
        return result.stdout.toString('utf8').split('\n')[0].slice(0,128);
    });
}

type Probe={streams:{codec_name:string;codec_type:string;width:number;height:number;nb_frames?:string;
    avg_frame_rate?:string;r_frame_rate?:string;pix_fmt?:string;time_base?:string;color_space?:string;
    color_transfer?:string;color_primaries?:string;color_range?:string;sample_aspect_ratio?:string;
    side_data_list?:{rotation?:number}[]}[];frames?:{best_effort_timestamp?:number;duration?:number}[]};
type Input={name:string;path:string;format:string;bytes:number;sha256:string;video:boolean;width:number;height:number;
    transfer:string;matrix:string;count:number};

function inputOptions(format:string) {
    // Limit codecs and use an already-open descriptor. No filename or URL from a request reaches FFmpeg.
    return ['-protocol_whitelist','fd','-codec_whitelist','png,mjpeg,h264,hevc,vp9,av1,libdav1d,exr',
        '-max_pixels','16777216','-threads','1','-f',format,'-fd','3','-i','fd:'];
}
function probe(path:string,format:string,frameList=false):Probe {
    const fd=openSync(path,'r');
    try{
        const args=[...log,...inputOptions(format),'-of','json','-show_entries',
            'stream=codec_type,codec_name,width,height,nb_frames,r_frame_rate,avg_frame_rate,time_base,pix_fmt,color_space,color_transfer,color_primaries,color_range,sample_aspect_ratio:stream_side_data=rotation'+
            (frameList?':frame=best_effort_timestamp,duration':'')];
        const p=spawnSync(tools('ffprobe'),args,{env,timeout:30000,maxBuffer:1024*1024,
            stdio:['ignore','pipe','pipe',fd]});
        requireShot(p.status===0,'Unrecognized or corrupt media');
        return JSON.parse(p.stdout.toString('utf8'));
    }finally{closeSync(fd)}
}

function timing(data:Probe,frames:number){
    const stream=data.streams[0],items=data.frames??[];
    const [a,b]=(stream.time_base??'').split('/').map(Number);
    const step=b/a/fps;
    requireShot(stream.avg_frame_rate==='24/1' && stream.r_frame_rate==='24/1' && Number.isSafeInteger(step) && step>0 &&
        Number(stream.nb_frames)===frames && items.length===frames &&
        items.every((f,i)=>f.best_effort_timestamp===i*step && (f.duration===undefined || f.duration===step)),
        'Expected contiguous 24 fps video starting at zero');
}

export function inspectPreview(path:string,s:Shot){
    const data=probe(path,'mov',true);
    requireShot(data.streams.length===1,'Unexpected output stream');
    const v=data.streams[0];
    requireShot(v.codec_name==='h264' && v.codec_type==='video' && v.width===s.width && v.height===s.height &&
        v.pix_fmt==='yuv420p' && v.color_space==='bt709' && v.color_transfer==='iec61966-2-1' &&
        v.color_primaries==='bt709' && v.color_range==='tv','Encoded dimensions, codec or colour mismatch');
    timing(data,s.frames);
    return {width:v.width,height:v.height,frames:data.frames!.length,fps:Number(v.avg_frame_rate!.split('/')[0]),
        codec:v.codec_name,format:v.pix_fmt,transfer:v.color_transfer,matrix:v.color_space};
}

/** Exercise a separate decoder and check every combined HALF channel on selected frames. */
export function verifyExr(temp:string,bytes:Buffer,s:Shot,planes:Uint16Array[]){
    const path=join(temp,'check.exr');
    writeFileSync(path,bytes,{flag:'wx'});
    const fd=openSync(path,'r');
    const pixels=s.width*s.height;
    try{
        const args=[...limited,...inputOptions('exr_pipe'),'-frames:v','1','-pix_fmt','gbrpf16le',
            '-threads','1','-f','rawvideo','pipe:1'];
        const result=spawnSync(tools('ffmpeg'),args,{env,timeout:15000,maxBuffer:6*pixels+16384,
            stdio:['ignore','pipe','pipe',fd]});
        requireShot(result.status===0 && result.stdout.length===pixels*6,'Could not decode master');
        let offset=0;
        for(const channel of [1,0,2]){
            for(const ref of planes[channel]){
                const bits=result.stdout.readUInt16LE(offset);
                const exponent=bits>>10,fraction=bits&1023;
                const actual=exponent===0?fraction/16777216:(1024+fraction)*2**(exponent-25);
                requireShot(Math.abs(actual-ref/65535)<=.00025,'Master colour mismatch');
                offset+=2;
            }
        }
    }finally{closeSync(fd);unlinkSync(path)}
}

export function stageSources(job:string,temp:string,s:Shot) {
    const sources=new Map<string,Input>();
    let total=0;
    for(const name of new Set([...s.cuts.map(c=>c.source),s.overlay,s.mask,s.depth])){
        if(!name||name==='auto')continue;
        const b=inputFile(job,name);
        total+=b.length;
        requireShot(total<=192*1024**2,'Source budget exceeded');
        const ext=extname(name).toLowerCase();
        const video=ext==='.mp4',png=ext==='.png';
        const format=video?'mov':png?'png_pipe':'jpeg_pipe';
        requireShot(video?b.subarray(4,8).toString()==='ftyp':png?b.subarray(0,8).toString('hex')==='89504e470d0a1a0a':
            b.subarray(0,3).toString('hex')==='ffd8ff','File signature does not match extension');
        const path=join(temp,'asset-'+sources.size);
        writeFileSync(path,b,{mode:0o600,flag:'wx'});
        const data=probe(path,format,!video);
        const v=data.streams[0];
        requireShot(data.streams.length===1 && v.codec_type==='video' && (video?['h264','hevc','vp9','av1'].includes(v.codec_name):
            v.codec_name===(png?'png':'mjpeg')),'Use a single supported, silent video stream or still');
        requireShot(v.width>=16 && v.height>=16 && v.width<=4096 && v.height<=4096 &&
            !v.side_data_list?.some(i=>i.rotation) && (!v.sample_aspect_ratio || ['1:1','N/A','0:1'].includes(v.sample_aspect_ratio)),
            'Use square pixels without rotation metadata and a supported size');
        requireShot((!v.color_transfer || ['bt709','iec61966-2-1','unknown'].includes(v.color_transfer)) &&
            (!v.color_primaries || ['bt709','unknown'].includes(v.color_primaries)),
            'Convert the input to SDR Rec.709 before compositing');
        if(!video)requireShot(data.frames?.length===1,'Expected a single decodable image');
        const count=video?Number(v.nb_frames):1;
        if(video) {
            requireShot(Number.isInteger(count) && count>0 && count<=3600 && count*v.width*v.height<=1_000_000_000,'Video decode budget exceeded');
            timing(probe(path,format,true),count);
        }
        if([s.overlay,s.mask,s.depth].includes(name))
            requireShot(v.width===s.width && v.height===s.height && (!video || count===s.frames),'Match effect layers to the output canvas and duration');
        sources.set(name,{name,path,format,bytes:b.length,sha256:digest(b),video,width:v.width,height:v.height,
            transfer:v.color_transfer??'unspecified',matrix:v.color_space??'unspecified',count});
    }
    for(const c of s.cuts){
        if(!c.source)continue;
        const source=sources.get(c.source)!;
        requireShot(!source.video || c.startFrame+c.frames<=source.count,'Trim exceeds source');
    }
    return sources;
}

function track(command:string[],fd?:number) {
    const child=spawn(tools('ffmpeg'),[...limited,...command],{env,stdio:['pipe','pipe','ignore',...(fd===undefined?[]:[fd])],
        timeout:240000,killSignal:'SIGKILL'});
    children.add(child);
    const exit=new Promise<number|null>(ok=>{
        child.once('error',()=>ok(null));
        child.once('close',code=>{children.delete(child);ok(code)});
    });
    child.stdin!.on('error',()=>{}); // child close and final status are authoritative
    return {child,exit};
}

async function *framesOf(path:string,format:string,width:number,height:number,start:number,count:number,still=false) {
    const fd=openSync(path,'r');
    const filters=[...(!still?[`trim=start_frame=${start}:end_frame=${start+count}`]:[]),
        `scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=lanczos`,
        `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black`,'format=rgba'];
    const process=(()=>{
        try{return track([...inputOptions(format),'-map','0:v:0','-an','-sn','-dn','-vf',filters.join(','),
            '-frames:v',String(still?1:count),'-fps_mode','passthrough','-threads','1','-f','rawvideo','pipe:1'],fd)}
        finally{closeSync(fd)}
    })();
    const {child,exit}=process;
    child.stdin!.end();
    const size=width*height*4;
    let n=0,offset=0,buf=Buffer.allocUnsafe(size);
    try{
        for await(const data of child.stdout!){
            const bytes=data as Buffer;
            for(let pos=0;pos<bytes.length;){
                const copied=bytes.copy(buf,offset,pos,pos+size-offset);
                pos+=copied;offset+=copied;
                if(offset===size){
                    n++;
                    requireShot(n<=(still?1:count),'Extra decoded frame');
                    for(let i=0;i<(still?count:1);i++)yield buf;
                    buf=Buffer.allocUnsafe(size);offset=0;
                }
            }
        }
        requireShot(await exit===0 && offset===0 && n===(still?1:count),'Incomplete decode');
    }finally{
        if(child.exitCode===null)child.kill('SIGKILL');
        await exit;
    }
}

export function readLayer(source:Input|undefined,s:Shot,start=0,count=s.frames){
    return source?framesOf(source.path,source.format,s.width,s.height,start,count,!source.video):undefined;
}
export function readPreview(path:string,s:Shot){return framesOf(path,'mov',s.width,s.height,0,s.frames)}

export function encodePreview(path:string,s:Shot){
    requireShot(!existsSync(path),'Output already present');
    const {child,exit}=track(['-protocol_whitelist','pipe','-f','rawvideo','-pix_fmt','rgb24','-s',s.width+'x'+s.height,
        '-framerate',String(fps),'-i','pipe:0','-map','0:v:0','-an','-sn','-dn','-map_metadata','-1',
        '-vf','scale=out_color_matrix=bt709:out_range=tv,format=yuv420p','-colorspace','bt709','-color_primaries','bt709',
        '-color_trc','iec61966-2-1','-color_range','tv','-c:v','libx264','-preset','veryfast','-threads','2','-crf','16',
        '-x264-params','colorprim=bt709:transfer=iec61966-2-1:colormatrix=bt709','-movflags','+faststart','-f','mp4','-n',path]);
    child.stdout!.resume();
    return {
        async frame(bytes:Buffer){
            requireShot(!child.stdin!.destroyed && bytes.length===s.width*s.height*3,'Encoder stopped');
            if(!child.stdin!.write(bytes))
                await Promise.race([once(child.stdin!,'drain'),exit.then(()=>{throw new Error('Encoder exited early')})]);
        },
        async finish(){
            child.stdin!.end();
            requireShot(await exit===0,'Preview encode failed');
        }
    };
}
