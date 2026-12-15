import {texturedMesh} from './glb.ts';

/** Deterministic 2.5D silhouette extrusion. No generative model or GPU required.
 * Pixels are sampled at their centres. Clipping against a transparent outer
 * ring also closes shapes that touch an edge of the source image. */
export interface SpriteSource {
    png: Buffer;
    alpha: Uint8Array;
    width: number;
    height: number;
    resolution: number;
}

const generator = 'YED1Z Sprite 3D 2.5D v1';
const maxBytes = 64 * 1024 ** 2;
const validResolution = (n:number) => Number.isSafeInteger(n) && n >= 8 && n <= 128;
const validTexture = (png:Buffer) => png.length >= 40 && png.length <= 24 * 1024 ** 2 &&
    png.toString('hex',0,8) === '89504e470d0a1a0a' && png.toString('ascii',12,16) === 'IHDR' &&
    png.readUInt32BE(16) > 0 && png.readUInt32BE(16) <= 2048 &&
    png.readUInt32BE(20) > 0 && png.readUInt32BE(20) <= 2048;

/** Extract only our own in-bounds PNG. Rigging additionally reconstructs
 * the complete original and checks byte equality before accepting a mesh. */
export function spriteTexture(glb:Buffer) {
    const invalid = () => Error('Expected an unrigged YED1Z 2.5D sprite');
    if (glb.length < 48 || glb.length > maxBytes || glb.readUInt32LE(0)!==0x46546c67 ||
        glb.readUInt32LE(4)!==2 || glb.readUInt32LE(8)!==glb.length || glb.readUInt32LE(16)!==0x4e4f534a) throw invalid();
    const jsonLength=glb.readUInt32LE(12);
    const binary=20+jsonLength;
    if (jsonLength>32768 || jsonLength%4!==0 || binary+8>glb.length ||
        glb.readUInt32LE(binary)!==glb.length-binary-8 || glb.readUInt32LE(binary+4)!==0x004e4942) throw invalid();
    const doc=JSON.parse(glb.toString('utf8',20,binary));
    const resolution=doc?.asset?.extras?.resolution, texture=doc?.bufferViews?.[0];
    if (doc?.asset?.generator!==generator || doc.skins || !validResolution(resolution) ||
        texture?.buffer!==0 || texture?.byteOffset!==0 || !Number.isSafeInteger(texture.byteLength) ||
        texture.byteLength<40 || texture.byteLength>glb.length-binary-8) throw invalid();
    const png=glb.subarray(binary+8,binary+8+texture.byteLength);
    if (!validTexture(png)) throw invalid();
    return {png,resolution:resolution as number};
}

type Point = {u:number;v:number;id:number;edge:boolean};

function geometry(source:SpriteSource) {
    const {width:w,height:h,alpha,png,resolution}=source;
    if (!validResolution(resolution) || !validTexture(png) || !Number.isSafeInteger(w) || !Number.isSafeInteger(h) ||
        w < 1 || h < 1 || w>resolution || h>resolution || alpha.length!==w*h ||
        !alpha.some(a=>a>=128) || !alpha.some(a=>a<128)) throw Error('Use a visible sprite on a transparent PNG background');
    const stride=w+2;
    const field=new Uint8Array(stride*(h+2));
    for (let y=0;y<h;y++) field.set(alpha.subarray(y*w,(y+1)*w),(y+1)*stride+1);
    const scale=Math.max(png.readUInt32BE(16),png.readUInt32BE(20));
    const sx=2*png.readUInt32BE(16)/scale, sy=2*png.readUInt32BE(20)/scale;
    const positions:number[]=[], normals:number[]=[], uv:number[]=[], indices:number[]=[];
    const points=new Map<number,Point>();
    let left=Infinity, right=-Infinity, bottom=Infinity, top=-Infinity;
    function vertex(u:number,v:number,z:number,nx:number,ny:number,nz:number) {
        const id=positions.length/3, x=u*sx, y=(1-v)*sy;
        positions.push(x,y,z);
        left=Math.min(left,x); right=Math.max(right,x); bottom=Math.min(bottom,y); top=Math.max(top,y);
        normals.push(nx,ny,nz);
        uv.push(u,v);
        return id;
    }
    // A clipped edge has a unique shared intersection, independent of the
    // direction in which either adjacent triangle visits it.
    function point(a:number,b=a) {
        if (b<a) [a,b]=[b,a];
        const key=a*field.length+b;
        const prior=points.get(key);
        if (prior) return prior;
        const t=a===b ? 0 : (127.5-field[a])/(field[b]-field[a]);
        const u=(a%stride*(1-t)+b%stride*t-0.5)/w;
        const v=(Math.floor(a/stride)*(1-t)+Math.floor(b/stride)*t-0.5)/h;
        const id=vertex(u,v,0.04,0,0,1);
        vertex(u,v,-0.04,0,0,-1);
        const item={id,u,v,edge:a!==b};
        points.set(key,item);
        return item;
    }
    function clip(triangle:number[]) {
        const poly:Point[]=[];
        for (let i=0;i<3;i++) {
            const a=triangle[i], b=triangle[(i+1)%3];
            if (field[a]>=128) poly.push(point(a));
            if ((field[a]>=128)!==(field[b]>=128)) poly.push(point(a,b));
        }
        // Opposite winding on the back. Extrude only contour edges, never
        // internal grid edges, so transparent holes stay open through the mesh.
        for (let i=2;i<poly.length;i++) {
            const a=poly[0].id,b=poly[i-1].id,c=poly[i].id;
            indices.push(a,b,c, a+1,c+1,b+1);
        }
        for (let i=0;i<poly.length;i++) {
            const a=poly[i], b=poly[(i+1)%poly.length];
            if (!a.edge || !b.edge) continue;
            const dx=(b.u-a.u)*sx, dy=(a.v-b.v)*sy, length=Math.hypot(dx,dy);
            const nx=dy/length,ny=-dx/length;
            const base=vertex(a.u,a.v,0.04,nx,ny,0);
            vertex(a.u,a.v,-0.04,nx,ny,0);
            vertex(b.u,b.v,-0.04,nx,ny,0);
            vertex(b.u,b.v,0.04,nx,ny,0);
            indices.push(base,base+1,base+2,base,base+2,base+3);
        }
    }
    for (let y=0;y<=h;y++) for (let x=0;x<=w;x++) {
        const a=y*stride+x, b=a+stride, c=b+1, d=a+1;
        if (field[a]>=128 && field[c]>=128 && field[b]<128 && field[d]<128) {
            // Diagonally adjacent pixels remain distinct islands.
            clip([a,b,d]); clip([b,c,d]);
        } else {
            clip([a,b,c]); clip([a,c,d]);
        }
    }
    const min=[Infinity,Infinity,Infinity], max=[-Infinity,-Infinity,-Infinity];
    const pivot=[(left+right)/2,bottom,0];
    for (let i=0;i<positions.length;i++) {
        const axis=i%3;
        const value=positions[i]=Math.fround(positions[i]-pivot[axis]);
        min[axis]=Math.min(min[axis],value); max[axis]=Math.max(max[axis],value);
    }
    if (!indices.length || !(top>bottom)) throw Error('Empty sprite silhouette');
    return {positions,normals,uv,indices,min,max};
}

export function encodeSprite(source:SpriteSource,rigged=false) {
    return texturedMesh(geometry(source),{generator,name:'Sprite 2.5D',material:'Sprite',
        png:source.png,resolution:source.resolution,rigged});
}
