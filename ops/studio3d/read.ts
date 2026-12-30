import {crc32,inflateSync} from 'node:zlib';
import {type Clip,type Part,type Quat,type Surface,type Vec,bounds,ensure,multiply} from './types.ts';

interface Node {
    name?:string; mesh?:number; skin?:number; children?:number[];
    matrix?:number[]; scale?:Vec; translation?:Vec; rotation?:Quat;
}
interface Primitive {
    mode?:number; indices?:number; attributes:Record<string,number>; material?:number; targets?:unknown;
}
interface Texture { index:number; texCoord?:number }
interface Document {
    asset:{version:string}; buffers:{byteLength:number}[];
    bufferViews:{buffer:number;byteLength:number;byteOffset?:number;byteStride?:number}[];
    accessors:{bufferView:number;byteOffset?:number;count:number;componentType:number;type:string;normalized?:boolean;sparse?:unknown}[];
    materials?:{pbrMetallicRoughness?:{baseColorFactor?:Quat;roughnessFactor?:number;metallicFactor?:number;baseColorTexture?:Texture;metallicRoughnessTexture?:Texture}; normalTexture?:Texture;occlusionTexture?:Texture}[];
    images?:{bufferView:number;mimeType:string}[]; textures?:{source:number}[];
    scene?:number; scenes:{nodes:number[]}[]; nodes:Node[];
    meshes?:{primitives:Primitive[]}[];
    skins?:{joints:number[];inverseBindMatrices?:number}[];
    animations?:{name?:string;samplers:{input:number;output:number;interpolation?:string}[];channels:{sampler:number;target:{node:number;path:string}}[]}[];
}
const identity=[1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
const integer=(n:number)=>Number.isSafeInteger(n)&&n>=0;
function ref<T>(list:T[]|undefined,i:number):T{
    ensure(Array.isArray(list)&&integer(i)&&i<list.length&&list[i]!=null,'Broken GLB reference');
    return list[i];
}
function numbers(a:number[],n:number){
    ensure(Array.isArray(a)&&a.length===n&&a.every(Number.isFinite),'Invalid GLB vector');
}
function matrix(node:Node) {
    if(node.matrix){
        const m=node.matrix;
        numbers(m,16);
        ensure(!node.scale&&!node.translation&&!node.rotation&&m[3]===0&&m[7]===0&&m[11]===0&&m[15]===1,'Unsupported matrix');
        return m;
    }
    const s=node.scale??[1,1,1],p=node.translation??[0,0,0],q=node.rotation??[0,0,0,1];
    numbers(s,3); numbers(p,3); numbers(q,4);
    ensure(Math.abs(Math.hypot(...q)-1)<1e-4,'Unnormalized node rotation');
    const [x,y,z,w]=q;
    return [
        (1-2*(y*y+z*z))*s[0],2*(x*y+z*w)*s[0],2*(x*z-y*w)*s[0],0,
        2*(x*y-z*w)*s[1],(1-2*(x*x+z*z))*s[1],2*(y*z+x*w)*s[1],0,
        2*(x*z+y*w)*s[2],2*(y*z-x*w)*s[2],(1-2*(x*x+y*y))*s[2],0,
        ...p,1
    ];
}
function compose(a:number[],b:number[]){
    return identity.map((_,i)=>[0,1,2,3].reduce((x,j)=>x+a[i%4+4*j]*b[4*(i>>2)+j],0));
}

// Keep only validated, bounded image data. PNG metadata, profiles and text never reach the output.
export function cleanPng(p:Buffer) {
    ensure(p.length>=45 && p.length<=8*1024**2 && p.subarray(0,8).toString('hex')==='89504e470d0a1a0a','Invalid PNG signature');
    const keep=[p.subarray(0,8)],idat:Buffer[]=[];
    let pixels=0,stride=0,ended=false,channels=0;
    for(let i=8,count=0;i<p.length;count++){
        ensure(!ended&&i+12<=p.length&&count<1024,'Invalid PNG length');
        const n=p.readUInt32BE(i),tag=p.toString('latin1',i+4,i+8),end=i+n+12;
        ensure(end<=p.length&&crc32(p.subarray(i+4,end-4))===p.readUInt32BE(end-4),'Invalid PNG checksum');
        if(count===0) {
            ensure(tag==='IHDR'&&n===13,'PNG header missing');
            const w=p.readUInt32BE(i+8),h=p.readUInt32BE(i+12),mode=p[i+17];
            channels=mode===6?4:mode===2?3:mode===0?1:0;
            ensure(w>0&&h>0&&w<=2048&&h<=2048&&channels>0&&p[i+16]===8&&p.subarray(i+18,i+21).every(x=>x===0),'Unsupported PNG format');
            stride=w*channels+1;pixels=h*stride;
        }else if(tag==='IDAT')idat.push(p.subarray(i+8,end-4));
        else if(tag==='IEND'&&n===0)ended=true;
        else {
            ensure(/^[a-z]/.test(tag)&&tag!=='tRNS','Unsupported PNG chunk');
            i=end;continue;
        }
        keep.push(p.subarray(i,end));i=end;
    }
    ensure(ended&&idat.length,'Incomplete PNG');
    const raw=inflateSync(Buffer.concat(idat),{maxOutputLength:pixels});
    ensure(raw.length===pixels,'Incorrect PNG size');
    for(let i=0;i<raw.length;i+=stride)ensure(raw[i]<=4,'Unknown PNG filter');
    return Buffer.concat(keep);
}
function rejectReferences(value:unknown,level=0){
    ensure(level<=32,'GLB metadata too deep');
    if(!value||typeof value!=='object')return;
    for(const [key,child] of Object.entries(value)){
        ensure(!['uri','extensions','extensionsRequired','__proto__','constructor','prototype'].includes(key),'External or extended GLB data is disabled');
        rejectReferences(child,level+1);
    }
}
export function readScene(file:Buffer,motionOnly=false) {
    ensure(file.length>=48&&file.length<=16*1024**2&&file.readUInt32LE(0)===0x46546c67&&
        file.readUInt32LE(4)===2&&file.readUInt32LE(8)===file.length&&file.readUInt32LE(16)===0x4e4f534a,'Expected a bounded GLB 2.0');
    const binStart=file.readUInt32LE(12)+28;
    ensure(binStart<=file.length&&binStart%4===0&&binStart<=1024**2&&file.readUInt32LE(binStart-4)===0x004e4942&&
        file.readUInt32LE(binStart-8)===file.length-binStart&&(file.length%4===0),'Invalid GLB chunk boundaries');
    const doc:Document=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(file.subarray(20,binStart-8)));
    rejectReferences(doc);
    const bin=file.subarray(binStart);
    const len=doc.buffers?.[0]?.byteLength;
    ensure(doc.asset?.version==='2.0'&&doc.buffers.length===1&&integer(len)&&len<=bin.length&&bin.length-len<=3,'Expected one embedded buffer');
    ensure(Array.isArray(doc.nodes)&&doc.nodes.length<=512&&Array.isArray(doc.accessors)&&doc.accessors.length<=4096&&
        Array.isArray(doc.bufferViews)&&doc.bufferViews.length<=4096,'GLB object limit exceeded');
    const view=(i:number)=>{
        const v=ref(doc.bufferViews,i),start=v.byteOffset??0;
        ensure(v.buffer===0&&integer(start)&&integer(v.byteLength)&&v.byteLength>0&&start+v.byteLength<=len,'Buffer range exceeds GLB');
        return {v,start};
    };
    let components=0;
    function values(index:number,type:string,allow:number[],expected?:number){
        const a=ref(doc.accessors,index),{v,start}=view(a.bufferView),offset=a.byteOffset??0,c=a.componentType;
        const width=c===5121?1:c===5123?2:4, n=type==='SCALAR'?1:type==='MAT4'?16:Number(type.at(-1)),step=v.byteStride??n*width;
        ensure(type===a.type&&!a.sparse&&allow.includes(c)&&integer(a.count)&&a.count>0&&a.count<=900000&&
            (expected===undefined||a.count===expected)&&integer(offset)&&(start+offset)%width===0&&integer(step)&&step>=width*n&&step<=252&&step%width===0&&
            offset+(a.count-1)*step+n*width<=v.byteLength&&(!a.normalized||(c===5121||c===5123)),'Unsupported GLB accessor');
        components+=a.count*n;
        ensure(components<=6_000_000,'GLB decode budget exceeded');
        const out:number[]=[];
        for(let i=0;i<a.count;i++)for(let d=0;d<n;d++){
            const pos=start+offset+step*i+d*width;
            const x=c===5126?bin.readFloatLE(pos):c===5125?bin.readUInt32LE(pos):c===5123?bin.readUInt16LE(pos):bin[pos];
            ensure(Number.isFinite(x),'Non-finite GLB value');
            out.push(a.normalized?x/(c===5123?65535:255):x);
        }
        return out;
    }
    const textures=new Map<number,Buffer>();
    let imageBudget=16*1024**2,totalPixels=0;
    function image(t:Texture|undefined){
        if(!t)return;
        ensure((t.texCoord??0)===0,'Only UV set zero is supported');
        const id=ref(doc.textures,t.index).source;
        if(!textures.has(id)){
            const a=ref(doc.images,id),{v,start}=view(a.bufferView);
            imageBudget-=v.byteLength;
            ensure(a.mimeType==='image/png'&&imageBudget>=0&&textures.size<16&&v.byteLength>=24,'Texture budget or format rejected');
            totalPixels+=bin.readUInt32BE(start+16)*bin.readUInt32BE(start+20);
            ensure(totalPixels<=12*1024**2,'Image pixel budget exceeded');
            textures.set(id,cleanPng(bin.subarray(start,start+v.byteLength)));
        }
        return textures.get(id);
    }
    function surface(id?:number):Surface{
        const mat=id===undefined?{}:ref(doc.materials,id),pbr=mat.pbrMetallicRoughness??{};
        const color=pbr.baseColorFactor??[1,1,1,1],roughness=pbr.roughnessFactor??1,metallic=pbr.metallicFactor??1;
        numbers(color,4);
        ensure([...color,roughness,metallic].every(x=>Number.isFinite(x)&&x>=0&&x<=1),'Invalid material factors');
        return {color,roughness,metallic,png:image(pbr.baseColorTexture),orm:image(pbr.metallicRoughnessTexture),
            ao:image(mat.occlusionTexture),normal:image(mat.normalTexture)};
    }
    const parts:Part[]=[],visited=new Set<number>();
    let count=0,triangles=0,skinned=0;
    for(const skin of doc.skins??[]){
        ensure(Array.isArray(skin.joints)&&skin.joints.length>0&&skin.joints.length<=256&&new Set(skin.joints).size===skin.joints.length,'Invalid joint table');
        for(const i of skin.joints)ref(doc.nodes,i);
        if(skin.inverseBindMatrices!==undefined)values(skin.inverseBindMatrices,'MAT4',[5126],skin.joints.length);
    }
    function walk(id:number,parent:number[],depth:number) {
        const node=ref(doc.nodes,id);
        ensure(!visited.has(id)&&depth<=64,'Cyclic, duplicate or deep node');
        visited.add(id);
        const m=compose(parent,matrix(node));
        const det=m[0]*(m[5]*m[10]-m[6]*m[9])-m[4]*(m[1]*m[10]-m[2]*m[9])+m[8]*(m[1]*m[6]-m[2]*m[5]);
        ensure(Number.isFinite(det)&&Math.abs(det)>1e-14,'Singular transform');
        if(node.mesh!==undefined&&!motionOnly)for(const p of ref(doc.meshes,node.mesh).primitives) {
            ensure((p.mode??4)===4&&!p.targets&&parts.length<96,'Expected static triangle primitives or skinned triangles');
            const a=p.attributes,xyz=values(a.POSITION,'VEC3',[5126]),vertices=xyz.length/3;
            count+=vertices;
            ensure(count<=180000,'Vertex limit exceeded');
            for(let i=0;i<xyz.length;i+=3){
                const x=xyz[i],y=xyz[i+1],z=xyz[i+2];
                for(let d=0;d<3;d++)xyz[i+d]=m[d]*x+m[d+4]*y+m[d+8]*z+m[d+12];
            }
            const indices=p.indices===undefined?Array.from({length:vertices},(_,i)=>i):values(p.indices,'SCALAR',[5121,5123,5125]);
            triangles+=indices.length/3;
            ensure(triangles<=300000&&indices.length%3===0&&indices.every(i=>integer(i)&&i<vertices),'Invalid triangle indices');
            if(det<0)for(let i=0;i<indices.length;i+=3)[indices[i+1],indices[i+2]]=[indices[i+2],indices[i+1]];
            if(a.NORMAL!==undefined)values(a.NORMAL,'VEC3',[5126],vertices);
            const uv=a.TEXCOORD_0===undefined?[]:values(a.TEXCOORD_0,'VEC2',[5126,5123,5121],vertices);
            if(a.JOINTS_0!==undefined||a.WEIGHTS_0!==undefined||node.skin!==undefined){
                ensure(node.skin!==undefined&&a.JOINTS_1===undefined&&a.WEIGHTS_1===undefined,'Expected one skin with four weights');
                const j=ref(doc.skins,node.skin).joints;
                const joints=values(a.JOINTS_0,'VEC4',[5121,5123],vertices),weights=values(a.WEIGHTS_0,'VEC4',[5121,5123,5126],vertices);
                ensure(joints.every(x=>integer(x)&&x<j.length)&&weights.every(x=>x>=0&&x<=1),'Invalid skin influence');
                for(let i=0;i<weights.length;i+=4)ensure(Math.abs(weights[i]+weights[i+1]+weights[i+2]+weights[i+3]-1)<.001,'Unnormalized skin weights');
                skinned+=vertices;
            }
            const mat=surface(p.material);
            ensure(uv.length||(!mat.png&&!mat.orm&&!mat.ao&&!mat.normal),'Texture requires UVs');
            let colors:number[]|undefined;
            if(a.COLOR_0!==undefined){
                const type=ref(doc.accessors,a.COLOR_0).type;
                ensure(type==='VEC3'||type==='VEC4','Invalid vertex colors');
                const rgb=values(a.COLOR_0,type,[5121,5123,5126],vertices);
                ensure(rgb.every(x=>x>=0&&x<=1),'Out of range vertex color');
                colors=type==='VEC4'?rgb:rgb.flatMap((x,i)=>i%3===2?[x,1]:[x]);
            }
            parts.push({label:'Part'+(parts.length+1),xyz,indices,uv,surface:mat,colors});
        }
        if(node.children!==undefined)ensure(Array.isArray(node.children),'Invalid GLB children');
        for(const child of node.children??[])walk(child,m,depth+1);
    }
    const roots=ref(doc.scenes,doc.scene??0).nodes;
    ensure(Array.isArray(roots)&&roots.length>0,'Missing scene roots');
    for(const node of roots)walk(node,identity,0);
    const clips:Clip[]=[];
    for(const a of doc.animations??[]) {
        const clip:Clip={name:'Motion'+(clips.length+1),tracks:[]};
        ensure(clips.length<32&&Array.isArray(a.channels)&&a.channels.length<=256,'Animation budget exceeded');
        if(typeof a.name==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,40}$/.test(a.name))clip.name=a.name;
        const targets=new Set<string>();
        for(const channel of a.channels){
            const s=ref(a.samplers,channel.sampler),node=ref(doc.nodes,channel.target.node),path=channel.target.path;
            const key=channel.target.node+'/'+path;
            ensure(!targets.has(key)&&visited.has(channel.target.node)&&['rotation','scale','translation'].includes(path)&&
                (s.interpolation??'LINEAR')==='LINEAR','Unsupported or duplicate animation track');
            targets.add(key);
            const times=values(s.input,'SCALAR',[5126]);
            ensure(times.length<=3600&&times.every((t,i)=>t>=0&&t<=120&&(!i||t>times[i-1])),'Invalid clip key times');
            const rotations=values(s.output,path==='rotation'?'VEC4':'VEC3',[5126],times.length);
            if(path!=='rotation')continue;
            ensure(!node.matrix,'Animated node requires TRS');
            const [x,y,z,w]=node.rotation??[0,0,0,1];
            for(let i=0;i<rotations.length;i+=4) {
                const q=rotations.slice(i,i+4) as Quat;
                ensure(Math.abs(Math.hypot(...q)-1)<.001,'Invalid rotation key');
                const delta=multiply([-x,-y,-z,w],q);
                for(let j=0;j<4;j++)rotations[i+j]=delta[j];
            }
            clip.tracks.push({bone:typeof node.name==='string'?node.name.slice(0,128):'',times,rotations});
        }
        clips.push(clip);
    }
    if(!motionOnly)ensure(parts.length,'No triangle mesh in scene');
    const report={vertices:count,triangles,bones:doc.skins?.reduce((n,s)=>n+s.joints.length,0)??0,animations:clips.length,
        primitives:parts.length,skinned,images:textures.size,bounds:parts.length?bounds(parts):undefined};
    return {parts,clips,report};
}
