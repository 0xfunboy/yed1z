/** Artist-side interchange of one constant-rate hard-cut track. Never dereference a timeline URL. */
import {linkSync,mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {basename,dirname,join,resolve} from 'node:path';
import {digest,fps,inputFile,parseShot,recipe,requireShot,type Shot} from '../studioshot/contract.ts';

type Obj=Record<string,unknown>;
type Asset={name:string;frames:number;sha256:string};
const invalid='Expected one editable 24 fps Studio track';

function object(value:unknown,schema?:string):Obj{
    requireShot(!!value && typeof value==='object' && !Array.isArray(value),invalid);
    const o=value as Obj;
    requireShot(!schema || o.OTIO_SCHEMA===schema,invalid);
    return o;
}

function original(o:Obj){
    requireShot(o.version===1 && Array.isArray(o.inputs),invalid);
    const s=parseShot(o.recipe);
    requireShot(s.cuts.length>=2,invalid);
    const required=new Set([...s.cuts.map(c=>c.source),s.overlay,s.depth,s.mask].filter(n=>n&&n!=='auto'));
    const inputs:Asset[]=[];
    for(const entry of o.inputs){
        const {name,frames,sha256}=object(entry);
        requireShot(typeof name==='string' && required.delete(name) &&
            typeof frames==='number' && Number.isSafeInteger(frames) && frames>0 && frames<=3600 &&
            typeof sha256==='string' && /^[a-f0-9]{64}$/.test(sha256),invalid);
        inputs.push({name,frames,sha256});
    }
    requireShot(!required.size,invalid);
    return {s,inputs};
}

const rational=(value:number)=>({OTIO_SCHEMA:'RationalTime.1',rate:fps,value});
const range=(start:number,length:number)=>({OTIO_SCHEMA:'TimeRange.1',start_time:rational(start),duration:rational(length)});
const item=(type:string,name:string)=>({OTIO_SCHEMA:type,name,metadata:{},source_range:null,effects:[],markers:[],enabled:true});
const span=(source:string,input:Asset)=>/\.mp4$/i.test(source)?input.frames:240;

function timeline(doc:Obj){
    const {s,inputs}=original(doc);
    requireShot(object(doc.timeline).fps===fps && object(doc.timeline).endExclusive===s.frames,invalid);
    const children=s.cuts.map(({source,startFrame,frames},i)=>{
        const input=inputs.find(a=>a.name===source)!;
        const length=span(source!,input);
        requireShot(startFrame+frames<=length,invalid);
        const ref={OTIO_SCHEMA:'ExternalReference.1',name:source,target_url:source,
            available_range:range(0,length),metadata:{yed1z:{sha256:input.sha256,still:!/[.]mp4$/i.test(source!)}}};
        return {...item('Clip.2','Cut '+(i+1)),source_range:range(startFrame,frames),
            media_references:{DEFAULT_MEDIA:ref},active_media_reference_key:'DEFAULT_MEDIA'};
    });
    const track={...item('Track.1','V1'),kind:'Video',children};
    return {OTIO_SCHEMA:'Timeline.1',name:'Studio assembly',global_start_time:rational(0),
        metadata:{yed1z:{version:1,inputs,recipe:recipe(s)}},
        tracks:{...item('Stack.1','tracks'),children:[track]}};
}

function readTime(value:unknown){
    const time=object(value,'RationalTime.1');
    requireShot(time.rate===fps && typeof time.value==='number' && Number.isSafeInteger(time.value) && time.value>=0,invalid);
    return time.value;
}

function readRange(value:unknown){
    const r=object(value,'TimeRange.1');
    return {startFrame:readTime(r.start_time),frames:readTime(r.duration)};
}
function simple(value:unknown,schema:string){
    const o=object(value,schema);
    requireShot(o.enabled===true && Array.isArray(o.effects) && !o.effects.length &&
        Array.isArray(o.markers) && !o.markers.length,invalid);
    return o;
}

function importTrack(doc:Obj,folder:string){
    const t=object(doc,'Timeline.1');
    requireShot(t.global_start_time===null || readTime(t.global_start_time)===0,invalid);
    const {s,inputs}=original(object(object(t.metadata).yed1z));
    const tracks=simple(t.tracks,'Stack.1');
    requireShot(!tracks.source_range && Array.isArray(tracks.children) && tracks.children.length===1,invalid);
    const track=simple(tracks.children[0],'Track.1');
    requireShot(!track.source_range && track.kind==='Video' && Array.isArray(track.children) &&
        track.children.length>=2 && track.children.length<=8,invalid);
    const cuts:Shot['cuts']=track.children.map(value=>{
        const clip=simple(value,'Clip.2');
        const references=object(clip.media_references);
        requireShot(clip.active_media_reference_key==='DEFAULT_MEDIA' && Object.keys(references).length===1,invalid);
        const ref=object(references.DEFAULT_MEDIA,'ExternalReference.1');
        const source=ref.target_url;
        const input=inputs.find(a=>a.name===source);
        requireShot(typeof source==='string' && input && s.cuts.some(c=>c.source===source),invalid);
        const meta=object(object(ref.metadata).yed1z);
        const available=readRange(ref.available_range);
        const {startFrame,frames}=readRange(clip.source_range);
        requireShot(meta.sha256===input.sha256 && available.startFrame===0 && available.frames===span(source,input) &&
            startFrame+frames<=available.frames,invalid);
        return {source,startFrame,frames};
    });
    const frames=cuts.reduce((sum,c)=>sum+c.frames,0);
    const end=s.effectEnd===s.frames && (s.overlay||s.foreground==='leaf')?{effectEnd:frames}:{};
    const request=parseShot({...recipe(s),cuts,frames,...end});
    for(const asset of inputs){
        requireShot(digest(inputFile(folder,asset.name))===asset.sha256,'Private source digest mismatch');
        if([s.overlay,s.mask,s.depth].includes(asset.name)&&/\.mp4$/i.test(asset.name))
            requireShot(asset.frames===frames,'Delivery length must match the effect clip');
    }
    return recipe(request);
}

function run(){
    process.umask(0o077);
    const args=process.argv.slice(2);
    requireShot(args.length===4 && ['--export','--import'].includes(args[0]) && args[2]==='--output',invalid);
    const exporting=args[0]==='--export',src=resolve(args[1]),out=resolve(args[3]);
    const root=dirname(src),folder=dirname(out);
    requireShot(realpathSync(root)===root && realpathSync(folder)===folder && src!==out &&
        src.endsWith(exporting?'.json':'.otio') && out.endsWith(exporting?'.otio':'.json'),invalid);
    const doc=object(JSON.parse(inputFile(root,basename(src),1024**2).toString('utf8')));
    const result=exporting?timeline(doc):importTrack(doc,folder);
    const bytes=Buffer.from(JSON.stringify(result,null,2)+'\n');
    requireShot(exporting || bytes.length<=16384,invalid);
    const stage=mkdtempSync(join(folder,'.interchange-'));
    try{
        const file=join(stage,'result');
        writeFileSync(file,bytes,{flag:'wx'});
        linkSync(file,out);
    }finally{rmSync(stage,{recursive:true,force:true})}
    return {version:1,mode:exporting?'export':'import',fps,bytes:bytes.length,sha256:digest(bytes)};
}
try{process.stdout.write(JSON.stringify(run())+'\n')}
catch{process.stderr.write('Check the Studio edit, frame ranges, local reference files and destination\n');process.exitCode=1}
