/** Estimate a matte only when the entire perimeter agrees, and a single
 * high-contrast object is clearly separated from it. The original alpha of
 * transparent inputs is authoritative. Declined masks leave all data intact. */
export function tripoForeground(rgba:Uint8Array,width:number,height:number) {
    const count=width*height;
    if (!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||
        width>1024||height>1024||rgba.length!==count*4) throw Error('Invalid TripoSR framing buffer');
    let left=width,top=height,right=-1,bottom=-1;
    function include(i:number) {
        const x=i%width,y=Math.floor(i/width);
        left=Math.min(x,left);right=Math.max(x,right);top=Math.min(y,top);bottom=Math.max(y,bottom);
    }
    const bounds=()=>({left,top,width:right-left+1,height:bottom-top+1});
    let opaque=true;
    for(let i=3;i<rgba.length;i+=4) if (rgba[i]!==255) {opaque=false;break;}
    if (!opaque) {
        for(let i=0;i<count;i++) if (rgba[4*i+3]>0) include(i);
        if (right<0) throw Error('Expected a visible object');
        return bounds();
    }
    if (Math.min(width,height)<32) return;
    const border:number[]=[];
    for(let x=0;x<width;x++) border.push(x,count-width+x);
    for(let y=1;y<height-1;y++) border.push(width*y,width*y+width-1);
    const matte=[0,1,2].map(channel=>border.map(i=>rgba[4*i+channel])
        .sort((a,b)=>a-b)[Math.floor(border.length/2)]);
    // Keep an already prepared neutral image at its original framing.
    if (matte.every(v=>Math.abs(v-127)<=6)) return;
    function distance(i:number) {
        return Math.max(Math.abs(rgba[4*i]-matte[0]),Math.abs(rgba[4*i+1]-matte[1]),Math.abs(rgba[4*i+2]-matte[2]));
    }
    const spread=border.map(distance).sort((a,b)=>a-b);
    const noise=spread[Math.floor(border.length*0.98)];
    const threshold=Math.max(14,noise*2+5);
    if (noise>10 || spread.at(-1)!>threshold) return;

    // Only the four-connected exterior is removed. An enclosed light area,
    // even if it matches the matte exactly, remains part of the subject.
    const labels=new Uint8Array(count),queue=new Uint32Array(count);
    function flood(start:number,label:1|2|4) {
        let length=0;
        function visit(i:number) {
            if (label===4 ? labels[i]===3 : !labels[i] && (label===2 || distance(i)<=threshold)) {
                labels[i]=label;
                queue[length++]=i;
            }
        }
        visit(start);
        for(let k=0;k<length;k++) {
            const i=queue[k],x=i%width;
            if (x>0) visit(i-1);
            if (x<width-1) visit(i+1);
            if (i>=width) visit(i-width);
            if (i<count-width) visit(i+width);
        }
        return length;
    }
    const area=count-flood(0,1);
    if (area<count*0.01 || area>count*0.75) return;
    let largest=0,contrast=0;
    for(let i=0;i<count;i++) {
        if (labels[i]===1) continue;
        if (!labels[i]) largest=Math.max(largest,flood(i,2));
        if (distance(i)>threshold*2+12) contrast++;
        include(i);
    }
    if (largest<area*0.95 || contrast<area*0.2) return;
    // A lateral cast shadow on a bright matte can otherwise become a solid
    // shelf under the mesh. Consider only a dimmed patch with nearly the
    // matte's chroma, touching the removed exterior beneath a colorful object.
    if (Math.min(...matte)>=170) {
        let colorful=0;
        for(let i=0;i<count;i++) if(labels[i]===2) {
            const r=matte[0]-rgba[4*i],g=matte[1]-rgba[4*i+1],b=matte[2]-rgba[4*i+2];
            const low=Math.min(r,g,b),high=Math.max(r,g,b);
            if (high-low>=50) colorful++;
            if (high>threshold && high<=120 && low>=-4 && high-low<=30) labels[i]=3;
        }
        if (colorful>area*0.6) for(let i=0;i<count;i++) if(labels[i]===3) {
            const n=flood(i,4);
            if (n<0.02*area || n>0.20*area || Math.floor(i/width)<top+(bottom-top)*0.6) continue;
            let x=0,edge=0;
            for(let k=0;k<n;k++) {
                const id=queue[k];
                x+=id%width;
                if (labels[id-1]===1 || labels[id+1]===1 || labels[id-width]===1 || labels[id+width]===1) edge++;
            }
            if (edge<Math.sqrt(n) || Math.abs(x/n-(left+right)/2)<(right-left)*0.18) continue;
            for(let k=0;k<n;k++) labels[queue[k]]=1;
            break;
        }
    }
    left=width;top=height;right=bottom=-1;
    for(let i=0;i<count;i++) {
        if(labels[i]===1) rgba[4*i+3]=0;
        else include(i);
    }
    return bounds();
}
