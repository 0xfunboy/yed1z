import {spawn} from 'node:child_process';
import {lstat,readFile} from 'node:fs/promises';
import {join} from 'node:path';

const fps=24;

async function command(dir:string,program:'ffmpeg'|'ffprobe'|'zip',args:string[],signal:AbortSignal){
    signal.throwIfAborted();
    const lib=join(import.meta.dirname,'ffmpeg/usr');
    const bin=program==='zip'?'/usr/bin/zip':join(lib,'bin',program);
    const child=spawn('/usr/bin/setpriv',['--pdeathsig','KILL','--',bin,...args],{
        cwd:dir,stdio:['ignore','pipe',process.env.YED1Z_MEDIA_DIAG==='1'?'inherit':'ignore'],
        env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8',LD_LIBRARY_PATH:join(lib,'lib/x86_64-linux-gnu')}
    });
    const cancel=()=>{child.kill('SIGKILL');};
    signal.addEventListener('abort',cancel,{once:true});
    let result='';
    child.stdout!.setEncoding('utf8').on('data',chunk=>{result+=chunk;});
    try {
        const code=await new Promise<number|null>((resolve,reject)=>{
            child.once('error',reject);
            child.once('close',resolve);
        });
        signal.throwIfAborted();
        if(code!==0)throw Error('Failed to run '+program);
        return result;
    } finally {signal.removeEventListener('abort',cancel);}
}

export async function encodeVideo(dir:string,settings:{frames:number;extras:string[]},width:number,height:number,signal:AbortSignal) {
    const {frames,extras}=settings;
    const sequence=Array.from({length:frames},(_,i)=>'asset0_'+String(i+1).padStart(5,'0')+'_.png');
    const files=['clip.mp4'];
    const input=['-nostdin','-v','error','-xerror','-framerate',String(fps),'-start_number','1','-i','asset0_%05d_.png',
        '-frames:v',String(frames),'-an','-pix_fmt','yuv420p','-threads','8'];
    await command(dir,'ffmpeg',[...input,'-c:v','libx264','-crf','18','-movflags','+faststart','clip.mp4'],signal);
    if(extras.includes('ogv')){
        await command(dir,'ffmpeg',[...input,'-c:v','libtheora','-q:v','8','clip.ogv'],signal);
        files.push('clip.ogv');
    }
    for(const file of files) {
        const probe=await command(dir,'ffprobe',['-v','error','-select_streams','v:0','-count_frames','-show_entries',
            'stream=codec_name,width,height,nb_read_frames,r_frame_rate,duration','-of','json',file],signal);
        const stream=JSON.parse(probe).streams[0];
        const mp4=file==='clip.mp4';
        // Theora may omit identical pictures while preserving their presentation time.
        if(stream?.codec_name!==(mp4?'h264':'theora')||stream.width!==width||stream.height!==height||
            stream.r_frame_rate!==fps+'/1'||!(Math.abs(Number(stream.duration)*fps-frames)<0.1)||
            !(Number(stream.nb_read_frames)>0)||(mp4&&Number(stream.nb_read_frames)!==frames))throw Error('Invalid video');
    }
    if(extras.includes('zip')){
        await command(dir,'zip',['-q','-0','-X','frames.zip',...sequence],signal);
        files.push('frames.zip');
    }
    const outputs=[];
    let size=0;
    for(const name of files){
        const path=join(dir,name);
        const stat=await lstat(path);
        size+=stat.size;
        if(!stat.isFile()||size>64*1024**2)throw Error('Invalid video export size');
        outputs.push({name,base64:(await readFile(path,{signal})).toString('base64')});
    }
    return {outputs,metrics:{frames,fps,clip_duration_s:frames/fps}};
}
