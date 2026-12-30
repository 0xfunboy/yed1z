import type {Shot} from './contract.ts';

export const clamp=(n:number)=>Math.min(1,Math.max(0,n));
export function ease(n:number) {
    const x=clamp(n);
    return x*x*(3-2*x);
}
const byte=(n:number)=>Math.round(255*clamp(n));

export function view(s:Shot,i:number){
    const t=i/(s.frames-1),move=ease((t-.24)/.65);
    const pan=s.camera==='pan'?move*2-1:0;
    const push=s.camera==='push'?move:0;
    const framing=Math.max(1,.97*s.height/s.width);
    return {t,pan,push,x:.115+pan*.27,y:1.99-.11*push,z:(4.22-.57*push)*framing,
        fov:33,focus:.86};
}

/** Direct pinhole evaluation of the same vessel, tile plane and sky for every frame.
 * The handle is a rounded tube approximation. Depth is an inverse camera range guide.
 */
export function proxy(s:Shot,i:number,plate:Buffer,depth:Buffer) {
    // 2 × 2 subpixel camera samples. Evaluate geometry at each sample before filtering.
    const cam=view(s,i),w=s.width*2,h=s.height*2;
    const values=new Uint16Array(s.width*s.height*4);
    const pitch=Math.atan2(cam.y-cam.focus,cam.z),sin=Math.sin(pitch),cos=Math.cos(pitch);
    const scale=2*Math.tan(cam.fov*Math.PI/360)/h;
    const slope=.085,r=.566,top=1.54,rim=r+slope*top;
    const startRadius=r+cam.y*slope;
    const C=cam.x*cam.x+cam.z*cam.z-startRadius*startRadius;
    for(let y=0;y<h;y++){
        const v=(h/2-y-.5)*scale,dy=v*cos-sin,dz=-cos-v*sin;
        const tTile=dy<0?-cam.y/dy:Infinity;
        for(let x=0;x<w;x++){
            const o=((y>>1)*s.width+(x>>1))*4,dx=(x+.5-w/2)*scale;
            let red=0,green=0,blue=0,range=tTile;
            const tx=cam.x+dx*tTile,tz=cam.z+dz*tTile;
            const hill=.028*Math.cos(dx*19)+.014*Math.cos(dx*46)+.01*Math.sin(dx*93)-.067;
            if(dy>hill){
                const distance=Math.hypot(dx+.285,dy-.012);
                const bloom=.4*Math.exp(-distance*7);
                const cloud=.065*Math.sin(dx*27+dy*50)*ease((dy+.08)/.05);
                red=.72+bloom+cloud;green=.59+bloom*.85;blue=.49+bloom*.5-cloud;
                if(distance<.03){red=1;green=.97;blue=.77}
                range=Infinity;
            }else if(dy>-.11){
                const haze=ease((dy+.11)/.064);
                red=.31+.23*haze;green=.43+.11*haze;blue=.465+.04*haze;
                range=Infinity;
            }else{
                const a=(tx*.82+tz*.572)*1.44,b=(-tx*.572+tz*.82)*1.44;
                const line=Math.min(Math.abs(a-Math.round(a)),Math.abs(b-Math.round(b)));
                const near=Math.min(.16,Math.max(.004,tTile*tTile/h*.22));
                const grout=1-ease((line-.006+near)/(2*near));
                const tint=.025*Math.sin(Math.floor(a)*15.34+Math.floor(b)*7.178);
                const shadow=Math.exp(-((tx-.43)**2/.75+(tz+.11)**2/.23))*ease((tx+1.4)/.6);
                const contact=Math.exp(-(tx**2+tz**2)*2.1);
                const glint=.42*Math.exp(-((tx+.91)**2*.36+(tz+2.6)**2*.13));
                const occlusion=.27*shadow+.36*contact;
                const floor=.46+tint+glint-.108*grout-occlusion;
                red=floor-.125+glint*.68;green=floor+.046;blue=floor+.06-glint*.49;
            }
            // Rounded elliptical handle. The central opening leaves the tile plane visible.
            const centerT=-cam.z/dz,handleX=cam.x+dx*centerT,handleY=cam.y+dy*centerT;
            if(handleX>.42 && handleX<1.38 && handleY>.26 && handleY<1.48){
                const hx=(handleX-.757)/.402,hy=(handleY-.856)/.443;
                const dist=Math.hypot(hx,hy),q=(dist-1)*.419/.091;
                if(Math.abs(q)<1){
                    const nz=Math.sqrt(1-q*q);
                    range=centerT+.091*nz/dz;
                    const shine=Math.max(0,nz*.58+q*(-.56*hx+.61*hy));
                    const glow=.035+.16*shine+.5*shine**15;
                    red=glow*.84;green=.14+glow*1.14;blue=.16+glow;
                }
            }
            // Solve the analytic ray/frustum intersection, including the open rim and water line.
            const A=dx*dx+dz*dz-(dy*slope)**2;
            const B=cam.x*dx+cam.z*dz-startRadius*dy*slope;
            const D=B*B-A*C;
            if(D>=0){
                const t=(-B-Math.sqrt(D))/A,yy=cam.y+t*dy;
                if(yy>=0 && yy<=top && t<range){
                    range=t;
                    const xx=cam.x+t*dx,zz=cam.z+t*dz,radius=r+slope*yy;
                    const nx=xx/radius,nz=zz/radius;
                    const grain=.009*Math.sin(yy*190+nx*1.8);
                    const light=.15+.85*clamp(-nx*.72+nz*.54-.06);
                    const streak=.22*Math.exp(-((nx+.56)**2)*136)+.12*Math.exp(-((nx-.81)**2)*350);
                    const shine=streak*(.78+.22*Math.sin(yy*3.1))+.095*(1-nz)**2+grain;
                    red=.033+light*.037+shine;green=.16+.295*light+shine;blue=.197+.235*light+shine;
                    const mark=((yy-.355)/.085),tick=Math.round(mark);
                    const ink=(Math.abs(nx+.08)<.011 && yy>.32 && yy<1.24) ||
                        (Math.abs(tick-mark)<.075 && tick>=0 && tick<=10 && nx>-.08 && nx<(tick%5===0?.178:.054));
                    const wave=Math.abs(yy-1.312-.021*Math.sin(nx*16));
                    if(yy>1.49 || yy<.078 || wave<.008 || ink || Math.abs(yy-.208)<.014){
                        const v=.61+.37*light+.16*shine;
                        red=v;green=v*(ink?.96:.71);blue=v*(ink?.76:.315);
                    }
                    if(nx>.228 && nx<.438 && Math.abs(yy-1.034)<.06-(nx-.228)*.27){
                        red=1;green=.59;blue=.262;
                    }
                    const foot=ease(yy/.13)*.38+.62;
                    red*=foot;green*=foot;blue*=foot;
                }
            }
            if(dy<0){
                const t=(top-cam.y)/dy,xx=cam.x+t*dx,zz=cam.z+t*dz;
                const d=Math.hypot(xx,zz);
                if(d<=rim && t<=range){
                    range=t;
                    if(d>rim-.053){
                        const glaze=.35*Math.sin((rim-d)*Math.PI/.053);
                        red=.69+glaze;green=.436+glaze;blue=.193+glaze;
                    }else{
                        const tw=(top-.098-cam.y)/dy,wx=cam.x+tw*dx,wz=cam.z+tw*dz;
                        if(Math.hypot(wx,wz)>rim-.062){
                            red=.08;green=.23;blue=.214;
                        }else{
                            const reflection=.54*Math.exp(-((wx+.29)**2)*9);
                            red=.131+reflection;green=.282+reflection*.89;blue=.313+reflection*.625;
                            range=tw;
                        }
                    }
                }
            }
            const shade=1-.32*(dx*dx+v*v);
            values[o]+=byte(red*shade);values[o+1]+=byte(green*shade);values[o+2]+=byte(blue*shade);
            values[o+3]+=byte(1-range/7);
        }
    }
    for(let i=0;i<depth.length;i++){
        for(let j=0;j<3;j++)plate[i*3+j]=(values[i*4+j]+2)>>2;
        depth[i]=(values[i*4+3]+2)>>2;
    }
}

/** A curved, textured leaf rotating across the lens. Time is normalized over the effect range. */
export function leaf(s:Shot,i:number,rgba:Buffer) {
    const time=(i-s.effectStart)/Math.max(1,s.effectEnd-s.effectStart-1);
    const age=(time-.36)/.47;
    const w=s.width,h=s.height;
    if(age<0 || age>1)return;
    const cx=w*(1.34-1.68*age),cy=h*(.26+.39*age+.027*Math.sin(9*age));
    const tilt=.43+.35*Math.sin(age*6.28),sn=Math.sin(tilt),cs=Math.cos(tilt);
    const size=h*(.249+.035*Math.sin(age*4));
    const twist=.39+.115*Math.sin(age*7.9);
    const center=Math.round(cx);
    for(let y=0;y<h;y++){
        for(let x=Math.max(0,center-Math.ceil(size*1.2));x<Math.min(w,center+Math.ceil(size*1.2));x++){
            const u=((x+.5-cx)*cs+(y+.5-cy)*sn)/size;
            if(Math.abs(u)>=1)continue;
            const v=(-(x+.5-cx)*sn+(y+.5-cy)*cs)/size-.118*(1-u*u);
            const half=twist*(1-u*u)*(1-.18*u),sdf=(half-Math.abs(v))*size;
            const alpha=ease((sdf+1)/2);
            if(alpha===0)continue;
            const vein=Math.abs(u-Math.abs(v)*1.26-Math.round((u-Math.abs(v)*1.26)*7)/7);
            const pale=Math.max(.38*ease((.013-vein)/.013),ease((.024-Math.abs(v))/.024));
            const shade=clamp(.318-.25*u-.46*v+.19*Math.sin(8*v)+pale*.39);
            const offset=(y*w+x)*4;
            rgba[offset]=byte(.22+.57*shade);rgba[offset+1]=byte(.25+.49*shade);
            rgba[offset+2]=byte(.093+.20*shade);rgba[offset+3]=byte(alpha);
        }
    }
}
