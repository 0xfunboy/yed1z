import {type Part, type Vec, cross, dot, ensure, minus, vec} from './types.ts';

/** Collapse short interior edges in independent batches. Keep material groups separated and
 * address welded positions independently of UVs so per-face atlases retain their original tiles. */
function reduce(part:Part,target:number){
    const points:number[]=[],byPosition=new Map<string,number>(),original:number[]=[];
    for(let i=0;i<part.xyz.length;i+=3){
        const p=vec(part.xyz,i),key=p.join(',');
        if(!byPosition.has(key)){byPosition.set(key,byPosition.size);points.push(...p);}
        original.push(byPosition.get(key)!);
    }
    const n=points.length/3,identity=Uint32Array.from(original);
    let faces=part.indices;
    for(let pass=0;pass<32&&faces.length>3*target;pass++){
        const ids=Uint32Array.from(faces,i=>identity[i]);
        const head=new Int32Array(n).fill(-1),next=new Int32Array(ids.length);
        const edges=new Map<number,number>(),blocked=new Uint8Array(n),degree=new Uint32Array(n);
        for(let i=0;i<ids.length;i++){
            const a=ids[i],b=ids[i%3===2?i-2:i+1];
            next[i]=head[a];head[a]=i;degree[a]++;
            const key=Math.min(a,b)*n+Math.max(a,b);
            edges.set(key,(edges.get(key)??0)+1);
        }
        const cost=new Float64Array(edges.size),keys=new Float64Array(edges.size);
        let count=0;
        for(const [key,occurrences] of edges){
            const a=Math.floor(key/n),b=key%n;
            if(occurrences!==2){blocked[a]=1;blocked[b]=1;continue;}
            if(degree[a]<4||degree[b]<4||degree[a]>48||degree[b]>48)continue;
            const d=minus(vec(points,a*3),vec(points,b*3));
            cost[count]=dot(d,d);keys[count++]=key;
        }
        const order=Uint32Array.from({length:count},(_,i)=>i);
        order.sort((a,b)=>cost[a]-cost[b]);
        const change=new Int32Array(n).fill(-1);
        let removed=0;
        function ring(i:number){
            const neighbors=new Set<number>();
            for(let corner=head[i];corner>=0;corner=next[corner]){
                const f=corner-corner%3;
                for(let j=f;j<f+3;j++)if(ids[j]!==i)neighbors.add(ids[j]);
            }
            return neighbors;
        }
        function move(a:number,b:number){
            const pa=vec(points,3*a),pb=vec(points,3*b);
            const normal=(x:Vec,p:Vec,q:Vec)=>cross(minus(p,x),minus(q,x));
            for(let corner=head[a];corner>=0;corner=next[corner]){
                const f=corner-corner%3,i=ids[f+(corner+1)%3],j=ids[f+(corner+2)%3];
                if(i===b||j===b)continue;
                const p=vec(points,3*i),q=vec(points,3*j);
                const x=normal(pa,p,q),y=normal(pb,p,q);
                if(dot(y,y)<1e-24||dot(x,y)<.4*Math.sqrt(dot(x,x)*dot(y,y)))return false;
            }
            change[a]=b;
            return true;
        }
        for(const i of order){
            const a=Math.floor(keys[i]/n),b=keys[i]%n;
            if(blocked[a]||blocked[b])continue;
            const x=ring(a),y=ring(b);
            let common=0;
            for(const p of x)if(y.has(p))common++;
            if(common!==2||!(move(a,b)||move(b,a)))continue;
            for(const p of x)blocked[p]=1;
            for(const p of y)blocked[p]=1;
            removed+=2;
            if(faces.length/3-removed<=target)break;
        }
        if(!removed)break;
        for(let i=0;i<identity.length;i++)if(change[identity[i]]!==-1)identity[i]=change[identity[i]];
        const kept:number[]=[];
        for(let j=0;j<faces.length;j+=3){
            const a=faces[j],b=faces[j+1],c=faces[j+2];
            if(identity[a]!==identity[b]&&identity[b]!==identity[c]&&identity[c]!==identity[a])kept.push(a,b,c);
        }
        ensure(kept.length===faces.length-3*removed&&kept.length,'Inconsistent edge collapse');
        faces=kept;
    }
    const out:Part={...part,xyz:[],indices:[],uv:[],colors:part.colors?[]:undefined};
    const compact=new Int32Array(original.length).fill(-1);
    for(const i of faces){
        if(compact[i]===-1){
            compact[i]=out.xyz.length/3;
            out.xyz.push(...vec(points,identity[i]*3));
            out.uv.push(part.uv[i*2],part.uv[i*2+1]);
            if(part.colors)out.colors!.push(...part.colors.slice(4*i,4*i+4));
        }
        out.indices.push(compact[i]);
    }
    return out;
}

export function simplify(parts:Part[],target:number) {
    const total=parts.reduce((s,p)=>s+p.indices.length/3,0);
    if(total<=target)return parts;
    const reserve=(p:Part)=>Math.min(16,p.indices.length/3);
    const base=parts.reduce((s,p)=>s+reserve(p),0);
    ensure(base<target,'Insufficient budget for the connected components');
    const ratio=(target-base)/(total-base);
    const result=parts.map(p=>{
        const count=p.indices.length/3,k=reserve(p);
        const limit=k+Math.floor((count-k)*ratio);
        return limit<count?reduce(p,limit):p;
    });
    ensure(result.reduce((s,p)=>s+p.indices.length/3,0)<=target,'Topology prevents safe simplification within this budget');
    return result;
}
