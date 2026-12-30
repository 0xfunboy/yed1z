import { canonicalBase64Bytes } from '../../src/shared/attachment-formats.ts';
import { openDialog } from '../ui/dialog.ts';
import type { ViewControls } from '../ui/controls.ts';
import { onPreviewVisible } from './image-preview.ts';
import { textureRenderer, type TextureRenderer } from './mesh-texture.ts';
import { studioGeometry, motionControls, type Playback } from './mesh-assembly.ts';
interface Mesh {
  vertices: Float32Array;
  indices: Uint32Array;
  colors?: Uint32Array;
  playback?: Playback;
  texture?: { png: Uint8Array<ArrayBuffer>; uv: Float32Array };
}
function valid(ok: unknown): asserts ok {
  if (!ok) throw new Error('Unsupported GLB');
}
const offset = (v: unknown) => {
  valid(typeof v === 'number' && Number.isSafeInteger(v) && v >= 0);
  return v;
};
/** The narrow Studio profile supports assemblies. Generic GLBs show the first
 * triangle primitive. This decoder never resolves URLs or executes file content. */
export function meshGeometry(content: string, bytes: number, modelId?: string): Mesh {
  valid(bytes >= 32 && canonicalBase64Bytes(content,8 * 1024 ** 2) === bytes);
  const raw = atob(content);
  const buffer = new Uint8Array(bytes);
  for (let i=0; i<bytes; i++) buffer[i] = raw.charCodeAt(i);
  const view = new DataView(buffer.buffer);
  const word = (at: number) => view.getUint32(at,true);
  valid(word(0) === 0x46546c67 && word(4) === 2 && word(8) === bytes && word(16) === 0x4e4f534a);
  const length = word(12), bin = 28 + length;
  valid(length <= 512 * 1024 && bin % 4 === 0 && bin <= bytes && word(bin-4) === 0x004e4942 && bin + word(bin-8) === bytes);
  const gltf = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(20,20+length)));
  const mesh = gltf.meshes?.[0]?.primitives?.[0];
  const data = gltf.buffers?.[0];
  valid(gltf.asset?.version === '2.0' && mesh && !mesh.extensions && (mesh.mode ?? 4) === 4 &&
    data && data.uri === undefined && offset(data.byteLength) <= bytes - bin);
  if (gltf.asset.generator === 'YED1Z Studio 3D') return studioGeometry(gltf,view,bin);
  function range(id: unknown, type: 'VEC3'|'VEC2'|'SCALAR') {
    const field = gltf.accessors[offset(id)];
    const block = gltf.bufferViews[offset(field.bufferView)];
    const size = field.componentType === 5125 ? 4 : field.componentType === 5123 ? 2 : field.componentType === 5121 ? 1 : 0;
    valid(!field.sparse && !field.normalized && !block.extensions && block.buffer === 0 && field.type === type &&
      (type === 'SCALAR' ? size : field.componentType === 5126));
    const width = type === 'VEC3' ? 12 : type === 'VEC2' ? 8 : size;
    const stride = offset(block.byteStride ?? width);
    const start = offset(block.byteOffset ?? 0);
    const shift = offset(field.byteOffset ?? 0);
    const count = offset(field.count);
    valid(stride >= width && stride <= 252 && start + offset(block.byteLength) <= data.byteLength &&
      count > 0 && count <= (type === 'SCALAR' ? 1_200_000 : 400_000) && shift + (count-1)*stride + width <= block.byteLength);
    return {start:bin+start+shift,count,stride,size};
  }
  const pos = range(mesh.attributes.POSITION,'VEC3');
  const vertices = new Float32Array(3*pos.count);
  const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
  for (let i=0; i<pos.count; i++) for (let d=0; d<3; d++) {
    const v = view.getFloat32(pos.start + i*pos.stride + 4*d,true);
    valid(Number.isFinite(v));
    vertices[3*i+d] = v;
    min[d] = Math.min(min[d],v);
    max[d] = Math.max(max[d],v);
  }
  const center = min.map((v,d) => (v+max[d])/2);
  const radius = Math.max(...max.map((v,d) => v-center[d]));
  valid(radius > 0);
  for (let i=0; i<vertices.length; i++) vertices[i] = (vertices[i]-center[i%3])/radius;
  const ids = mesh.indices === undefined ? undefined : range(mesh.indices,'SCALAR');
  const count = ids?.count ?? pos.count;
  valid(count % 3 === 0);
  const indices = new Uint32Array(count);
  for (let i=0; i<count; i++) {
    if (!ids) { indices[i]=i; continue; }
    const at = ids.start + i*ids.stride;
    const n = ids.size === 4 ? word(at) : ids.size === 2 ? view.getUint16(at,true) : view.getUint8(at);
    valid(n < pos.count);
    indices[i] = n;
  }
  const result: Mesh = {vertices,indices};
  const sprite = gltf.asset.generator === 'YED1Z Sprite 3D 2.5D v1' && (modelId === 'sprite-extrude' || modelId === 'sprite-rig');
  const tripo = gltf.asset.generator === 'YED1Z TripoSR v1' && (modelId === 'triposr' || modelId === 'sprite-rig');
  if ((!sprite && !tripo) || count > 600_000) return result;
  try {
    const image = gltf.images[0], block = gltf.bufferViews[0];
    valid(mesh.material === 0 && gltf.materials[0].pbrMetallicRoughness.baseColorTexture.index === 0 &&
      gltf.textures[0].source === 0 && image.uri === undefined && image.mimeType === 'image/png' && image.bufferView === 0 &&
      block.buffer === 0 && block.byteOffset === 0 && !block.extensions && offset(block.byteLength) >= 40 && block.byteLength <= data.byteLength);
    const header = (at: number) => view.getUint32(bin + at);
    valid(header(0) === 0x89504e47 && header(4) === 0x0d0a1a0a && header(8) === 13 && header(12) === 0x49484452 &&
      header(16) > 0 && header(16) <= 2048 && header(20) > 0 && header(20) <= 2048);
    const coords = range(mesh.attributes.TEXCOORD_0,'VEC2');
    valid(coords.count === pos.count);
    const uv = new Float32Array(2*coords.count);
    for (let i=0; i<coords.count; i++) for (let d=0; d<2; d++) {
      const v = view.getFloat32(coords.start + i*coords.stride + 4*d,true);
      valid(v >= 0 && v <= 1);
      uv[2*i+d] = v;
    }
    result.texture = {png:buffer.slice(bin,bin+block.byteLength),uv};
  } catch { /* An unsupported material doesn't prevent a geometry-only preview. */ }
  return result;
}

/** Shared orthographic projection keeps the pose stable on context loss. */
function project(vertices: Float32Array, points: Float32Array, yaw: number, tilt: number) {
  const a = yaw*Math.PI/180, b = tilt*Math.PI/180;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  let extent = 0;
  for (let i=0;i<points.length;i+=3) {
    const x = vertices[i], y = vertices[i+1], z = vertices[i+2];
    const depth = z*ca - x*sa;
    points[i] = x*ca + z*sa;
    points[i+1] = -y*cb + depth*sb;
    points[i+2] = y*sb + depth*cb;
    extent = Math.max(extent,Math.abs(points[i]),Math.abs(points[i+1]));
  }
  return .88 / Math.max(extent,1);
}

interface Frame {points: Float32Array; image?: ImageData; depth?: Float32Array}

/** Bounded, depth-tested software preview also works in a GPU-disabled editor.
 * Excessive triangle overlap falls back to plotting the geometry's vertices. */
function draw(ctx: CanvasRenderingContext2D, indices: Uint32Array, frame: Frame, zoom: number, texture?: TextureRenderer, colors?: Uint32Array) {
  const size = ctx.canvas.width;
  const {points} = frame;
  if (texture?.render?.(points,zoom)) return true;
  const scale = size * zoom / 2;
  for (let i=0;i<points.length;i++) points[i] = points[i]*scale + (i%3===2 ? 0 : size/2);
  const image = frame.image ??= ctx.createImageData(size,size);
  const depth = frame.depth ??= new Float32Array(size*size);
  image.data.fill(0); depth.fill(-Infinity);
  const pixel = (x:number,y:number,z:number,shade:number,u?:number,v?:number,color?:number) => {
    const i = size*y+x;
    if (depth[i] >= z) return;
    depth[i] = z;
    if (texture && u !== undefined && v !== undefined) {
      // Match the GLB's clamp-to-edge linear sampling, including small UV atlas tiles.
      const {width,height,data} = texture.pixels;
      const s = Math.min(width-1,Math.max(0,u*width-.5)), t = Math.min(height-1,Math.max(0,v*height-.5));
      const left = Math.floor(s), top = Math.floor(t), fx = s-left, fy = t-top;
      const start = 4*(top*width+left), dx = left+1<width ? 4 : 0, dy = top+1<height ? width*4 : 0;
      for (let d=0; d<3; d++) {
        const j = start+d, k = j+dy;
        const a = data[j]*(1-fx)+data[j+dx]*fx, b = data[k]*(1-fx)+data[k+dx]*fx;
        image.data[i*4+d] = ((1-fy)*a+fy*b)*shade;
      }
    } else if (color !== undefined) {
      for (let d=0; d<3; d++) image.data[i*4+d] = ((color >> (16-8*d)) & 255) * shade;
    } else {
      image.data[i*4] = 32 + 130*shade;
      image.data[i*4+1] = 80 + 130*shade;
      image.data[i*4+2] = 132 + 110*shade;
    }
    image.data[i*4+3] = 255;
  };
  let budget = 8_000_000;
  for (let i=0;i<indices.length;i+=3) {
    const p = indices[i]*3, q = indices[i+1]*3, r = indices[i+2]*3;
    const x = points[p], y = points[p+1], z = points[p+2];
    const ux = points[q]-x, uy = points[q+1]-y, uz = points[q+2]-z;
    const vx = points[r]-x, vy = points[r+1]-y, vz = points[r+2]-z;
    const nz = ux*vy-uy*vx;
    if (Math.abs(nz)<1e-8) continue;
    const nx = uy*vz-uz*vy, ny = uz*vx-ux*vz;
    const length = Math.hypot(nx,ny,nz);
    const light = (.65*nz-.42*nx-.63*ny)*Math.sign(nz)/length;
    const shade = texture ? .62 + .38*Math.abs(nz)/length : colors ? .54 + .46*Math.max(0,light) : .2 + .8*Math.max(0,light);
    const left = Math.ceil(Math.min(x,x+ux,x+vx)), right = Math.floor(Math.max(x,x+ux,x+vx));
    const top = Math.ceil(Math.min(y,y+uy,y+vy)), bottom = Math.floor(Math.max(y,y+uy,y+vy));
    budget -= (right-left+1)*(bottom-top+1);
    if (budget < 0) {
      image.data.fill(0); depth.fill(-Infinity);
      for (let j=0;j<points.length;j+=3) pixel(Math.round(points[j]),Math.round(points[j+1]),points[j+2],.7);
      break;
    }
    for (let py=top;py<=bottom;py++) for (let px=left;px<=right;px++) {
      const u = ((px-x)*vy-(py-y)*vx)/nz, v = ((py-y)*ux-(px-x)*uy)/nz;
      if (u<0 || v<0 || u+v>1) continue;
      let s: number | undefined, t: number | undefined;
      if (texture) {
        const {uv} = texture;
        const a = indices[i]*2, b = indices[i+1]*2, c = indices[i+2]*2;
        s = uv[a]*(1-u-v) + uv[b]*u + uv[c]*v;
        t = uv[a+1]*(1-u-v) + uv[b+1]*u + uv[c+1]*v;
      }
      pixel(px,py,z+u*uz+v*vz,shade,s,t,colors?.[i/3]);
    }
  }
  ctx.putImageData(image,0,0);
  return budget >= 0;
}

/** Render one static frame as soon as the expanded step is visible. The
 * interactive dialog reuses this parsed geometry, without a second request.
 * No per-frame buffers or GPU contexts are retained by a thumbnail. */
export function meshThumbnail(name: string, bytes: number, read: () => Promise<string>, ui: ViewControls, modelId: string) {
  const en = ui.document.documentElement.lang === 'en';
  const label = en ? '3D preview' : 'Anteprima 3D';
  const loading = en ? 'Loading 3D preview…' : 'Caricamento anteprima 3D…';
  const retry = en ? 'Preview unavailable · Retry' : 'Anteprima non disponibile · Riprova';
  let geometry: Mesh | undefined;
  const card = ui.button('',() => geometry ? previewMesh(card,name,geometry,ui) : load(),
    {className:'media-mesh-preview',disabled:true,title:label});
  card.setAttribute('aria-haspopup','dialog');
  const canvas = ui.el('canvas');
  canvas.width = canvas.height = 360;
  canvas.setAttribute('aria-hidden','true');
  const status = ui.el('span','media-mesh-status',loading);
  status.setAttribute('role','status');
  card.append(canvas,status);
  card.dataset.state = 'loading';
  async function load() {
    card.dataset.state = 'loading';
    status.textContent = loading;
    try {
      const content = await read();
      if (!card.isConnected) return;
      const model = meshGeometry(content,bytes,modelId);
      const ctx = canvas.getContext('2d');
      valid(ctx);
      const texture = model.texture ? await textureRenderer(ctx,model.indices,model.texture,false).catch(()=>undefined) : undefined;
      if (!card.isConnected) return;
      const points = new Float32Array(model.vertices.length);
      const zoom = project(model.vertices,points,20,12);
      draw(ctx,model.indices,{points},zoom,texture,model.colors);
      geometry = model;
      card.dataset.state = 'ready';
      card.title = en ? 'Enlarge and rotate' : 'Ingrandisci e ruota';
      card.setAttribute('aria-label',label);
      status.replaceChildren(ui.icon('eye'),label);
    } catch {
      card.dataset.state = 'error';
      card.title = status.textContent = retry;
      card.setAttribute('aria-label',retry);
    } finally { card.disabled = false; }
  }
  onPreviewVisible(card,load);
  return card;
}

async function previewMesh(card: HTMLElement, name: string, geometry: Mesh, ui: ViewControls) {
  const en = ui.document.documentElement.lang === 'en';
  if (!card.isConnected) return;
  const canvas = ui.el('canvas');
  canvas.width = canvas.height = 480;
  canvas.setAttribute('aria-label',name);
  canvas.title = en ? 'Drag to rotate' : 'Trascina per ruotare';
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(en ? 'Preview unavailable' : 'Anteprima non disponibile');
  const texture = geometry.texture ? await textureRenderer(ctx,geometry.indices,geometry.texture).catch(()=>undefined) : undefined;
  if (!card.isConnected) { texture?.dispose?.(); return; }
  const root = card.closest('.control-room-shell')?.parentElement ?? ui.document.body;
  const {dialog,body} = openDialog(root,{title:name,closeLabel:en?'Close':'Chiudi',className:'media-mesh-dialog'});
  const info = ui.el('p','fine-print');
  body.append(canvas,info);
  const slider = (title:string,max:number,value:number) => {
    const label = ui.el('label','',title);
    const control = ui.el('input');
    control.type='range'; control.min=String(-max); control.max=String(max); control.value=String(value);
    control.setAttribute('aria-label',title);
    label.append(control); body.append(label);
    return control;
  };
  const yaw = slider(en?'Rotation':'Rotazione',180,20), tilt = slider(en?'Tilt':'Inclinazione',90,12);
  const frame: Frame = {points:new Float32Array(geometry.vertices.length)};
  const pose = geometry.playback && motionControls(ui,body,dialog,geometry.playback,()=>render());
  const render = () => {
    const zoom = project(pose?.() ?? geometry.vertices,frame.points,yaw.valueAsNumber,tilt.valueAsNumber);
    const full = draw(ctx,geometry.indices,frame,zoom,texture,geometry.colors);
    const label = !full ? (en ? 'Vertex preview.' : 'Anteprima dei vertici.')
      : geometry.colors ? (en ? 'All parts with base colors.' : 'Tutte le parti con i colori di base.')
      : texture ? (en ? 'Static preview with embedded texture.' : 'Anteprima statica con texture incorporata.')
      : (en ? 'First mesh surface, without materials or animation.' : 'Prima superficie della mesh, senza materiali o animazione.');
    if (info.textContent !== label) info.textContent = label;
  };
  const win = ui.document.defaultView!;
  let pending = 0;
  let drag: { x:number; y:number; yaw:number; tilt:number } | undefined;
  canvas.addEventListener('pointerdown',event => {
    if (event.button !== 0 || !event.isPrimary) return;
    canvas.setPointerCapture(event.pointerId);
    drag = {x:event.clientX,y:event.clientY,yaw:yaw.valueAsNumber,tilt:tilt.valueAsNumber};
  });
  canvas.addEventListener('pointermove',event => {
    if (!drag || !canvas.hasPointerCapture(event.pointerId)) return;
    const rate = 180 / Math.max(1,canvas.clientWidth);
    const angle = drag.yaw + (event.clientX - drag.x)*rate;
    yaw.valueAsNumber = angle - 360*Math.floor((angle + 180)/360);
    tilt.valueAsNumber = drag.tilt + (event.clientY - drag.y)*rate;
    if (!pending) pending = win.requestAnimationFrame(() => { pending = 0; render(); });
  });
  canvas.addEventListener('lostpointercapture',() => { drag = undefined; });
  body.addEventListener('input',render);
  render(); yaw.focus();
  const watcher = new win.MutationObserver(() => { if (!card.isConnected) dialog.close(); });
  watcher.observe(root,{childList:true,subtree:true});
  dialog.addEventListener('close',()=>{ win.cancelAnimationFrame(pending); watcher.disconnect(); texture?.dispose?.(); },{once:true});
}
