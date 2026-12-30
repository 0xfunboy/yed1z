import {crc32,inflateRawSync} from 'node:zlib';
import {type Bone,type Clip,type Quat,type Vec,ensure,cross,dot,minus,multiply,unit} from './types.ts';

// Numeric master clips from kimodo-qwen-adapter. No extraction, pickle, text or Python evaluation.
const keys=['soma_global_rots.npy','soma_root_pos.npy','soma_hip_y.npy','fps.npy','prompt.npy'];
function archive(zip:Buffer) {
    const end=zip.length-22,u=(i:number)=>zip.readUInt16LE(i),w=(i:number)=>zip.readUInt32LE(i);
    ensure(end>0&&zip.length<=16*1024**2&&w(end)===0x06054b50&&w(end+4)===0&&u(end+20)===0,'Unsupported NPZ directory');
    const count=u(end+10),central=w(end+16),entries=new Map<string,Buffer>();
    ensure((count===4||count===5)&&count===u(end+8)&&central+w(end+12)===end,'Expected one SOMA77 clip');
    let cursor=central,next=0,budget=12*1024**2;
    for(let i=0;i<count;i++){
        ensure(cursor+46<=end&&w(cursor)===0x02014b50&&u(cursor+34)===0,'Invalid NPZ entry');
        const flags=u(cursor+8),method=u(cursor+10),crc=w(cursor+16),packed=w(cursor+20),size=w(cursor+24);
        const n=u(cursor+28),offset=w(cursor+42);
        ensure(!(flags&~0x800)&&(method===0||method===8)&&n<=32&&u(cursor+30)===0&&u(cursor+32)===0,'Unsupported NPZ entry');
        const name=zip.toString('latin1',cursor+46,cursor+46+n);
        ensure(keys.includes(name)&&!entries.has(name),'Unexpected or duplicate NPZ field');
        cursor+=46+n;
        ensure(offset===next&&offset+30<=central&&w(offset)===0x04034b50&&u(offset+6)===flags&&u(offset+8)===method&&
            w(offset+14)===crc&&u(offset+26)===n&&zip.toString('latin1',offset+30,offset+30+n)===name,'Mismatched NPZ header');
        const extra=u(offset+28),start=offset+30+n,body=start+extra;
        next=body+packed;
        budget-=size;
        ensure(next<=central&&packed>0&&size>0&&budget>=0,'NPZ expansion limit exceeded');
        // NumPy reserves a 64-bit size pair in the local header even on small archives.
        if(extra===0)ensure(w(offset+18)===packed&&w(offset+22)===size,'Invalid NPZ length');
        else ensure(extra===20&&w(offset+18)===0xffffffff&&w(offset+22)===0xffffffff&&u(start)===1&&u(start+2)===16&&
            zip.readBigUInt64LE(start+4)===BigInt(size)&&zip.readBigUInt64LE(start+12)===BigInt(packed),'Unsupported NPZ extra field');
        if(name==='prompt.npy')continue;
        const raw=zip.subarray(body,next);
        const data=method===8?inflateRawSync(raw,{maxOutputLength:size}):raw;
        ensure(data.length===size&&crc32(data)===crc,'Invalid numeric array checksum');
        entries.set(name,data);
    }
    ensure(cursor===end&&next===central&&entries.size===4,'Incomplete SOMA77 archive');
    return (field:string) => {
        const a=entries.get(field+'.npy')!;
        ensure(a.length>=16&&a.subarray(0,6).toString('hex')==='934e554d5059'&&(a[6]===1||a[6]===2)&&a[7]===0,'Expected NPY v1 or v2');
        const start=a[6]===1?10:12,size=a[6]===1?a.readUInt16LE(8):a.readUInt32LE(8);
        ensure(size<=512&&size+start<=a.length,'NPY header limit exceeded');
        const header=a.toString('latin1',start,start+size);
        const match=/^\{'descr': '<f4', 'fortran_order': False, 'shape': \(([0-9, ]*)\), \} *\n$/.exec(header);
        ensure(match,'Expected a numeric little-endian float32 array');
        const dims=match[1]?match[1].split(',').map(Number):[];
        ensure(dims.length<=4&&dims.every(n=>Number.isSafeInteger(n)&&n>=1&&n<=3600),'NPY shape rejected');
        const bytes=a.subarray(start+size);
        ensure(bytes.length===dims.reduce((n,x)=>n*x,4),'NPY shape and length mismatch');
        const get=(i:number)=>{
            const value=bytes.readFloatLE(i*4);
            ensure(Number.isFinite(value)&&Math.abs(value)<1e4,'Invalid motion data');
            return value;
        };
        return {dims,get};
    };
}

function normalized(a:Quat):Quat{
    const n=Math.hypot(...a);
    ensure(Number.isFinite(n)&&n>1e-8,'Degenerate rotation');
    return [a[0]/n,a[1]/n,a[2]/n,a[3]/n];
}
function rotation(get:(i:number)=>number,k:number):Quat{
    const a=get(k),b=get(k+1),c=get(k+2),d=get(k+3),e=get(k+4),f=get(k+5),g=get(k+6),h=get(k+7),i=get(k+8);
    const x:Vec=[a,b,c],y:Vec=[d,e,f],z:Vec=[g,h,i];
    ensure(Math.max(Math.abs(dot(x,x)-1),Math.abs(dot(y,y)-1),Math.abs(dot(z,z)-1),
        Math.abs(dot(x,y)),Math.abs(dot(y,z)),Math.abs(dot(z,x)),Math.abs(dot(cross(x,y),z)-1))<.035,'Invalid SOMA77 orientation');
    // Select the largest component to keep rotations near 180 degrees stable.
    if(a+e+i>0)return normalized([h-f,c-g,d-b,1+a+e+i]);
    if(a>=e&&a>=i)return normalized([1+a-e-i,b+d,c+g,h-f]);
    if(e>=i)return normalized([b+d,1-a+e-i,f+h,c-g]);
    return normalized([c+g,f+h,1-a-e+i,d-b]);
}

const soma:Record<string,number>={
    Hips:0,Spine:1,Chest:3,Neck:4,Head:6,
    LeftShoulder:11,LeftUpperArm:12,LeftLowerArm:13,LeftHand:14,
    RightShoulder:39,RightUpperArm:40,RightLowerArm:41,RightHand:42,
    LeftUpperLeg:67,LeftLowerLeg:68,LeftFoot:69,LeftToes:70,
    RightUpperLeg:72,RightLowerLeg:73,RightFoot:74,RightToes:75
};

export function readSoma(zip:Buffer,bones:Bone[]):Clip[] {
    const load=archive(zip),global=load('soma_global_rots'),positions=load('soma_root_pos'),hip=load('soma_hip_y'),rate=load('fps');
    const n=global.dims[0],fps=rate.get(0),height=hip.get(0);
    ensure(n>=2&&global.dims.join(',')===n+',77,3,3'&&positions.dims.join(',')===n+',3'&&!hip.dims.length&&!rate.dims.length&&
        fps>=1&&fps<=120&&(n-1)/fps<=120&&height>=.3&&height<=2,'Expected a SOMA77 master clip of at most 120 seconds');
    const times=Array.from({length:n},(_,i)=>i/fps);
    const tracks=bones.map(b=>({bone:b.name,times,rotations:[] as number[]}));
    const at=(name:string)=>bones.find(b=>b.name===name)!.position;
    const scale=at('Hips')[1]/height,translations:number[]=[];
    const align=bones.map(({name}):Quat=>{
        if(!/(UpperArm|LowerArm|Hand)$/.test(name))return [0,0,0,1];
        const left=name.startsWith('Left'),side=left?'Left':'Right',upper=name.endsWith('UpperArm');
        const from=unit(minus(at(side+(upper?'LowerArm':'Hand')),at(side+(upper?'UpperArm':'LowerArm'))));
        const to:Vec=[left?1:-1,0,0];
        return normalized([...cross(from,to),1+dot(from,to)]);
    });
    for(let i=0;i<n;i++){
        translations.push((positions.get(3*i)-positions.get(0))*scale,positions.get(3*i+1)*scale,(positions.get(3*i+2)-positions.get(2))*scale);
        const world=bones.map((b,j)=>multiply(rotation(global.get,9*(77*i+soma[b.name])),align[j]));
        for(const [j,{parent}] of bones.entries()){
            const [x,y,z,w]=world[parent]??[0,0,0,1];
            const q=multiply([-x,-y,-z,w],world[j]),out=tracks[j].rotations;
            const sign=i&&q.reduce((n,x,k)=>n+x*out[out.length-4+k],0)<0?-1:1;
            for(const x of q)out.push(sign*x);
        }
    }
    return [{name:'SOMA77',tracks,root:{times,translations}}];
}
