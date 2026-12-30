import {crc32,deflateSync} from 'node:zlib';
import {type Part,type Shape,type Surface,type Vec,bounds,cross,dot,ensure,minus,mul,plus,unit,vec} from './types.ts';
import {skin} from './rig.ts';

function png(rgb:(u:number,v:number)=>number[]) {
    function chunk(tag:string,data:Buffer) {
        const c=Buffer.alloc(12+data.length);
        c.writeUInt32BE(data.length); c.write(tag,4,'ascii'); data.copy(c,8);
        c.writeUInt32BE(crc32(c.subarray(4,-4)),c.length-4);
        return c;
    }
    const n=64,header=Buffer.alloc(13),pixels=Buffer.alloc(n*(1+n*3));
    header.writeUInt32BE(n);header.writeUInt32BE(n,4);header[8]=8;header[9]=2;
    for(let i=0;i<n;i++)for(let j=0;j<n;j++)
        pixels.set(rgb(2*Math.PI*j/n,2*Math.PI*i/n).map(Math.round),i*(3*n+1)+1+3*j);
    return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}
const cloth=()=>({
    png:png((u,v)=>Array(3).fill(240+6*Math.cos(8*v)+6*Math.sin(12*u))),
    // G carries roughness, B carries the optional metal mask.
    orm:png((u,v)=>[255,221+15*Math.cos(12*u)*Math.cos(8*v),255]),
    normal:png((u,v)=>[128+10*Math.cos(12*u),128-8*Math.sin(8*v),254])
});
function vectors(p:Part) {
    const normals=Array<number>(p.xyz.length).fill(0),s=normals.slice(),t=normals.slice();
    function add(a:number[],i:number,v:Vec){for(let j=0;j<3;j++)a[i*3+j]+=v[j];}
    for(let k=0;k<p.indices.length;k+=3){
        const [i,j,l]=p.indices.slice(k,k+3),zero=vec(p.xyz,i*3);
        const b=minus(vec(p.xyz,j*3),zero),c=minus(vec(p.xyz,l*3),zero),face=cross(b,c);
        const u=p.uv[j*2]-p.uv[i*2],v=p.uv[j*2+1]-p.uv[i*2+1],x=p.uv[l*2]-p.uv[i*2],y=p.uv[l*2+1]-p.uv[i*2+1];
        const d=u*y-v*x;
        for(const m of [i,j,l]){
            add(normals,m,face);
            if(Math.abs(d)<1e-10)continue;
            add(s,m,mul(minus(mul(b,y),mul(c,v)),1/d));
            add(t,m,mul(minus(mul(c,u),mul(b,x)),1/d));
        }
    }
    const tangents:number[]=[];
    for(let i=0;i<normals.length;i+=3) {
        let n=unit(vec(normals,i));
        if(!dot(n,n))n=[0,1,0];
        let axis=minus(vec(s,i),mul(n,dot(n,vec(s,i))));
        if(dot(axis,axis)<1e-12)axis=cross(n,Math.abs(n[1])<.9?[0,1,0]:[1,0,0]);
        axis=unit(axis);
        normals[i]=n[0];normals[i+1]=n[1];normals[i+2]=n[2];
        tangents.push(...axis,dot(cross(n,axis),vec(t,i))<0?-1:1);
    }
    return {normals,tangents};
}

export function encodeScene(shape:Shape,pattern=true) {
    const parts:Buffer[]=[],views:object[]=[],accessors:object[]=[],images:object[]=[],textures:object[]=[],materials:object[]=[];
    const meshes:object[]=[],nodes:object[]=[],skins:object[]=[],animations:object[]=[],roots:number[]=[];
    let size=0;
    function put(b:Buffer,target?:number) {
        const v=views.push({buffer:0,byteOffset:size,byteLength:b.length,...(target?{target}:{})})-1;
        const padding=(4-b.length%4)%4;
        size+=b.length+padding;
        ensure(size<=15*1024**2,'Binary output budget exceeded');
        parts.push(b,Buffer.alloc(padding));
        return v;
    }
    function attribute(values:number[],n:number,target?:number,range?:object,componentType=5126) {
        const a=componentType===5121?Uint8Array.from(values):componentType===5125?Uint32Array.from(values):Float32Array.from(values);
        ensure(a.every(Number.isFinite)&&values.length>0&&values.length%n===0,'Invalid numeric output');
        const view=put(Buffer.from(a.buffer),target);
        return accessors.push({bufferView:view,componentType,count:values.length/n,type:n===1?'SCALAR':n===16?'MAT4':'VEC'+n,...range})-1;
    }
    const slots=new Map<Buffer,number>();
    function texture(png:Buffer){
        if(!slots.has(png)){
            const image=images.push({mimeType:'image/png',bufferView:put(png)})-1;
            slots.set(png,textures.push({source:image})-1);
        }
        return {index:slots.get(png)};
    }
    const map=new Map<Surface,number>(),base=cloth();
    function material(surface:Surface) {
        if(map.has(surface))return map.get(surface)!;
        const {png,orm,normal}=pattern?base:surface;
        const ao=pattern?orm:surface.ao;
        const k=materials.push({name:'Surface'+(materials.length+1),doubleSided:true,
            pbrMetallicRoughness:{baseColorFactor:surface.color,metallicFactor:surface.metallic,roughnessFactor:surface.roughness,
                ...(png&&{baseColorTexture:texture(png)}),...(orm&&{metallicRoughnessTexture:texture(orm)})},
            ...(normal&&{normalTexture:texture(normal)}),...(ao&&{occlusionTexture:texture(ao)}),...(surface.color[3]<1&&{alphaMode:'BLEND'})})-1;
        map.set(surface,k);
        return k;
    }
    const rig=shape.rig;
    if(rig) {
        const matrices:number[]=[];
        for(const [index,b] of rig.bones.entries()) {
            const children=rig.bones.flatMap((c,j)=>c.parent===index?[j]:[]);
            const [x,y,z]=b.position;
            matrices.push(1,0,0,0, 0,1,0,0, 0,0,1,0, -x,-y,-z,1);
            nodes.push({name:b.name,translation:b.parent<0?b.position:minus(b.position,rig.bones[b.parent].position),...(children.length&&{children})});
        }
        roots.push(0);
        skins.push({joints:rig.bones.map((_,i)=>i),skeleton:0,inverseBindMatrices:attribute(matrices,16)});
        for(const c of rig.clips){
            const samplers:object[]=[],channels:object[]=[];
            for(const track of c.tracks) {
                const node=rig.bones.findIndex(b=>b.name===track.bone);
                ensure(node>=0&&track.times.length*4===track.rotations.length,'Missing motion joint');
                const input=attribute(track.times,1,undefined,{min:[track.times[0]],max:[track.times.at(-1)]});
                channels.push({sampler:samplers.length,target:{node,path:'rotation'}});
                samplers.push({input,output:attribute(track.rotations,4),interpolation:'LINEAR'});
            }
            if(c.root){
                const {times,translations}=c.root;
                ensure(times.length*3===translations.length,'Invalid root trajectory');
                const input=attribute(times,1,undefined,{min:[times[0]],max:[times.at(-1)]});
                channels.push({sampler:samplers.length,target:{node:0,path:'translation'}});
                samplers.push({input,output:attribute(translations,3),interpolation:'LINEAR'});
            }
            animations.push({name:c.name,samplers,channels});
        }
    }
    const primitives:object[]=[];
    for(const p of shape.parts) {
        const {low,high}=bounds([p]),pivot=mul(plus(low,high),.5);
        const {normals,tangents}=vectors(p);
        const positions=rig?p.xyz:p.xyz.map((x,i)=>x-pivot[i%3]);
        const {low:min,high:max}=bounds([{...p,xyz:positions}]);
        const attrs:Record<string,number>={POSITION:attribute(positions,3,34962,{min,max}),NORMAL:attribute(normals,3,34962)};
        const mat=material(p.surface);
        attrs.TEXCOORD_0=attribute(p.uv,2,34962);
        if(pattern||p.surface.normal)attrs.TANGENT=attribute(tangents,4,34962);
        if(p.colors)attrs.COLOR_0=attribute(p.colors,4,34962);
        if(rig) {
            const {joints,weights}=skin(p,rig.bones);
            attrs.JOINTS_0=attribute(joints,4,34962,undefined,5121);
            attrs.WEIGHTS_0=attribute(weights,4,34962);
        }
        const primitive={attributes:attrs,indices:attribute(p.indices,1,34963,undefined,5125),material:mat};
        if(rig)primitives.push(primitive);
        else {
            const mesh=meshes.push({name:p.label,primitives:[primitive]})-1;
            roots.push(nodes.push({name:p.label,mesh,translation:pivot})-1);
        }
    }
    if(rig){
        meshes.push({name:'Keeper',primitives});
        roots.push(nodes.push({name:'Keeper',mesh:0,skin:0})-1);
    }
    const json=JSON.stringify({
        asset:{version:'2.0',generator:'YED1Z Studio 3D'},scene:0,scenes:[{nodes:roots}],nodes,meshes,materials,accessors,
        buffers:[{byteLength:size}],bufferViews:views,...(textures.length&&{images,textures}),...(rig&&{skins,animations})
    });
    const data=Buffer.from(json),n=data.length+(4-data.length%4)%4,h=Buffer.alloc(n+28,32);
    h.writeUInt32LE(0x46546c67);h.writeUInt32LE(2,4);h.writeUInt32LE(h.length+size,8);
    h.writeUInt32LE(n,12);h.writeUInt32LE(0x4e4f534a,16);data.copy(h,20);
    h.writeUInt32LE(size,n+20);h.writeUInt32LE(0x004e4942,n+24);
    return Buffer.concat([h,...parts]);
}
