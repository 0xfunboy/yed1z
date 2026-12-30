import {parseArgs} from 'node:util';
import {readFileSync,writeFileSync,mkdirSync,lstatSync,realpathSync,rmSync,renameSync,chmodSync,statfsSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {ensure,Studio3dError} from '../studio3d/types.ts';
import {runStudio3d} from '../studio3d/index.ts';
import {studioScene} from './scene.ts';
import {hash,isolated,notices,trusted,type Mount} from './tools.ts';

function member(file:string,maxMiB:number){
    const s=lstatSync(file);
    ensure(s.isFile()&&s.nlink===1&&s.size>0&&s.size<=maxMiB*1024**2&&realpathSync(file)===file,'Invalid output file');
    return s.size;
}
function validate(source:string,validator:string,name:string){
    const script=`
const bytes=require('node:fs').readFileSync('/model.glb');
require('/tools/index.js').validateBytes(bytes,{uri:'model.glb',maxIssues:128,writeTimestamp:false}).then(
    report=>process.stdout.write(JSON.stringify(report))
).catch(()=>{process.exitCode=1;});`;
    const report=JSON.parse(isolated('Khronos validation',['/node','--eval',script],[
        [process.execPath,'/node'],[join(source,name),'/model.glb'],[join(validator,'index.js'),'/tools/index.js'],
        [join(validator,'gltf_validator.dart.js'),'/tools/gltf_validator.dart.js']
    ]));
    ensure(report.issues?.numErrors===0&&report.issues.numWarnings===0,'Resolve glTF errors and warnings before delivery');
    return report;
}

// Rehydrate only the fixed files written by this worker in the current job.
function gameKit(kit:string,source:string,work:string,out:string){
    const project=join(work,'project'),build=join(work,'build');
    mkdirSync(project);mkdirSync(build);
    const archive=readFileSync(join(source,'game.zip'));
    const expected=new Set(['asset.glb','character.glb','quay.gd','quay.tscn','project.godot','test.gd','export_presets.cfg']);
    for(let i=0;archive.readUInt32LE(i)===0x04034b50;){
        const start=i+30,offset=start+archive.readUInt16LE(i+26),end=offset+archive.readUInt32LE(i+18);
        ensure(archive.readUInt16LE(i+8)===0&&archive.readUInt16LE(i+28)===0&&end<=archive.length,'Unexpected generated project layout');
        const name=archive.toString('utf8',start,offset);
        if(expected.delete(name))writeFileSync(join(project,name),archive.subarray(offset,end),{flag:'wx'});
        i=end;
    }
    ensure(!expected.size,'Incomplete Godot sources');
    const read:Mount[]=[[join(kit,'godot'),'/tools/godot'],[join(kit,'linux_release.x86_64'),
        '/profile/.local/share/godot/export_templates/4.5.1.stable/linux_release.x86_64']];
    const write:Mount[]=[[project,'/project'],[build,'/out']];
    const run=(label:string,args:string[])=>isolated('Godot '+label,['/tools/godot','--headless',...args],read,write,'/project');
    run('import',['--import']);
    ensure(run('playtest',['--script','test.gd']).includes('STUDIO_3D_PLAYTEST_OK'),'Gameplay test did not finish');
    run('Linux export',['--export-release','Linux','/out/Lantern.x86_64']);
    const exe=join(build,'Lantern.x86_64');
    member(exe,180);
    const check=isolated('Linux startup',['/game','--headless','--quit-after','10'],[[exe,'/game']]);
    ensure(check.includes('Godot Engine v4.5.1'),'Unexpected Godot startup');
    chmodSync(exe,0o700);
    renameSync(exe,join(out,'Lantern.x86_64'));
}

function orbit(kit:string,video:string,source:string,work:string,out:string,frames:number,size:number,actor:boolean,prop:boolean){
    const render=join(work,'render'),dir=join(render,'frames'),film=join(work,'film');
    mkdirSync(render);mkdirSync(dir);mkdirSync(film);
    const log=isolated('Blender CPU turntable',['/blender/blender','--background','--factory-startup','--disable-autoexec',
        '--threads','2','--python-exit-code','17','--python-expr',studioScene(frames,size,actor,prop)],
        [[join(kit,'blender'),'/blender'],[source,'/input']],[[render,'/out']],'/tmp',730000);
    ensure(log.includes('BLENDER_DOCUMENT_READY')&&log.includes('BLENDER_FRAMES_READY'),'Blender validation did not complete');
    const document=join(render,'lantern.blend');
    member(document,128);
    for(let i=1;i<=frames;i++)member(join(dir,'orbit-'+String(i).padStart(4,'0')+'.png'),8);
    const encode=['/tools/ffmpeg','-nostdin','-v','error','-xerror','-threads','2','-framerate','12','-start_number','1',
        '-i','/frames/orbit-%04d.png','-an','-frames:v',String(frames),'-c:v','libx264','-threads','2','-crf','16','-pix_fmt','yuv420p',
        '-movflags','+faststart','-map_metadata','-1','/out/turntable.mp4'];
    isolated('turntable encoding',encode,[[join(video,'ffmpeg'),'/tools/ffmpeg'],[dir,'/frames']],[[film,'/out']]);
    const file=join(film,'turntable.mp4');
    member(file,96);
    const probe=JSON.parse(isolated('video verification',['/tools/ffprobe','-v','error','-count_frames','-show_streams','-of','json','/film.mp4'],
        [[join(video,'ffprobe'),'/tools/ffprobe'],[file,'/film.mp4']]));
    const stream=probe.streams[0];
    ensure(probe.streams.length===1&&stream.codec_name==='h264'&&Number(stream.nb_read_frames)===frames&&stream.width===size&&
        stream.height===size&&stream.avg_frame_rate==='12/1','Incomplete turntable');
    renameSync(file,join(out,'turntable.mp4'));renameSync(document,join(out,'lantern.blend'));
    renameSync(join(dir,'orbit-0001.png'),join(out,'poster.png'));
}

async function main(){
    process.umask(0o077);
    const {values:v}=parseArgs({options:{request:{type:'string'},output:{type:'string'},kit:{type:'string'},
        video:{type:'string'},validator:{type:'string'},frames:{type:'string'},size:{type:'string'}}});
    ensure(v.request&&v.output&&v.kit&&v.video&&v.validator,'Use --request --output --kit --video --validator [--frames] [--size]');
    const out=resolve(v.output),source=join(out,'source'),work=join(out,'.work');
    const frames=Number(v.frames??36),size=Number(v.size??512);
    ensure(Number.isInteger(frames)&&frames>=12&&frames<=60&&[384,512,640].includes(size),'Choose 12 to 60 frames and 384, 512 or 640 pixels');
    ensure(realpathSync(dirname(out))===dirname(out),'The output parent must be canonical');
    const free=statfsSync(dirname(out));
    ensure(free.bsize*free.bavail>=2**30,'One GiB of scratch space is required');
    const kit=resolve(v.kit),video=resolve(v.video),validator=resolve(v.validator);
    mkdirSync(out);
    try{
        const generation=await runStudio3d(v.request,source);
        const game=generation.task==='game';
        ensure(generation.task!=='inspect','Select asset, character or game for a render');
        const tools=trusted(kit,video,validator,game);
        const glbs=generation.files.filter(f=>f.path.endsWith('.glb'));
        const validation=Object.fromEntries(glbs.map(f=>[f.path,validate(source,validator,f.path)]));
        mkdirSync(work);
        if(game){gameKit(kit,source,work,out);notices(kit,work,out);}
        orbit(kit,video,source,work,out,frames,size,generation.task!=='asset',generation.task!=='character');
        rmSync(work,{force:true,recursive:true});
        const files=['lantern.blend','turntable.mp4','poster.png',...(game?['Lantern.x86_64','Godot-notices.txt']:[])].map(name=>{
            const file=join(out,name);
            return {name,bytes:member(file,180),sha256:hash(file)};
        });
        const report={version:1,generation,validation,tools,frames,size,fps:12,cpu:true,gameplayTest:game,files};
        writeFileSync(join(out,'validation.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
        process.stdout.write(JSON.stringify(report)+'\n');
    }catch(error){rmSync(out,{force:true,recursive:true});throw error;}
}
main().catch(error=>{
    process.stderr.write((error instanceof Studio3dError?error.message:'Studio build failed. Check canonical paths, tools and file permissions.')+'\n');
    process.exitCode=1;
});
