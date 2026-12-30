import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {existsSync,readFileSync,readdirSync,mkdtempSync,writeFileSync,mkdirSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {crc32,inflateSync} from 'node:zlib';
import {setTimeout as delay} from 'node:timers/promises';
import {digest,parseShot} from '../ops/studioshot/contract.ts';
import {compose} from '../ops/studioshot/composite.ts';
import {png} from '../ops/studioshot/archive.ts';
import {material} from '../ops/studioshot/material.ts';

const toolRoot=resolve(import.meta.dirname,'../ops/studioshot');
const shot={version:1,task:'shot',width:256,height:256,frames:24,master:false};
const bin=process.env.YED1Z_SHOT_BIN;
const kit=process.env.YED1Z_SHOT_DEPTH_DIR;
const needVideo=!bin && 'Set YED1Z_SHOT_BIN to a verified FFmpeg kit to test real video';
const needModels=needVideo||(!kit && 'Set YED1Z_SHOT_DEPTH_DIR to the reviewed Linux CPU model kit');
const environment={LANG:'C',YED1Z_SHOT_BIN:bin,YED1Z_SHOT_DEPTH_DIR:kit};
function fixture(t:TestContext){
    const dir=mkdtempSync(join(tmpdir(),'shot-qa-'));
    const input=join(dir,'in'),output=join(dir,'out'),request=join(input,'request.json');
    mkdirSync(input);mkdirSync(output);
    t.after(()=>rmSync(dir,{recursive:true,force:true}));
    function command(name:string,params:object,worker='main'){
        writeFileSync(request,JSON.stringify(params));
        return [join(toolRoot,worker+'.ts'),'--request',request,'--output',join(output,name)];
    }
    function run(name:string,params:object,worker='main',reject=false,env=environment){
        const result=spawnSync(process.execPath,command(name,params,worker),{env,encoding:'utf8',timeout:90000});
        assert.equal(result.signal,null);
        assert.equal(result.status,reject?1:0,result.stderr);
        assert.equal(readdirSync(output).some(n=>n.startsWith('.')),false);
        if(reject){assert.equal(result.stdout,'');return}
        assert.equal(result.stdout.trim().split('\n').length,1);
        const receipt=JSON.parse(result.stdout);
        const root=join(output,name);
        assert.equal(receipt.files.length,readdirSync(root).length);
        for(const item of receipt.files){
            const bytes=readFileSync(join(root,item.path));
            assert.equal(bytes.length,item.bytes);
            assert.equal(digest(bytes),item.sha256);
        }
        return receipt;
    }
    return {input,output,request,command,run};
}

function video(args:string[],input?:Buffer){
    const result=spawnSync(join(bin!,'ffmpeg'),['-v','error','-nostdin','-threads','1','-filter_threads','1',...args],
        {input,timeout:30000,maxBuffer:16*1024**2});
    assert.equal(result.status,0,result.stderr.toString());
    return result.stdout;
}

function master(zip:Buffer){
    const records=new Map<string,Buffer>();
    let pos=0;
    while(zip.readUInt32LE(pos)===0x04034b50){
        const start=pos+30+zip.readUInt16LE(pos+26);
        const name=zip.toString('utf8',pos+30,start);
        const end=start+zip.readUInt32LE(pos+18);
        const data=zip.subarray(start,end);
        assert.equal(zip.readUInt16LE(pos+8),0);
        assert.equal(crc32(data),zip.readUInt32LE(pos+14));
        assert.equal(records.has(name),false);
        records.set(name,data);
        pos=end;
    }
    assert.equal(zip.readUInt32LE(pos),0x02014b50);
    assert.equal(zip.readUInt32LE(zip.length-22),0x06054b50);
    assert.equal(zip.readUInt16LE(zip.length-12),records.size);
    assert.equal(zip.readUInt32LE(zip.length-6),pos);
    return records;
}

test('Shot CLI preserves the job root when tools are absent or a path already exists',t=>{
    const f=fixture(t);
    const out=join(f.output,'taken');
    symlinkSync(join(f.input,'absent'),out);
    const env={...environment,YED1Z_SHOT_BIN:f.input};
    f.run('taken',shot,'main',true,env);
    f.run('missing',shot,'main',true,env);
    f.run('bad',{...shot,source:'../bad.png'},'main',true,env);
    assert.deepEqual(readdirSync(f.output),['taken']);
});

test('Material produces repeatable, edge-matched glTF maps and rejects unsafe or transparent PNGs',t=>{
    const f=fixture(t);
    const buf=Buffer.alloc(64*48*3);
    for(let i=0;i<buf.length;i++)buf[i]=(i*67+i%97)%256;
    const texture=png(64,48,buf);
    const result=material(texture);
    assert.deepEqual(result,material(texture));
    for(const key of ['albedo','normal','orm'] as const){
        const image=result[key];
        const start=image.indexOf('IDAT')+4;
        const raw=inflateSync(image.subarray(start,start+image.readUInt32BE(start-8)));
        const stride=64*3+1;
        assert.deepEqual(raw.subarray(0,stride),raw.subarray(-stride));
        for(let i=0;i<raw.length;i+=stride){
            assert.deepEqual(raw.subarray(i+1,i+4),raw.subarray(i+stride-3,i+stride));
            if(key==='orm')for(let j=i+3;j<i+stride;j+=3)assert.equal(raw[j],0);
        }
        assert.equal(image.includes('sRGB'),key==='albedo');
    }
    const broken=Buffer.from(texture);
    broken[30]^=1;
    assert.throws(()=>material(broken));
    assert.throws(()=>material(png(32,32,Buffer.alloc(4096),true)));
    assert.throws(()=>material(png(16,16,Buffer.alloc(768))));
    writeFileSync(join(f.input,'tile.png'),texture);
    const receipt=f.run('set',{version:1,task:'material',source:'tile.png',widthCm:20},'textures');
    assert.equal(receipt.report.heightCm,15);
    assert.equal(receipt.files.length,9);
    assert.deepEqual(readFileSync(join(f.output,'set','normal.png')),result.normal);
});

test('Real review encode, independent EXR decode and frame-exact two-cut assembly',{skip:needVideo},t=>{
    const f=fixture(t);
    const receipt=f.run('shot',{...shot,master:true});
    const {report}=receipt;
    assert.equal(report.codec,'h264');
    assert.equal(report.transfer,'iec61966-2-1');
    assert.equal(report.frames,24);
    assert.equal(report.fps,24);
    assert.equal(report.decodedFrames,24);
    assert.ok(report.distinctDecodedFrames>=12);
    assert.equal(report.contactFrames.length,8);
    assert.equal(report.durationMs,1000);
    assert.deepEqual(report.masterChecks,[0,12,23]);
    const dir=join(f.output,'shot');
    const records=master(readFileSync(join(dir,'master.zip')));
    assert.equal(records.size,25);
    assert.deepEqual(records.get('edit.json'),readFileSync(join(dir,'edit.json')));
    const edit=JSON.parse(records.get('edit.json')!.toString());
    assert.deepEqual(parseShot(edit.recipe),parseShot({...shot,master:true}));
    for(const frame of edit.frames){
        const bytes=records.get('frames/F'+String(frame.index).padStart(4,'0')+'.exr')!;
        assert.equal(digest(bytes),frame.exrSha256);
        if([0,12,23].includes(frame.index)){
            const path=join(f.input,'check.exr');
            writeFileSync(path,bytes);
            video(['-xerror','-i',path,'-f','null','-']);
        }
    }
    writeFileSync(join(f.input,'plate.mp4'),readFileSync(join(dir,'preview.mp4')));
    f.run('edit',{...shot,foreground:'none',cuts:[
        {source:'plate.mp4',frames:12,startFrame:12},{source:'plate.mp4',frames:12}]});
    const assembly=JSON.parse(readFileSync(join(f.output,'edit','edit.json'),'utf8'));
    assert.equal(parseShot(assembly.recipe).foreground,'none');
    const decoded=video(['-i',join(dir,'preview.mp4'),'-vf','format=rgba','-f','rawvideo','-threads','1','pipe:1']);
    const stride=256*256*4;
    assert.equal(decoded.length,24*stride);
    for(let i=0;i<24;i++){
        const src=(i+12)%24;
        assert.equal(assembly.frames[i].sourceFrame,src);
        const raw=decoded.subarray(src*stride,(src+1)*stride);
        const pixels=Buffer.alloc(256*256*3);
        for(let p=0;p<256**2;p++)raw.copy(pixels,p*3,p*4,p*4+3);
        assert.equal(digest(pixels),assembly.frames[i].rgbSha256);
    }
    f.run('overrun',{...shot,source:'plate.mp4',startFrame:1},'main',true);
    f.run('budget',{...shot,master:true,maxBytes:1024},'main',true);
    f.run('shot',shot,'main',true);
    assert.deepEqual(readdirSync(f.output).sort(),['edit','shot']);
});

test('Tracking on decoded frames, keying, depth holdouts and timed masks remain aligned',{skip:needVideo},t=>{
    const f=fixture(t);
    const area=256**2;
    const source=Buffer.alloc(area*3*24);
    for(let frame=0;frame<24;frame++)for(let y=-8;y<=8;y++)for(let x=-8;x<=8;x++){
        const offset=(frame*area+(72+y)*256+68+frame*2+x)*3;
        source.fill((x*43+y*67+x*y*29)&255,offset,offset+3);
    }
    const plate=join(f.input,'plate.mp4');
    video(['-f','rawvideo','-s','256x256','-pix_fmt','rgb24','-framerate','24','-i','pipe:0',
        '-an','-pix_fmt','yuv420p','-c:v','libx264','-threads','1','-crf','8',plate],source);
    const overlay=Buffer.alloc(area*3,Buffer.from([0,255,0]));
    for(let y=70;y<74;y++)overlay.fill(Buffer.from([255,0,0]),(y*256+66)*3,(y*256+70)*3);
    writeFileSync(join(f.input,'key.png'),png(256,256,overlay));
    writeFileSync(join(f.input,'matte.png'),png(256,256,Buffer.alloc(area*3,255)));
    const depth=Buffer.alloc(area*3);
    for(let y=70;y<74;y++)depth.fill(255,(y*256+80)*3,(y*256+88)*3);
    writeFileSync(join(f.input,'near.png'),png(256,256,depth));
    const params={...shot,task:'vfx',source:'plate.mp4',overlay:'key.png',mask:'matte.png',depth:'near.png',
        key:{rgb:'#00ff00'},track:{x:68,y:72,radius:5},effectStart:2,effectEnd:23};
    f.run('keyed',params);
    const {frames}=JSON.parse(readFileSync(join(f.output,'keyed','edit.json'),'utf8'));
    assert.equal(frames[0].coverage,0);
    assert.equal(frames[3].coverage,16);
    assert.equal(frames[8].coverage,0);
    assert.equal(frames[20].coverage,16);
    assert.equal(frames[23].coverage,0);
    for(let i=0;i<24;i++)assert.equal(frames[i].track.dx,i*2);
    f.run('lost',{...params,track:{x:20,y:20}},'main',true);
    assert.equal(existsSync(join(f.output,'lost')),false);
});

test('Cancellation leaves no review, master or staging directory',{skip:needVideo,timeout:20000},async t=>{
    const f=fixture(t);
    const args=f.command('stopped',{...shot,frames:240,master:true});
    const child=spawn(process.execPath,args,{env:environment,stdio:'ignore'});
    const ended=once(child,'close');
    try{
        for(let i=0;i<250 && !readdirSync(f.output).some(n=>n.startsWith('.shot-'));i++)await delay(20);
        assert.ok(readdirSync(f.output).some(n=>n.startsWith('.shot-')));
        child.kill('SIGTERM');
        const [code]=await ended;
        assert.equal(code,1);
        assert.deepEqual(readdirSync(f.output),[]);
    }finally{if(child.exitCode===null)child.kill('SIGKILL')}
});

test('Pinned CPU models extract a relative map and an editable cutout without provider access',{skip:needModels},t=>{
    const f=fixture(t);
    const source=png(256,256,compose(parseShot(shot),0,{}).output);
    writeFileSync(join(f.input,'plate.png'),source);
    const params={version:1,width:256,height:256,source:'plate.png'};
    const depth=f.run('depth',{...params,task:'depth'},'depth');
    const mask=f.run('mask',{...params,task:'mask'},'depth');
    assert.equal(depth.report.depthModel.provider,'cpu');
    assert.equal(mask.report.maskModel.model,'U2NETP');
    const subject=video(['-i',join(f.output,'mask','subject.png'),'-pix_fmt','rgba','-f','rawvideo','-threads','1','pipe:1']);
    assert.ok(subject[(128*256+128)*4+3]>200);
    assert.ok(subject[3]<5);
    const maps=video(['-i',join(f.output,'depth','depth.png'),'-pix_fmt','gray','-f','rawvideo','-threads','1','pipe:1']);
    assert.ok(maps[128*256+128]>maps[0]+70);
    const auto={...shot,...params,task:'vfx',depth:'auto',mask:'auto',overlay:'plate.png'};
    const both=f.run('both',auto);
    assert.equal(both.report.depthModel.ranges[0].inferences,1);
    assert.equal(both.report.maskModel.ranges[0].inferences,1);
    assert.equal(both.report.decodedFrames,24);
    writeFileSync(join(f.input,'model_quantized.onnx'),'invalid');
    f.run('bad',auto,'main',true,{...environment,YED1Z_SHOT_DEPTH_DIR:f.input});
    assert.equal(existsSync(join(f.output,'bad')),false);
});
