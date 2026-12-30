/** Standalone material delivery. The geometry worker imports material() directly. */
import {lstatSync,mkdtempSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {digest,inputFile,jobPaths,requireShot} from './contract.ts';
import {materialReview} from './material.ts';

function request(data:unknown){
    const b=data as Record<string,unknown>;
    requireShot(b && b.version===1 && b.task==='material' && Object.keys(b).every(k=>
        ['version','task','source','widthCm'].includes(k)) && typeof b.source==='string' &&
        /^[A-Za-z0-9][A-Za-z0-9_.-]{0,89}\.png$/i.test(b.source) && !b.source.includes('..'),
        'Expected a staged texture PNG');
    const cm=b.widthCm===undefined?null:b.widthCm;
    requireShot(cm===null || (typeof cm==='number' && cm>=.1 && cm<=10000),'Invalid physical scale');
    return {source:b.source,widthCm:cm};
}

function run(){
    process.umask(0o077);
    const {root,request:s,out,parent}=jobPaths(process.argv.slice(2),request);
    requireShot(!lstatSync(out,{throwIfNoEntry:false}),'Choose a new output directory');
    const bytes=inputFile(root,s.source,24*1024**2);
    const {width,height,...maps}=materialReview(bytes);
    const report={width,height,widthCm:s.widthCm,heightCm:s.widthCm===null?null:s.widthCm*height/width,
        sourceSha256:digest(bytes),preset:'opaque dielectric',albedo:'sRGB, opposite edges blended in linear light',
        normal:'linear, tangent space, +Y',orm:'linear, R occlusion, G roughness, B metallic (zero)',
        heightMap:'linear, bright high',repeat:[3,3],lights:2,
        method:'Luminance-derived relief and shading estimates. Calibrate dimensions and surface response before use.'};
    const temp=mkdtempSync(join(parent,'.material-'));
    try{
        const files=Object.entries(maps).map(([name,map])=>{
            const path=name+'.png';
            writeFileSync(join(temp,path),map,{flag:'wx'});
            return {path,sha256:digest(map),bytes:map.length};
        });
        const sidecar=Buffer.from(JSON.stringify({version:1,report,files},null,2)+'\n');
        writeFileSync(join(temp,'material.json'),sidecar,{flag:'wx'});
        files.push({path:'material.json',sha256:digest(sidecar),bytes:sidecar.length});
        requireShot(!lstatSync(out,{throwIfNoEntry:false}),'Output exists');
        renameSync(temp,out);
        return {version:1,task:'material',files,report};
    }finally{rmSync(temp,{recursive:true,force:true})}
}

try{process.stdout.write(JSON.stringify(run())+'\n')}
catch{process.stderr.write('Local material processing failed\n');process.exitCode=1}
