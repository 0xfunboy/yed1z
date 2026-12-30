/** Standalone extraction of depth or saliency maps. The regular shot worker uses the same estimator in memory. */
import {lstatSync,mkdirSync,mkdtempSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {digest,inputFile,jobPaths,parseShot,requireShot} from './contract.ts';
import {encodePreview,readLayer,stageSources,stopTools,versions} from './codec.ts';
import {estimate} from './vision.ts';
import {png} from './archive.ts';
import {review,witness} from './quality.ts';

function request(data:unknown) {
    const b=data as Record<string,unknown>;
    requireShot(b && (b.task==='depth'||b.task==='mask') && typeof b.source==='string' && Object.keys(b).every(k=>
        ['version','task','source','width','height','startFrame','frames','maxBytes'].includes(k)),'Unsupported depth request');
    requireShot(/\.mp4$/i.test(b.source) ? b.frames!==1 : (b.frames===undefined||b.frames===1),'A still yields a single depth map');
    return {s:parseShot({...b,task:'shot',frames:b.frames===1?undefined:b.frames,camera:'locked',foreground:'none',master:false}),
        task:b.task};
}

function rgb(rgba:Buffer){
    const out=Buffer.alloc(rgba.length/4*3);
    for(let i=0;i<rgba.length/4;i++)out[i*3]=out[i*3+1]=out[i*3+2]=rgba[i*4];
    return out;
}

async function run(){
    process.umask(0o077);
    const {root,request:{s,task},out,parent}=jobPaths(process.argv.slice(2),request);
    requireShot(!lstatSync(out,{throwIfNoEntry:false}),'Choose a new output directory');
    const tools=versions(),temp=mkdtempSync(join(parent,'.depth-'));
    const stage=join(temp,'publish');
    let cancelled=false;
    const cancel=()=>{cancelled=true;stopTools()};
    process.once('SIGINT',cancel);process.once('SIGTERM',cancel);
    try{
        mkdirSync(stage,{mode:0o700});
        const inputs=stageSources(root,temp,s);
        const source=inputs.get(s.cuts[0].source!)!;
        const estimator=await estimate(s,inputs,()=>cancelled,task==='mask');
        const map=task+(source.video?'.mp4':'.png');
        const names=[map,'map.json'];
        const preview=join(stage,map);
        let checks;
        if(source.video){
            const encoder=encodePreview(preview,s),expected=[];
            for(let i=0;i<s.frames;i++){
                requireShot(!cancelled,'Cancelled');
                const pixels=rgb(estimator.frame(i));
                expected.push(witness(pixels,s,3));
                await encoder.frame(pixels);
            }
            await encoder.finish();
            const verified=await review(s,preview,expected);
            checks=verified.report;
            writeFileSync(join(stage,'contact.png'),verified.contact,{flag:'wx'});
            names.push('contact.png');
        }else{
            const matte=estimator.frame(0);
            writeFileSync(preview,png(s.width,s.height,rgb(matte),false,false),{flag:'wx'});
            if(task==='mask'){
                for await(const image of readLayer(source,s,0,1)!){
                    for(let i=0;i<image.length;i+=4){
                        image[i+3]=Math.round(image[i+3]*matte[i]/255);
                        if(image[i+3]===0)image.fill(0,i,i+3);
                    }
                    writeFileSync(join(stage,'subject.png'),png(s.width,s.height,image,true),{flag:'wx'});
                }
                names.push('subject.png');
            }
            checks={width:s.width,height:s.height,frames:1};
        }
        const report={...checks,[task+'Model']:estimator.report,sourceSha256:source.sha256,firstFrame:s.cuts[0].startFrame};
        writeFileSync(join(stage,'map.json'),JSON.stringify({version:1,tools,report},null,2)+'\n',{flag:'wx'});
        const files=names.map(path=>{
            const b=inputFile(stage,path,s.maxBytes);
            return {path,bytes:b.length,sha256:digest(b)};
        });
        requireShot(files.reduce((n,f)=>n+f.bytes,0)<=s.maxBytes,'Depth output exceeds byte budget');
        requireShot(!cancelled && !lstatSync(out,{throwIfNoEntry:false}),'Publication cancelled');
        renameSync(stage,out);
        return {version:1,task,files,report};
    }finally{
        stopTools();
        rmSync(temp,{recursive:true,force:true});
        process.removeListener('SIGINT',cancel);process.removeListener('SIGTERM',cancel);
    }
}
run().then(result=>process.stdout.write(JSON.stringify(result)+'\n')).catch(()=>{
    process.stderr.write('Local map estimation or verification failed\n');
    process.exitCode=1;
});
