export type Vec = [number,number,number];
export type Quat = [number,number,number,number];
export interface Surface {
    color: Quat;
    metallic: number;
    roughness: number;
    png?: Buffer;
    orm?: Buffer;
    ao?: Buffer;
    normal?: Buffer;
}
export interface Part {
    label: string;
    xyz: number[];
    uv: number[];
    indices: number[];
    surface: Surface;
    // The procedural character author supplies a known joint for rigid equipment.
    anchor?: string;
    colors?: number[];
}
export interface Bone { name:string; parent:number; position:Vec; }
export interface FrameTrack { bone:string; times:number[]; rotations:number[]; }
export interface Clip { name:string; tracks:FrameTrack[]; root?:{times:number[]; translations:number[]}; }
export interface Rig { bones:Bone[]; clips:Clip[]; }
export interface Shape { parts:Part[]; rig?:Rig; }
export function ensure(ok:unknown,reason:string): asserts ok {
    if(!ok)throw new Studio3dError(reason);
}
export class Studio3dError extends Error {}
export function vec(values:ArrayLike<number>,i=0):Vec {
    return [values[i],values[i+1],values[i+2]];
}
export function plus(a:Vec,b:Vec):Vec{return [a[0]+b[0],a[1]+b[1],a[2]+b[2]];}
export function minus(a:Vec,b:Vec):Vec{return [a[0]-b[0],a[1]-b[1],a[2]-b[2]];}
export function mul(a:Vec,x:number):Vec{return [a[0]*x,a[1]*x,a[2]*x];}
export function dot(a:Vec,b:Vec){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
export function cross(a:Vec,b:Vec):Vec{return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];}
export function unit(a:Vec):Vec{return mul(a,1/(Math.hypot(...a)||1));}
export function multiply([a,b,c,d]:Quat,[x,y,z,w]:Quat):Quat {
    return [a*w+d*x+b*z-c*y,b*w+d*y+c*x-a*z,c*w+d*z+a*y-b*x,d*w-a*x-b*y-c*z];
}
export function bounds(parts:Part[]){
    const low:Vec=[Infinity,Infinity,Infinity],high:Vec=[-Infinity,-Infinity,-Infinity];
    for(const {xyz} of parts)for(let i=0;i<xyz.length;i++){
        const d=i%3, x=xyz[i];
        ensure(Number.isFinite(x) && Math.abs(x)<1e6,'Position exceeds the scene budget');
        low[d]=Math.min(low[d],x);high[d]=Math.max(high[d],x);
    }
    const size=minus(high,low);
    ensure(size.filter(x=>x>1e-6).length>=2,'Empty or collapsed geometry');
    return {low,high,size};
}
export function resize(parts:Part[],scale:number,ground:boolean) {
    const {low,high}=bounds(parts);
    const origin=ground?[(low[0]+high[0])/2,low[1],(low[2]+high[2])/2]:[0,0,0];
    for(const p of parts)for(let i=0;i<p.xyz.length;i++)p.xyz[i]=(p.xyz[i]-origin[i%3])*scale;
}
