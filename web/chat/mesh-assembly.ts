import type {ViewControls} from '../ui/controls.ts';

type V=number[];
interface Primitive {attributes:Record<string,number>;indices:number;material:number;mode?:number;extensions?:unknown;}
interface Node {mesh?:number;translation?:V;children?:number[];matrix?:unknown;scale?:unknown;rotation?:unknown;extensions?:unknown;}
interface Profile {
  buffers: {byteLength:number}[];
  nodes:Node[];
  scene:number;
  scenes:{nodes:number[]}[];
  meshes:{primitives:Primitive[]}[];
  materials:{pbrMetallicRoughness:{baseColorFactor:V}}[];
  bufferViews:{buffer:number;byteOffset:number;byteLength:number;byteStride?:number;extensions?:unknown}[];
  accessors:{bufferView:number;componentType:number;type:string;count:number;byteOffset?:number;sparse?:unknown;normalized?:boolean}[];
  skins?:{joints:number[];skeleton:number}[];
  animations?:{name:string;channels:{sampler:number;target:{node:number;path:string}}[];samplers:{input:number;output:number;interpolation:string}[]}[];
}
interface Track {node:number;position:boolean;times:Float32Array;values:Float32Array}
export interface Playback {
  clips:{name:string;duration:number}[];
  sample:(clip:number,time:number)=>Float32Array;
}

function check(ok:unknown):asserts ok {if(!ok)throw new Error('Unsupported Studio geometry');}
function index(n:number){check(Number.isSafeInteger(n)&&n>=0);return n;}
function point(v:number[]){check(Array.isArray(v)&&v.length===3&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<1e6));return v;}
function local(n:Node){
  check(!n.extensions&&!n.matrix&&!n.rotation&&!n.scale);
  return point(n.translation??[0,0,0]);
}
function multiply([a,b,c,d]:V,[x,y,z,w]:V){
  return [a*w+d*x+b*z-c*y,b*w+d*y+c*x-a*z,c*w+d*z+a*y-b*x,d*w-a*x-b*y-c*z];
}
function rotate([x,y,z,w]:V,[a,b,c]:V){
  const dx=2*(y*c-z*b),dy=2*(z*a-x*c),dz=2*(x*b-y*a);
  return [a+w*dx+y*dz-z*dy,b+w*dy+z*dx-x*dz,c+w*dz+x*dy-y*dx];
}
function key(track:Track,t:number){
  const {times,values,position}=track,n=position?3:4;
  let a=0,b=times.length-1;
  while(b-a>1){const i=(a+b)>>1;if(times[i]<=t)a=i;else b=i;}
  const f=a===b?0:Math.min(1,Math.max(0,(t-times[a])/(times[b]-times[a])));
  const x=Array.from(values.subarray(n*a,n*a+n)),y=values.subarray(n*b,n*b+n);
  const sign=!position&&x.reduce((s,v,d)=>s+v*y[d],0)<0?-1:1;
  const r=x.map((v,d)=>v*(1-f)+sign*y[d]*f);
  return position?r:r.map(v=>v/Math.hypot(...r));
}

/** The Studio writer emits flat translated props and one optional skin with identity rest rotations.
 * Independently check this narrow layout without loading scripts, textures or user-defined extensions. */
export function studioGeometry(doc:Profile,view:DataView,bin:number){
  const count=doc.buffers[0].byteLength;
  check(doc.buffers.length===1&&doc.scene===0&&doc.scenes.length===1&&Array.isArray(doc.nodes)&&doc.nodes.length<=512);
  const roots=doc.scenes[0].nodes;
  check(Array.isArray(roots)&&roots.length<=96&&new Set(roots).size===roots.length);
  type Group={p:Primitive;shift:V;color:number;first:number;start:number;vertices:number;count:number};
  const groups:Group[]=[];
  let vertexCount=0,indexCount=0;
  function lane(id:number,type:string,component=5126){
    const f=doc.accessors[index(id)],b=doc.bufferViews[index(f.bufferView)];
    const width=component===5121?1:4,n=type==='SCALAR'?1:Number(type.at(-1)),len=index(f.count)*width*n;
    check(f.count>0&&f.count<=900000&&f.type===type&&f.componentType===component&&!f.byteOffset&&!f.sparse&&!f.normalized&&
      b.buffer===0&&!b.byteStride&&!b.extensions&&b.byteLength===len&&index(b.byteOffset)+len<=count&&b.byteOffset%4===0);
    const start=bin+b.byteOffset;
    return {start,n:f.count,floats:()=>new Float32Array(view.buffer,start,f.count*n)};
  }
  for(const id of roots){
    const node=doc.nodes[index(id)];
    if(node.mesh===undefined)continue;
    const shift=local(node),prims=doc.meshes[index(node.mesh)].primitives;
    check(!node.children&&Array.isArray(prims)&&prims.length&&groups.length+prims.length<=96);
    for(const p of prims){
      const base=doc.materials[index(p.material)].pbrMetallicRoughness.baseColorFactor;
      check(Array.isArray(base)&&base.length===4&&base.every(x=>Number.isFinite(x)&&x>=0&&x<=1));
      const color=base.slice(0,3).reduce((a,v)=>a*256+Math.round(255*Math.pow(v,1/2.2)),0);
      const vertices=lane(p.attributes.POSITION,'VEC3').n,size=lane(p.indices,'SCALAR',5125).n;
      check(!p.extensions&&(p.mode??4)===4&&size%3===0);
      groups.push({p,shift,color,first:vertexCount,start:indexCount,vertices,count:size});
      vertexCount+=vertices;indexCount+=size;
    }
  }
  check(vertexCount>0&&vertexCount<=180000&&indexCount<=900000);
  const raw=new Float32Array(vertexCount*3),indices=new Uint32Array(indexCount),colors=new Uint32Array(indexCount/3);
  const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];
  for(const g of groups){
    const pos=lane(g.p.attributes.POSITION,'VEC3').floats(),ids=lane(g.p.indices,'SCALAR',5125);
    for(let i=0;i<pos.length;i++){
      const d=i%3,x=pos[i]+g.shift[d];
      check(Number.isFinite(x)&&Math.abs(x)<1e6);
      raw[g.first*3+i]=x;low[d]=Math.min(low[d],x);high[d]=Math.max(high[d],x);
    }
    for(let i=0;i<g.count;i++){
      const id=view.getUint32(ids.start+4*i,true);
      check(id<g.vertices);
      indices[g.start+i]=g.first+id;
    }
    colors.fill(g.color,g.start/3,(g.start+g.count)/3);
  }
  const center=low.map((v,d)=>(v+high[d])/2),extent=Math.max(...high.map((v,d)=>v-center[d]));
  check(extent>1e-8);
  const vertices=raw.map((v,i)=>(v-center[i%3])/extent);
  const result:{vertices:Float32Array;indices:Uint32Array;colors:Uint32Array;playback?:Playback}={vertices,indices,colors};
  if(!doc.skins||!doc.animations||vertexCount>24000||indexCount>72000)return result;
  const ids=doc.skins[0].joints,n=ids.length;
  check(Array.isArray(ids)&&n===21&&doc.skins.length===1&&doc.skins[0].skeleton===0&&ids.every((id,i)=>i===id));
  const parent=ids.map(()=>-1),rest=ids.map(i=>local(doc.nodes[i])),bind:V[]=[];
  for(const i of ids){
    check(i===0||parent[i]>=0);
    const children=doc.nodes[i].children??[];
    check(Array.isArray(children)&&children.length<=n);
    for(const j of children){check(index(j)>i&&j<n&&parent[j]===-1);parent[j]=i;}
    bind.push(rest[i].map((x,d)=>x+(bind[parent[i]]?.[d]??0)));
  }
  const joints=new Uint8Array(vertexCount*4),weights=new Float32Array(vertexCount*4);
  for(const g of groups){
    const j=lane(g.p.attributes.JOINTS_0,'VEC4',5121),w=lane(g.p.attributes.WEIGHTS_0,'VEC4');
    check(j.n===g.vertices&&w.n===g.vertices);
    joints.set(new Uint8Array(view.buffer,j.start,4*j.n),g.first*4);
    weights.set(w.floats(),g.first*4);
  }
  check(joints.every(x=>x<n)&&weights.every(x=>x>=0&&x<=1));
  for(let i=0;i<weights.length;i+=4)check(Math.abs(weights[i]+weights[i+1]+weights[i+2]+weights[i+3]-1)<.001);
  check(Array.isArray(doc.animations)&&doc.animations.length>0&&doc.animations.length<=32);
  let keys=0;
  const clips=doc.animations.map(a=>{
    check(typeof a.name==='string'&&/^(Idle|Walk|Turn|Reach|Retarget[0-9]{1,2})$/.test(a.name));
    check(Array.isArray(a.channels)&&a.channels.length<=n+1);
    let duration=0;
    const tracks=a.channels.map(({target,sampler}):Track=>{
      const s=a.samplers[index(sampler)],node=index(target.node),position=target.path==='translation';
      check(node<n&&s.interpolation==='LINEAR'&&(position?node===0:target.path==='rotation'));
      const times=lane(s.input,'SCALAR').floats(),values=lane(s.output,position?'VEC3':'VEC4').floats();
      keys+=times.length;
      check(keys<=240000&&times.length<=3600&&times.every((t,i)=>t>=0&&t<=120&&(!i||t>times[i-1]))&&
        values.length===times.length*(position?3:4)&&values.every(v=>Number.isFinite(v)&&Math.abs(v)<1e5));
      if(!position)for(let k=0;k<values.length;k+=4)check(Math.abs(Math.hypot(...values.subarray(k,k+4))-1)<.002);
      duration=Math.max(duration,times[times.length-1]);
      return {node,position,times,values};
    });
    check(duration>0);
    return {name:a.name,duration,tracks};
  });
  const animated=new Float32Array(vertices.length);
  function sample(id:number,time:number){
    const clip=clips[index(id)];
    check(clip&&Number.isFinite(time));
    const localRotation=ids.map(()=>[0,0,0,1]),pose=rest.slice(),world:V[]=[],positions:V[]=[];
    for(const track of clip.tracks){
      if(track.position)pose[track.node]=key(track,time);
      else localRotation[track.node]=key(track,time);
    }
    for(const i of ids){
      const p=parent[i],q=world[p]??[0,0,0,1];
      world.push(multiply(q,localRotation[i]));
      positions.push(rotate(q,pose[i]).map((v,d)=>v+(positions[p]?.[d]??0)));
    }
    animated.fill(0);
    for(let i=0;i<vertexCount;i++)for(let j=0;j<4;j++){
      const w=weights[i*4+j];if(!w)continue;
      const bone=joints[i*4+j],start=bind[bone],p=positions[bone],v=i*3;
      const q=rotate(world[bone],[raw[v]-start[0],raw[v+1]-start[1],raw[v+2]-start[2]]);
      for(let d=0;d<3;d++)animated[v+d]+=(q[d]+p[d]-center[d])*w/extent;
    }
    return animated;
  }
  result.playback={clips,sample};
  return result;
}

/** Start with a still frame. Playback is opt-in and stops on close or when hidden. */
export function motionControls(ui:ViewControls,body:HTMLElement,dialog:HTMLDialogElement,motion:Playback,render:()=>void){
  const en=ui.document.documentElement.lang==='en',win=ui.document.defaultView!;
  const field=ui.el('label','',en?'Motion':'Animazione'),select=ui.el('select');
  const label=ui.el('label','',en?'Time':'Tempo'),time=ui.el('input');
  select.append(ui.el('option','',en?'Rest pose':'Posa iniziale'));
  for(const clip of motion.clips)select.append(ui.el('option','',clip.name));
  field.append(select);label.append(time);
  time.type='range';time.step='0.001';time.min='0';time.max='1';time.value='0';time.disabled=true;
  const play=en?'Play':'Riproduci',pause=en?'Pause':'Pausa';
  let pending=0,last=0;
  function stop(){win.cancelAnimationFrame(pending);pending=0;button.textContent=play;}
  function configure(){
    stop();time.disabled=!select.selectedIndex;time.value='0';
    time.max=String(motion.clips[select.selectedIndex-1]?.duration??1);
  }
  function frame(now:number){
    if(!dialog.open||!dialog.isConnected||ui.document.hidden)return stop();
    if(now-last>=1000/24){
      time.valueAsNumber=(time.valueAsNumber+(now-last)/1000)%Number(time.max);
      last=now;render();
    }
    pending=win.requestAnimationFrame(frame);
  }
  const button=ui.button(play,()=>{
    if(pending)return stop();
    if(!select.selectedIndex){select.selectedIndex=1;configure();}
    button.textContent=pause;last=win.performance.now();
    pending=win.requestAnimationFrame(frame);
  });
  select.addEventListener('input',configure);
  time.addEventListener('input',stop);
  dialog.addEventListener('close',stop,{once:true});
  ui.document.addEventListener('visibilitychange',stop);
  dialog.addEventListener('close',()=>ui.document.removeEventListener('visibilitychange',stop),{once:true});
  body.append(field,label,button);
  return ()=>select.selectedIndex>0?motion.sample(select.selectedIndex-1,time.valueAsNumber):undefined;
}
