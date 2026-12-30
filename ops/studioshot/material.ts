import {crc32,inflateSync} from 'node:zlib';
import {requireShot} from './contract.ts';
import {png} from './archive.ts';

function predictor(a:number,b:number,c:number){
    const x=Math.abs(b-c),y=Math.abs(a-c),z=Math.abs(a+b-2*c);
    return x<=y&&x<=z?a:y<=z?b:c;
}

/** Bounded, non-interlaced RGB(A) PNG. Reject animation, nonopaque samples and unsupported colour profiles. */
function decode(input:Buffer){
    const data:Buffer[]=[];
    const invalid='Use an opaque 8-bit RGB or RGBA sRGB PNG';
    requireShot(input.length<=24*1024**2 && input.subarray(0,8).toString('hex')==='89504e470d0a1a0a',invalid);
    let offset=8,w=0,h=0,channels=0,end=false,count=0,afterData=false;
    while(offset+12<=input.length){
        requireShot(++count<=8192,invalid);
        const length=input.readUInt32BE(offset);
        const first=offset+8,last=first+length;
        requireShot(last+4<=input.length && crc32(input.subarray(first-4,last))===input.readUInt32BE(last),invalid);
        const kind=input.toString('latin1',first-4,first);
        const bytes=input.subarray(first,last);
        offset=last+4;
        if(kind==='IHDR'){
            requireShot(count===1 && length===13 && bytes[8]===8 && [2,6].includes(bytes[9]) && !bytes[10]&&!bytes[11]&&!bytes[12],invalid);
            w=bytes.readUInt32BE(0);h=bytes.readUInt32BE(4);
            requireShot(w>=32&&w<=2048&&h>=32&&h<=2048,'Expected a texture between 32 and 2048 pixels per side');
            channels=bytes[9]===2?3:4;
        }else if(kind==='IDAT'){
            requireShot(w&&!afterData,invalid);
            data.push(bytes);
        }else if(kind==='IEND'){
            requireShot(length===0 && data.length,invalid);
            end=true;break;
        }else{
            requireShot(w && /^[a-z][A-Za-z]{3}$/.test(kind) && !['acTL','fcTL','fdAT','iCCP','tRNS','cICP'].includes(kind),invalid);
            if(kind==='gAMA')requireShot(length===4&&Math.abs(bytes.readUInt32BE(0)-45455)<100,invalid);
            if(data.length)afterData=true;
        }
    }
    requireShot(end && offset===input.length,invalid);
    const stride=w*channels;
    const packed=inflateSync(Buffer.concat(data),{maxOutputLength:(stride+1)*h});
    requireShot(packed.length===(stride+1)*h,invalid);
    const raw=Buffer.alloc(stride*h);
    for(let y=0;y<h;y++){
        const start=y*(stride+1),filter=packed[start];
        requireShot(filter<=4,invalid);
        for(let x=0;x<stride;x++){
            const i=y*stride+x;
            const left=x>=channels?raw[i-channels]:0,top=y>0?raw[i-stride]:0;
            const corner=x>=channels && y>0?raw[i-stride-channels]:0;
            const add=filter===0?0:filter===1?left:filter===2?top:filter===3?(left+top)>>1:predictor(left,top,corner);
            raw[i]=packed[start+x+1]+add;
            if(channels===4 && x%4===3)requireShot(raw[i]===255,invalid);
        }
    }
    return {raw,w,h,channels};
}

const clamp=(v:number)=>Math.min(1,Math.max(0,v));
const byte=(v:number)=>Math.round(255*clamp(v));
const linear=Float32Array.from({length:256},(_,i)=>i<=10?i/3294.6:((i/255+.055)/1.055)**2.4);
const encode=(v:number)=>byte(v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055);

// Blend opposite fringes in linear light. Both borders share the identical 50/50 sample.
function axis(input:number,output:number){
    const pad=Math.ceil(input/8),span=input-2*pad;
    return Array.from({length:output},(_,i)=>{
        const x=pad+Math.round(i*span/(output-1));
        const other=x<input/2?x+span:x-span;
        const t=clamp(1-Math.min(i,output-i-1)*8/(output-1));
        return {x,other:Math.min(input-1,Math.max(0,other)),mix:.5*t*t*(3-2*t)};
    });
}

type Maps={width:number;height:number;albedo:Buffer;normal:Buffer;orm:Buffer;heightMap:Buffer};
function maps(input:Buffer):Maps{
    const {w,h,raw,channels}=decode(input);
    const scale=Math.min(1,1024/Math.max(w,h));
    const width=Math.round(w*scale),height=Math.round(h*scale);
    const u=axis(w,width),v=axis(h,height);
    const n=width*height,albedo=Buffer.alloc(n*3),normal=Buffer.alloc(n*3),orm=Buffer.alloc(n*3);
    const light=new Float32Array(n),z=new Float32Array(n),heightMap=Buffer.alloc(n*3);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const a=u[x],b=v[y],p=y*width+x;
        for(let c=0;c<3;c++){
            const q0=linear[raw[(b.x*w+a.x)*channels+c]]*(1-a.mix)+linear[raw[(b.x*w+a.other)*channels+c]]*a.mix;
            const q1=linear[raw[(b.other*w+a.x)*channels+c]]*(1-a.mix)+linear[raw[(b.other*w+a.other)*channels+c]]*a.mix;
            const value=q0*(1-b.mix)+q1*b.mix;
            albedo[p*3+c]=encode(value);
            light[p]+=value*(c===0?.2126:c===1?.7152:.0722);
        }
    }
    // Both endpoints are stored to make the exported image seamless even with clamped previews.
    const index=(x:number,y:number)=>((y+height-1)%(height-1))*width+(x+width-1)%(width-1);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const p=y*width+x;
        let mean=0;
        for(let v=-1;v<=1;v++)for(let u=-1;u<=1;u++)mean+=light[index(x+u*3,y+v*3)]/9;
        z[p]=clamp(.24+.54*light[p]+.44*(light[p]-mean));
        heightMap.fill(byte(z[p]),p*3,p*3+3);
    }
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const p=y*width+x;
        const nx=(z[index(x-1,y)]-z[index(x+1,y)])*.7;
        const ny=(z[index(x,y+1)]-z[index(x,y-1)])*.7;
        const stretch=Math.hypot(nx,ny,1);
        normal[p*3]=byte(.5+.5*nx/stretch);
        normal[p*3+1]=byte(.5+.5*ny/stretch);
        normal[p*3+2]=byte(.5+.5/stretch);
        let shade=0;
        for(const d of [1,3,7]){
            for(const i of [index(x-d,y),index(x+d,y),index(x,y-d),index(x,y+d)])shade+=Math.max(0,z[i]-z[p])/(d*4);
        }
        orm[p*3]=byte(1-.8*shade);
        orm[p*3+1]=byte(.62-.17*light[p]+.22*Math.hypot(nx,ny));
        orm[p*3+2]=0;
    }
    return {width,height,albedo,normal,orm,heightMap};
}

function encodeMaps(m:Maps){
    return {width:m.width,height:m.height,albedo:png(m.width,m.height,m.albedo),
        normal:png(m.width,m.height,m.normal,false,false),orm:png(m.width,m.height,m.orm,false,false)};
}

/** Opaque dielectric texture set for a glTF metallic-roughness material. */
export function material(input:Buffer){return encodeMaps(maps(input))}

function gray(m:Maps,c:number){
    const out=Buffer.alloc(m.orm.length);
    for(let p=0;p<out.length;p+=3)out.fill(m.orm[p+c],p,p+3);
    return png(m.width,m.height,out,false,false);
}

function preview(m:Maps){
    const w=384,h=256,out=Buffer.alloc(w*h*2*3);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const px=(x-w/2)/95,py=(h/2-y)/95,r2=px*px+py*py;
        const ball=r2<=1;
        const pz=ball?Math.sqrt(1-r2):0;
        const u=ball?.5+Math.atan2(px,pz)/Math.PI:(x/w)*3;
        const v=ball?.5-Math.asin(py)/Math.PI:(y/h)*2;
        const offset=(Math.floor((v%1)*m.height)*m.width+Math.floor((u%1)*m.width))*3;
        const rough=m.orm[offset+1]/255,occ=m.orm[offset]/255;
        const nx=(ball?px:0)+m.normal[offset]/127.5-1;
        const ny=(ball?py:.76)+m.normal[offset+1]/127.5-1;
        const nz=ball?pz:.65,mag=Math.hypot(nx,ny,nz)||1;
        for(let j=0;j<2;j++){
            const light=clamp((nx*(j?.83:-.83)+ny*.43+nz*.35)/mag);
            const spec=clamp((nx*(j?.51:-.51)+ny*.264+nz*.818)/mag)**(64*(1-rough)+4);
            const shadow=ball?1:1-.63*Math.exp(-((px-.22)**2+5*(py+1)**2));
            const dst=((y+j*h)*w+x)*3;
            for(let c=0;c<3;c++)out[dst+c]=encode((linear[m.albedo[offset+c]]*(.29+1.12*light)*occ+.13*spec)*shadow);
        }
    }
    return png(w,2*h,out);
}

export function materialReview(input:Buffer){
    const m=maps(input);
    const scale=Math.min(1,384/Math.max(m.width,m.height));
    const w=Math.round(scale*m.width),h=Math.round(scale*m.height);
    const repeat=Buffer.alloc(w*h*27);
    for(let y=0;y<h*3;y++)for(let x=0;x<w*3;x++){
        const dst=(y*w*3+x)*3;
        const src=(Math.floor((y%h)*m.height/h)*m.width+Math.floor((x%w)*m.width/w))*3;
        m.albedo.copy(repeat,dst,src,src+3);
    }
    return {...encodeMaps(m),ao:gray(m,0),roughness:gray(m,1),heightMap:png(m.width,m.height,m.heightMap,false,false),
        repeat:png(w*3,h*3,repeat),preview:preview(m)};
}
