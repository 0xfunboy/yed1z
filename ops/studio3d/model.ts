import {type Part,type Surface,type Vec,bounds,cross,dot,ensure,minus,resize,vec} from './types.ts';

function tint(hex:number,roughness=.68,metallic=0):Surface {
    const f=(i:number)=>Math.pow(((hex>>i)&255)/255,2.2);
    return {color:[f(16),f(8),f(0),1],roughness,metallic};
}

/** Closed lathed shapes. Duplicate UV seam vertices permit repeatable woven and ceramic maps. */
function lathe(label:string,center:Vec,radius:Vec,profile:number[][],surface:Surface,count:number,anchor?:string):Part {
    const xyz:number[]=[],uv:number[]=[],indices:number[]=[];
    for(const [row,[y,r]] of profile.entries())for(let j=0;j<=count;j++) {
        const a=j/count*2*Math.PI;
        xyz.push(center[0]+radius[0]*r*Math.cos(a),center[1]+radius[1]*y,center[2]+radius[2]*r*Math.sin(a));
        uv.push(j/count,1-row/(profile.length-1));
        if(row&&j){
            const d=xyz.length/3-1,c=d-1,b=d-count-1,a=b-1;
            if(profile[row-1][1])indices.push(a,c,b);
            if(r)indices.push(c,d,b);
        }
    }
    return {label,xyz,indices,uv,surface,anchor};
}
export function gauge(){
    const blue=tint(0x287a81,.23),bronze=tint(0xc1894f,.35,.72),cream=tint(0xf8e3b2,.26);
    const parts=[lathe('Enamel',[0,0,0],[.17,1,.17],[[0,0],[0,.78],[.022,.88],[.12,.99],[.3,.95],[.34,1],[.352,1],[.352,.9],[.333,.89],[.05,.72],[.05,0]],blue,40)];
    function band(y:number,r:number,m:Surface) {
        parts.push(lathe('Ring'+parts.length,[0,y,0],[r,.006,r],[[-1,0],[-1,.96],[-.65,1],[.65,1],[1,.96],[1,0]],m,40));
    }
    band(.019,.151,bronze);
    // An open hollow rim keeps sightlines into the cup.
    parts.push(lathe('Rim',[0,.35,0],[.173,.005,.173],[[-1,.88],[-1,1],[1,1],[1,.88],[-1,.88]],bronze,40));
    const handle:Part={label:'Handle',surface:cream,xyz:[],indices:[],uv:[]};
    for(let i=0;i<=24;i++)for(let j=0;j<=10;j++){
        const a=i/24*Math.PI,b=j/10*2*Math.PI,r=.018*Math.cos(b);
        handle.xyz.push(.15+(.11+r)*Math.sin(a),.2+(.108+r)*Math.cos(a),.018*Math.sin(b));
        handle.uv.push(i/24,j/10);
        if(i&&j){const t=i*11+j;handle.indices.push(t-12,t-11,t-1,t-1,t-11,t);}
    }
    parts.push(handle);
    for(let i=0;i<8;i++){
        const y=.085+.028*i;
        const mark=lathe('Level'+i,[0,y,.163],[i%2?.028:.049,.0024,.009],[[ -1,0],[-1,1],[1,1],[1,0]],cream,12);
        parts.push(mark);
    }
    return parts;
}

/** Original harbour worker in a relaxed A pose. Rounded solids are authored in metres, +Y up, +Z forward. */
export function keeper(){
    const parts:Part[]=[];
    const canvas=tint(0x1e6e75),rubber=tint(0x193244),leather=tint(0x924936),brass=tint(0xf5bd64,.36,.53);
    const wool=tint(0xf5a33d),skin=tint(0xba7350),eye=tint(0x1e2630),white=tint(0xffe6bc);
    function oval(name:string,center:Vec,radius:Vec,material:Surface,anchor:string,segments=10){
        const profile=Array.from({length:7},(_,i)=>[-Math.cos(i*Math.PI/6),i===0||i===6?0:Math.sin(i*Math.PI/6)]);
        parts.push(lathe(name,center,radius,profile,material,segments,anchor));
    }
    oval('Pelvis',[0,.89,0],[.182,.135,.126],rubber,'Hips');
    parts.push(lathe('Jacket',[0,1.145,0],[.238,.268,.15],[[-1,0],[-.98,.86],[-.85,.88],[-.55,.79],[.5,.96],[.82,1],[1,.57],[1,0]],canvas,14));
    oval('Belt',[0,.95,0],[.214,.047,.142],leather,'Hips');
    oval('Buckle',[0,.952,.141],[.049,.034,.012],brass,'Hips');
    oval('Neck',[0,1.407,0],[.087,.097,.083],skin,'Neck');
    oval('Scarf',[0,1.4,0],[.15,.061,.14],wool,'Chest');
    oval('Face',[0,1.565,.007],[.145,.164,.132],skin,'Head',16);
    oval('Hair',[0,1.619,-.052],[.158,.148,.111],eye,'Head');
    oval('Nose',[0,1.539,.131],[.024,.029,.028],skin,'Head',8);
    oval('Hat',[0,1.708,-.015],[.169,.106,.166],wool,'Head',14);
    oval('HatRib',[0,1.654,0],[.178,.045,.165],wool,'Head',14);
    for(let i=0;i<3;i++)oval('Tab'+i,[0,1.06+i*.095,.14],[.012,.013,.008],brass,'Spine',6);
    for(const side of [-1,1]){
        const n=side>0?'Left':'Right';
        function at(x:number,y:number,z:number):Vec{return [side*x,y,z];}
        oval(n+'Ear',at(.139,1.545,0),[.031,.049,.025],skin,'Head',8);
        oval(n+'Eye',at(.052,1.578,.133),[.013,.018,.009],eye,'Head',8);
        oval(n+'Light',at(.056,1.584,.141),[.004,.005,.003],white,'Head',6);
        oval(n+'Thigh',at(.105,.681,0),[.106,.266,.117],rubber,n+'UpperLeg');
        oval(n+'Shin',at(.107,.31,-.004),[.091,.232,.088],canvas,n+'LowerLeg');
        oval(n+'Boot',at(.11,.141,0),[.101,.146,.11],leather,n+'Foot');
        oval(n+'Toe',at(.11,.071,.066),[.106,.071,.157],leather,n+'Foot');
        oval(n+'UpperSleeve',at(.284,1.219,0),[.082,.182,.093],canvas,n+'UpperArm');
        oval(n+'Cuff',at(.37,.988,.013),[.073,.143,.082],wool,n+'LowerArm');
        oval(n+'Glove',at(.403,.823,.029),[.065,.096,.075],leather,n+'Hand');
        oval(n+'Thumb',at(.374,.839,.085),[.03,.047,.03],leather,n+'Hand',6);
        for(const [k,degrees] of [[4,21],[3,12],[2,5]]){
            const m=parts[parts.length-k],x=m.xyz[0],y=(bounds([m]).low[1]+bounds([m]).high[1])/2;
            const a=degrees*side*Math.PI/180;
            for(let i=0;i<m.xyz.length;i+=3){
                const dx=m.xyz[i]-x,dy=m.xyz[i+1]-y;
                m.xyz[i]=x+dx*Math.cos(a)-dy*Math.sin(a);
                m.xyz[i+1]=y+dy*Math.cos(a)+dx*Math.sin(a);
            }
        }
    }
    return parts;
}

function weld(part:Part) {
    const index=new Map<string,number>(),seen=new Set<string>();
    const {xyz,uv,colors,indices}=part;
    const out:Part={...part,xyz:[],indices:[],uv:[],colors:colors?[]:undefined};
    const remap=new Map<number,number>();
    function vertex(i:number) {
        if(remap.has(i))return remap.get(i)!;
        const p=vec(xyz,i*3),tex=uv.slice(i*2,i*2+2),color=colors?.slice(i*4,i*4+4);
        const key=p.join(',')+'/'+tex.join(',')+'/'+color?.join(',');
        let k=index.get(key);
        if(k===undefined){
            k=index.size;index.set(key,k);
            out.xyz.push(...p);out.uv.push(...tex);if(color)out.colors!.push(...color);
        }
        remap.set(i,k);
        return k;
    }
    for(let i=0;i<indices.length;i+=3){
        const [a,b,c]=indices.slice(i,i+3),p=vec(xyz,a*3),n=cross(minus(vec(xyz,b*3),p),minus(vec(xyz,c*3),p));
        if(dot(n,n)<1e-24)continue;
        const face=[vertex(a),vertex(b),vertex(c)],key=[...face].sort((a,b)=>a-b).join('/');
        if(!seen.has(key)){out.indices.push(...face);seen.add(key);}
    }
    if(!out.uv.length&&out.indices.length){
        const {low,size}=bounds([out]);
        const [u,v]=[0,1,2].sort((a,b)=>size[b]-size[a]);
        for(let i=0;i<out.xyz.length;i+=3)out.uv.push((out.xyz[i+u]-low[u])/size[u],1-(out.xyz[i+v]-low[v])/size[v]);
    }
    return out;
}

/** Split on topology without allowing isolated triangles to multiply the job budget. */
function islands(part:Part) {
    const parent=Array.from({length:part.xyz.length/3},(_,i)=>i);
    const root=(i:number):number=>{
        while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}
        return i;
    };
    const position=new Map<string,number>();
    for(let i=0;i<parent.length;i++){
        const key=vec(part.xyz,i*3).join(',');
        if(position.has(key))parent[i]=position.get(key)!;
        else position.set(key,i);
    }
    for(let i=0;i<part.indices.length;i+=3){
        const [a,b,c]=part.indices.slice(i,i+3);
        parent[root(b)]=root(a);parent[root(c)]=root(a);
    }
    const chunks=new Map<number,number[]>();
    for(let i=0;i<part.indices.length;i+=3){
        const k=root(part.indices[i]);
        if(!chunks.has(k))chunks.set(k,[]);
        ensure(chunks.size<=96,'Too many disconnected components. Clean the source first.');
        chunks.get(k)!.push(...part.indices.slice(i,i+3));
    }
    return chunks.size===1?[part]:[...chunks.values()].map((indices,i)=>weld({...part,label:part.label+'Piece'+i,indices}));
}

export function prepare(input:Part[],split:boolean,height?:number){
    const cleaned=input.map(weld).filter(p=>p.indices.length);
    const parts=split?cleaned.flatMap(islands):cleaned;
    ensure(parts.length&&parts.length<=96,'No usable geometry within the part limit');
    if(height!==undefined){
        const {size}=bounds(parts);
        ensure(size[1]>1e-4&&size[0]/size[1]>.11&&size[0]/size[1]<1.4&&size[2]/size[1]>.04&&size[2]/size[1]<.7,'Expected an upright humanoid in an A pose');
        resize(parts,height/size[1],true);
    }
    return parts;
}
