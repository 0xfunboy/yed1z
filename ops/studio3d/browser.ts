import {createHash} from 'node:crypto';

// Keep the runtime self-contained so a downloaded project also works from file://.
// The only dynamic script inputs are generated GLB bytes, a hex id and normalized numbers.
function play(character:string,gauge:string,key:string,scale:number,offset:number[]) {
    type V=number[];
    type Face={a:V;b:V;c:V;depth:number;color:string};
    type Primitive={attributes:{POSITION:number;JOINTS_0?:number;WEIGHTS_0?:number};indices:number;material:number};
    type Track={bone:number;times:V;data:V;position:boolean};
    type Matrix={r:V;p:V};
    const $=(id:string)=>document.getElementById(id)!;
    const screen=$('quay') as HTMLCanvasElement;
    const ctx=screen.getContext('2d',{alpha:false})!;
    const {sin,cos,min,max,round}=Math;
    const held=new Set<string>();
    const plus=(a:V,b:V)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
    const sub=(a:V,b:V)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
    const cross=(a:V,b:V)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
    const multiply=([a,b,c,d]:V,[x,y,z,w]:V)=>[a*w+d*x+b*z-c*y,b*w+d*y+c*x-a*z,c*w+d*z+a*y-b*x,d*w-a*x-b*y-c*z];
    function rotate(q:V,v:V) {
        const [x,y,z,w]=q,[a,b,c]=v,dx=2*(y*c-z*b),dy=2*(z*a-x*c),dz=2*(x*b-y*a);
        return [a+w*dx+y*dz-z*dy,b+w*dy+z*dx-x*dz,c+w*dz+x*dy-y*dx];
    }
    const identity=[0,0,0,1];
    let origin:V=[0,0,1.62],angle=0,stage=0,action=0,clock=0,clip='Idle';
    const save='quay.'+key;
    try{const a=Number(localStorage.getItem(save));if(a===1||a===2)stage=a;}catch{$('saved').innerText='Session only';}
    function state(value:number,persist=true){
        stage=value;
        $('objective').textContent=['Open the chest','Take the pack to the gauge','Delivery complete'][stage];
        $('progress').textContent=stage+' / 2';
        $('pack').hidden=stage<1;
        document.body.dataset.stage=String(stage);
        if(persist)try{localStorage.setItem(save,String(stage));}catch{$('saved').innerText='Session only';}
    }
    state(stage,false);
    function interact(){
        if(action||stage>=2)return;
        const [x,z]=stage===0?[0,-1]:[2.4,-1.3];
        if(Math.hypot(origin[0]-x,origin[2]-z)<1.34){
            action=1.25;angle=Math.atan2(x-origin[0],z-origin[2]);
        }
    }
    function reset(){action=0;angle=0;origin=[0,0,1.62];state(0);}
    window.addEventListener('keydown',e=>{
        if(!['KeyW','KeyS','KeyA','KeyD','ArrowLeft','ArrowUp','ArrowDown','ArrowRight','KeyE','Space','KeyR'].includes(e.code))return;
        if(e.code==='Space'&&e.target instanceof HTMLButtonElement)return;
        e.preventDefault();held.add(e.code);
        if(!e.repeat&&['KeyE','Space'].includes(e.code))interact();
        if(e.code==='KeyR')reset();
    });
    window.addEventListener('keyup',e=>held.delete(e.code));
    window.addEventListener('blur',()=>held.clear());
    $('use').onclick=interact;$('reset').onclick=reset;
    for(const button of document.querySelectorAll<HTMLButtonElement>('[data-key]')){
        const k=button.dataset.key!;
        button.onpointerdown=e=>{button.setPointerCapture(e.pointerId);held.add(k);};
        button.onlostpointercapture=button.onpointercancel=button.onpointerup=()=>held.delete(k);
    }

    function model(data:string){
        const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0)),length=new DataView(bytes.buffer).getUint32(12,true);
        const doc=JSON.parse(new TextDecoder().decode(bytes.subarray(20,length+20)));
        function values(i:number){
            const a=doc.accessors[i],b=doc.bufferViews[a.bufferView];
            const T=a.componentType===5121?Uint8Array:a.componentType===5125?Uint32Array:Float32Array;
            return Array.from(new T(bytes.buffer,length+28+b.byteOffset,b.byteLength/T.BYTES_PER_ELEMENT));
        }
        const groups=doc.meshes.flatMap((m:{primitives:Primitive[]},i:number)=>m.primitives.map(p=>{
            const node=doc.nodes.find((n:{mesh?:number})=>n.mesh===i);
            const rgb=doc.materials[p.material].pbrMetallicRoughness.baseColorFactor.slice(0,3).map((v:number)=>255*v**(1/2.2));
            const positions=values(p.attributes.POSITION);
            return {rgb,indices:values(p.indices),positions,joints:p.attributes.JOINTS_0===undefined?[]:values(p.attributes.JOINTS_0),
                weights:p.attributes.WEIGHTS_0===undefined?[]:values(p.attributes.WEIGHTS_0),shift:node.translation??[0,0,0]};
        })) as {rgb:V;indices:V;positions:V;joints:V;weights:V;shift:V}[];
        const inv=doc.skins?values(doc.skins[0].inverseBindMatrices):[];
        const bones=doc.skins?.[0].joints.map((id:number)=>{
            const n=doc.nodes[id];
            return {name:n.name,parent:doc.nodes.findIndex((p:{children?:number[]})=>p.children?.includes(id)),p:n.translation,inv:inv.slice(16*id+12,16*id+15)};
        })??[];
        const clips:Record<string,Track[]>={};
        for(const a of doc.animations??[]) {
            clips[a.name]=[];
            for(const ch of a.channels){
                const sampler=a.samplers[ch.sampler];
                clips[a.name].push({bone:ch.target.node,times:values(sampler.input),data:values(sampler.output),position:ch.target.path==='translation'});
            }
        }
        return {bones,groups,clips};
    }
    const body=model(character),prop=model(gauge);
    function pose(){
        const rotations:V[]=[],world:Matrix[]=[],translations:V[]=[];
        for(const t of body.clips[clip]){
            const duration=t.times[t.times.length-1],s=clip==='Reach'?min(clock,duration):clock%duration;
            let k=1;
            while(k<t.times.length-1&&s>t.times[k])k++;
            const v=(s-t.times[k-1])/(t.times[k]-t.times[k-1]);
            const n=t.position?3:4;
            const q=t.data.slice(n*k-n,n*k).map((x,i)=>x*(1-v)+v*t.data[n*k+i]);
            if(t.position){translations[t.bone]=q;continue;}
            const norm=Math.hypot(...q)||1;
            rotations[t.bone]=q.map(c=>c/norm);
        }
        for(const [i,b]of body.bones.entries()){
            const parent=world[b.parent]??{r:[0,sin(angle/2),0,cos(angle/2)],p:origin};
            world.push({r:multiply(parent.r,rotations[i]??identity),p:plus(parent.p,rotate(parent.r,translations[i]??b.p))});
        }
        return world;
    }
    function project([x,y,z]:V):V {return [480+x*112,323+z*62-y*92, .56*y+.83*z];}
    let faces:Face[]=[];
    function triangle(a:V,b:V,c:V,color:V){
        const n=cross(sub(b,a),sub(c,a)),l=Math.hypot(...n)||1;
        const light=.63+.42*max(0,(-.47*n[0]+.8*n[1]+.37*n[2])/l);
        const x=project(a),y=project(b),z=project(c);
        faces.push({a:x,b:y,c:z,depth:x[2]+y[2]+z[2],color:'rgb('+color.map(v=>round(v*light)).join(',')+')'});
    }
    function drawModel(shape:typeof body,bones:Matrix[]){
        for(const g of shape.groups){
            const points:V[]=[];
            for(let i=0;i<g.positions.length;i+=3){
                const p=g.positions.slice(i,i+3);
                if(!bones.length){points.push(plus([2.4,.91,-1.3],plus(offset,plus(p,g.shift).map(x=>x*scale))));continue;}
                const a=[0,0,0];
                for(let j=0;j<4;j++){
                    const k=i/3*4+j,w=g.weights[k];if(!w)continue;
                    const id=g.joints[k],b=bones[id],x=plus(b.p,rotate(b.r,plus(p,shape.bones[id].inv)));
                    for(let d=0;d<3;d++)a[d]+=x[d]*w;
                }
                points.push(a);
            }
            const f=g.indices;
            for(let i=0;i<f.length;i+=3)triangle(points[f[i]],points[f[i+1]],points[f[i+2]],g.rgb);
        }
    }
    function box(center:V,size:V,color:V,rotation=identity){
        const corners=Array.from({length:8},(_,i)=>plus(center,rotate(rotation,size.map((x,j)=>x*(i&(1<<j)?.5:-.5)))));
        for(const [a,b,c,d]of [[4,5,7,6],[1,0,2,3],[2,6,7,3],[0,1,5,4],[5,1,3,7],[0,4,6,2]]){
            triangle(corners[a],corners[b],corners[c],color);
            triangle(corners[a],corners[c],corners[d],color);
        }
    }
    const waves=ctx.createLinearGradient(0,0,0,570);
    waves.addColorStop(0,'#acdace');waves.addColorStop(.4,'#308a91');waves.addColorStop(1,'#0e4859');
    function scenery(t:number){
        ctx.fillStyle=waves;ctx.fillRect(0,0,960,570);
        ctx.fillStyle='#ffeda6';ctx.beginPath();ctx.arc(670,52,30,0,Math.PI*2);ctx.fill();
        for(let i=0;i<160;i++){
            const y=85+(i*79)%490,x=(i*163)%960+sin(t+i)*12;
            ctx.fillStyle=i%3?'#cff2dd55':'#f9ce7673';ctx.fillRect(x,y,14+(i%6)*5,1.6);
        }
        for(let i=0;i<3;i++){
            const x=137+i*56+sin(t*.7+i)*13,y=67-i*14;
            ctx.strokeStyle='#18666c';ctx.lineWidth=2;ctx.beginPath();
            ctx.moveTo(x,y);ctx.quadraticCurveTo(x+7,y-4,x+13,y+1);
            ctx.quadraticCurveTo(x+20,y-5,x+27,y);ctx.stroke();
        }
        ctx.fillStyle='#7b4937';ctx.fillRect(48,142,864,390);
        for(let i=0;i<16;i++){
            const y=143+i*22.4;
            ctx.fillStyle=['#ce965e','#dfac77','#d7a068'][i%3];ctx.fillRect(48,y,864,21.4);
            ctx.fillStyle='#8c5c3c6b';
            for(const x of [70,462+(i%2)*76,886])ctx.fillRect(x,y+8,4,3);
            ctx.fillRect(453+(i%2)*76,y,1.4,22);
            for(let j=0;j<6;j++)ctx.fillRect(75+(i*79+j*127)%725,y+5+(i*7+j*3)%11,44,1);
        }
        for(const [x,z]of [[0,-1],[2.4,-1.3],[origin[0],origin[2]]]){
            const v=project([x,0,z]);ctx.fillStyle='#512d3b55';ctx.beginPath();ctx.ellipse(v[0]+16,v[1],49,15,-.07,0,Math.PI*2);ctx.fill();
        }
        for(const x of [-3.65,3.65])for(const z of [-2.55,0,2.55]){
            box([x,.07,z],[.25,1.4,.25],[117,69,55]);
            box([x,.63,z],[.27,.12,.27],[253,213,147]);
        }
        box([0,.27,-1],[1.12,.54,.68],[158,79,51]);
        for(const x of [-.39,.39])box([x,.27,-1],[.08,.56,.71],[235,165,73]);
        const open=stage===1&&action>0&&action<=.625?min(1,(.625-action)*3):stage?1:0;
        const q=[sin(-open*.765),0,0,cos(-open*.765)];
        const hinge=[0,.54,-1.34];
        box(plus(hinge,rotate(q,[0,.085,.34])),[1.18,.17,.7],[221,123,53],q);
        box(plus(hinge,rotate(q,[0,0,.71])),[.16,.2,.06],[255,222,141],q);
        box([2.4,.45,-1.3],[.59,.9,.59],[46,92,104]);
        drawModel(prop,[]);
    }
    function tick(dt:number){
        let next='Idle';
        const axis=(a:string,b:string)=>Number(held.has(a)||held.has(b));
        const dx=axis('KeyD','ArrowRight')-axis('KeyA','ArrowLeft'),dz=axis('KeyS','ArrowDown')-axis('KeyW','ArrowUp');
        const d=Math.hypot(dx,dz);
        if(action>0){
            next='Reach';
            const before=action;action=max(0,action-dt);
            if(before>.625&&action<=.625)state(stage+1);
        }else if(d){
            const step=1.5*body.bones[0].p[1]/.89*dt/d;
            const x=min(3.3,max(-3.3,origin[0]+dx*step)),z=min(2.36,max(-2.36,origin[2]+dz*step));
            if(Math.hypot(x,z+1)>.81&&Math.hypot(x-2.4,z+1.3)>.59&&(x!==origin[0]||z!==origin[2])){
                origin=[x,0,z];next='Walk';
            }
            angle=Math.atan2(dx,dz);
        }
        if(clip!==next){clock=0;clip=next;}else clock+=dt;
        screen.dataset.motion=clip;
        screen.dataset.position=origin.map(x=>x.toFixed(2)).join(',');
    }
    let previous=0;
    function frame(ms:number){
        requestAnimationFrame(frame);
        if(ms-previous<31)return;
        const dt=min(.08,(ms-previous)/1000);previous=ms;tick(dt);
        faces=[];scenery(ms/1000);
        const joints=pose();drawModel(body,joints);
        if(stage){
            const b=joints[2];
            box(plus(b.p,rotate(b.r,[0,-.038,-.202])),[.34,.4,.2],[207,83,43],b.r);
            box(plus(b.p,rotate(b.r,[0,-.073,-.303])),[.26,.18,.046],[238,177,88],b.r);
        }
        faces.sort((a,b)=>a.depth-b.depth);
        ctx.lineWidth=.85;ctx.lineJoin='round';
        for(const f of faces){
            ctx.fillStyle=ctx.strokeStyle=f.color;
            ctx.beginPath();ctx.moveTo(f.a[0],f.a[1]);ctx.lineTo(f.b[0],f.b[1]);ctx.lineTo(f.c[0],f.c[1]);
            ctx.closePath();ctx.fill();ctx.stroke();
        }
        if(stage<2){
            const [x,y]=project(stage?[2.4,1.62,-1.3]:[0,1.2,-1]);
            const top=y+5*sin(ms/300);
            ctx.fillStyle='#ffdf80';ctx.strokeStyle='#12353a';ctx.lineWidth=3;
            ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x-12,top-16);ctx.lineTo(x+12,top-16);ctx.closePath();ctx.fill();ctx.stroke();
        }
    }
    requestAnimationFrame(frame);
}
export function browserGame(character:Buffer,asset:Buffer,key:string,scale:number,offset:number[]) {
    const script='('+play.toString()+')('+[character.toString('base64'),asset.toString('base64'),key,scale,offset].map(x=>JSON.stringify(x)).join(',')+');';
    const signature=createHash('sha256').update(script).digest('base64');
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${signature}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Lantern Quay</title><style>
*{box-sizing:border-box}body{margin:0;background:#10292e;color:#ffe9b7;font:16px/1.5 system-ui,sans-serif}
main{width:min(980px,100%);margin:auto;padding:18px}header,footer,.row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
small,#saved{color:#8fcfc1;letter-spacing:.07em;font-size:12px}h1{font-size:clamp(29px,5vw,47px);letter-spacing:-.04em;margin:0;line-height:1.13}
section{margin:16px 0;padding:16px;background:#1a4144;border-radius:12px}.row{margin-bottom:12px}.row b{font-size:19px;color:#fff4db}
#progress{color:#ffd681;font-weight:bold}canvas{width:100%;height:auto;display:block;border-radius:6px;touch-action:none}
button{color:#caf0da;background:#244f52;border:1px solid #609e93;padding:12px 19px;font:bold 17px system-ui;cursor:pointer;min-height:48px;border-radius:9px;user-select:none;touch-action:none}button:active{background:#52756b}button:focus-visible{outline:2px solid white}
#use{background:#ffcf74;color:#3e342a;border-color:#ffc874}#pack{color:#ffe18e}.controls{display:flex;gap:4px}p{margin:0;color:#9dcdc3;font-size:14px}
@media(max-width:620px){main{padding:10px}section{padding:8px}.row b{font-size:16px}.controls button{padding:9px 13px}#use{padding:9px 12px}p{width:100%}}
</style></head>
<body><main><header><div><small>HARBOR POST &nbsp; / &nbsp; 01</small><h1>Lantern Quay</h1></div><button id="reset">Reset</button></header>
<section><div class="row"><b id="objective" aria-live="polite"></b><span id="pack" hidden>Pack equipped</span><span id="progress"></span></div>
<canvas id="quay" width="960" height="570" aria-label="Move the keeper toward the yellow marker and use E to interact."></canvas></section>
<footer><div class="controls"><button aria-label="Left" data-key="ArrowLeft">←</button><button aria-label="Up" data-key="ArrowUp">↑</button><button aria-label="Down" data-key="ArrowDown">↓</button><button aria-label="Right" data-key="ArrowRight">→</button></div>
<button id="use">Use · E</button><p>Move with WASD or arrows. Press E at the marker.<br><span id="saved">Progress saved on this device</span></p></footer></main>
<script>${script}</script></body></html>`;
}
