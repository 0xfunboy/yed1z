import {type Bone,type Clip,type Part,type Quat,type Rig,type Vec,ensure,mul,minus,plus,dot,vec} from './types.ts';

function axis(x:number,y:number,z:number):Quat{
    const n=Math.hypot(x,y,z),k=n?Math.sin(n/2)/n:0;
    return [x*k,y*k,z*k,Math.cos(n/2)];
}
function humanoid(scale:number) {
    const bones:Bone[]=[];
    const joint=(name:string,parent:string,p:Vec)=>bones.push({name,parent:bones.findIndex(b=>b.name===parent),position:mul(p,scale)});
    joint('Hips','',[0,.89,0]);
    joint('Spine','Hips',[0,1.047,0]);joint('Chest','Spine',[0,1.25,0]);
    joint('Neck','Chest',[0,1.401,0]);joint('Head','Neck',[0,1.454,0]);
    for(const side of [-1,1]){
        const s=side===1?'Left':'Right';
        joint(s+'Shoulder','Chest',[.088*side,1.341,0]);
        joint(s+'UpperArm',s+'Shoulder',[.233*side,1.327,0]);
        joint(s+'LowerArm',s+'UpperArm',[.343*side,1.089,0]);
        joint(s+'Hand',s+'LowerArm',[.397*side,.889,.022]);
        joint(s+'UpperLeg','Hips',[.105*side,.893,0]);
        joint(s+'LowerLeg',s+'UpperLeg',[.105*side,.481,.019]);
        joint(s+'Foot',s+'LowerLeg',[.11*side,.12,-.008]);
        joint(s+'Toes',s+'Foot',[.11*side,.057,.127]);
    }
    return bones;
}
function authorClips(bones:Bone[]) {
    const clips:Clip[]=[];
    function clip(name:string,duration:number,sample:(t:number,n:string,side:number)=>Quat) {
        const times=Array.from({length:31},(_,i)=>duration*i/30);
        const tracks=bones.map(b=>({bone:b.name,times,rotations:times.flatMap((_,i)=>sample(i/30,b.name,b.name.startsWith('Left')?1:-1))}))
            .filter(t=>t.rotations.some((x,i)=>i%4!==3&&Math.abs(x)>1e-6));
        clips.push({name,tracks});
    }
    clip('Idle',2.4,(t,n)=>{
        const wave=Math.sin(t*Math.PI*2);
        return n==='Spine'?axis(.036*wave,0,0):n==='Head'?axis(-.026*wave,.075*wave,0):axis(0,0,0);
    });
    // Two-link sagittal IK. Each foot stays planted for 0.36 s at 1.5 m/s.
    const dip=(t:number)=>.016+.046*Math.cos(2*Math.PI*t)**2;
    const l1=Math.hypot(.412,.019),l2=Math.hypot(.361,.027);
    clip('Walk',.72,(t,n,side)=>{
        const a=t*Math.PI*2,s=Math.cos(a)*side,phase=(t+(side<0?.5:0))%1;
        const swing=phase>.5,g=2*Math.PI*(phase-.5);
        const y=.773-dip(t)-(swing?.104*Math.sin(g)**2:0),z=-.008+(swing?-.27*Math.cos(g):.27-1.08*phase);
        const r=Math.hypot(y,z),pitch=Math.atan2(-z,y);
        const thigh=pitch-Math.acos((l1*l1+r*r-l2*l2)/(2*l1*r))+Math.atan2(.019,.412);
        const shin=pitch+Math.acos((l2*l2+r*r-l1*l1)/(2*l2*r))-Math.atan2(.027,.361);
        if(n.endsWith('UpperLeg'))return axis(thigh,0,0);
        if(n.endsWith('LowerLeg'))return axis(shin-thigh,0,0);
        if(n.endsWith('Foot'))return axis(-shin,0,0);
        if(n.endsWith('UpperArm'))return axis(.44*s,0,0);
        if(n.endsWith('LowerArm'))return axis(-.14+.09*s,0,0);
        return n==='Chest'?axis(0,.1*Math.sin(a),0):axis(0,0,0);
    });
    const walk=clips.at(-1)!,times=walk.tracks[0].times;
    walk.root={times,translations:times.flatMap((_,i)=>[0,bones[0].position[1]*(1-dip(i/30)/.89),0])};
    clip('Turn',1,(t,n)=>{
        const u=(1-Math.cos(t*Math.PI))*.5;
        if(n==='Hips')return axis(0,u*Math.PI/2,0);
        if(n==='Chest')return axis(0,.24*Math.sin(t*Math.PI),0);
        if(n.endsWith('LowerLeg'))return axis(.42*Math.pow(Math.sin(t*Math.PI*2),2),0,0);
        return axis(0,0,0);
    });
    clip('Reach',1.25,(t,n)=>{
        const u=Math.sin(Math.PI*t)**2;
        if(n==='RightUpperArm')return axis(-1.28*u,.12*u,.35*u);
        if(n==='RightLowerArm')return axis(-.39*u,0,0);
        if(n==='RightHand')return axis(.25*u,0,0);
        if(n==='Spine')return axis(.33*u,.12*u,0);
        return axis(0,0,0);
    });
    return clips;
}

function alias(name:string) {
    return name.replace(/^mixamorig[:_]?/i,'').replace(/[^a-z0-9]/gi,'').toLowerCase();
}

/** Transfer local quaternion deltas into the reviewed A-pose skeleton. Translation stays with gameplay. */
function retarget(clips:Clip[],bones:Bone[]) {
    const dict=new Map(bones.map(b=>[alias(b.name),b.name]));
    dict.set('pelvis','Hips');dict.set('spine1','Chest');
    for(const side of ['Left','Right']){
        for(const [from,to] of [['UpLeg','UpperLeg'],['Leg','LowerLeg'],['Arm','UpperArm'],['ForeArm','LowerArm'],['ToeBase','Toes']]){
            dict.set(alias(side+from),side+to);
        }
    }
    const result=clips.map((clip,i)=>{
        const used=new Set<string>();
        const tracks=clip.tracks.flatMap(t=>{
            const bone=dict.get(alias(t.bone));
            if(!bone)return [];
            ensure(!used.has(bone),'Ambiguous source bone mapping');
            used.add(bone);
            return [{...t,bone}];
        });
        ensure(tracks.length&&tracks.some(t=>t.times.length>1),'No supported humanoid rotation tracks');
        return {name:'Retarget'+(i+1),tracks,root:clip.root};
    });
    ensure(result.length>0&&result.length<=28,'Expected one to 28 animation clips');
    return result;
}
export function fitRig(height:number,external?:Clip[]):Rig {
    const bones=humanoid(height/1.814),clips=authorClips(bones);
    if(external)clips.push(...retarget(external,bones));
    return {bones,clips};
}

/** Distance to bone segments in bind space. Limit skinning to two normalized influences per vertex. */
export function skin(part:Part,bones:Bone[]) {
    const joints:number[]=[],weights:number[]=[];
    const fixed=bones.findIndex(b=>b.name===part.anchor);
    const segments=bones.map(({name,position},i)=>{
        const child=bones.find((b)=>b.parent===i&&
            (name==='Hips'?b.name==='Spine':name==='Chest'?b.name==='Neck':true));
        const v=child?minus(child.position,position):[0,0,0] as Vec;
        const length=dot(v,v)||1;
        return {p:position,v,length};
    });
    for(let i=0;i<part.xyz.length;i+=3){
        if(fixed>=0){joints.push(fixed,0,0,0);weights.push(1,0,0,0);continue;}
        const vertex=vec(part.xyz,i);
        let first=0,second=0,d1=Infinity,d2=Infinity;
        for(let j=0;j<segments.length;j++){
            const {p,v,length}=segments[j],u=Math.min(1,Math.max(0,dot(minus(vertex,p),v)/length));
            const to=minus(vertex,plus(p,mul(v,u))),d=dot(to,to);
            if(d<d1){second=first;d2=d1;first=j;d1=d;}
            else if(d<d2){second=j;d2=d;}
        }
        const b=(d1+.0005)**2/((d1+.0005)**2+(d2+.0005)**2);
        joints.push(first,second,0,0);weights.push(1-b,b,0,0);
    }
    return {joints,weights};
}
