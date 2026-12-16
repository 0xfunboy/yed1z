import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { MediaJob } from '../src/media-contracts.ts';
import { texturedMesh } from '../ops/media/glb.ts';
import { FixtureApi, now, setup } from './fixtures/control-room.ts';

const triangle = texturedMesh({
  positions:[0,0,0,1,0,0,0,1,0], normals:[0,0,1,0,0,1,0,0,1], uv:[0,0,1,0,0,1], indices:[0,1,2], min:[0,0,0], max:[1,1,0],
}, {generator:'QA',name:'QA',material:'QA',resolution:1,png:Buffer.alloc(32)}).bytes;
const video = Buffer.from('000000106674797069736f6d00000000','hex');
function output(name:string,mime:string,bytes:Buffer) {
  return {name,mime,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
}

class PreviewApi extends FixtureApi {
  invalid=false;
  previews:string[]=[];
  actions=[{id:'one',title:'generate_asset',kind:'tool',status:'running',invocation:'generate_asset(...)'}];
  jobs:MediaJob[]=[];
  constructor(clip=false) {
    super();
    const model={id:'fixture',name:'QA',node:'QA',source:'QA',revision:'QA',code_commit:'QA',license:'MIT',vram_mb:1};
    const outputs=clip ? [output('clip.mp4','video/mp4',video)] : [output('model.glb','model/gltf-binary',triangle)];
    const type=clip ? 'video.generate' : 'mesh.from_image';
    this.jobs=[{job_id:'media_'+'d'.repeat(32),conversationId:'c1',runId:'r1',actionId:'one',type,
      model:{...model,types:[type]},params:{prompt:'Create',width:64,height:64},seed:23,created_at:now,status:'succeeded',
      inputs:[],outputs,metrics:{duration_s:1,peak_vram_mb:32,triangles:1,bones:null,frames:null,fps:null},
      host:{gpu:'fixture',driver:'fixture',cuda:null}}];
    this.state.mediaModels=[this.jobs[0].model];
    const messages=this.state.conversations[0]!.messages;
    for (const msg of messages) msg.runId='r1';
    Object.assign(messages[1]!,{text:'',status:'streaming',actions:this.actions});
  }
  override async request<T>(method: string,path: string,body?: unknown): Promise<T> {
    if (!path.startsWith('/api/media')) return super.request(method,path,body);
    if (!path.includes('/preview/')) return structuredClone({models:this.state.mediaModels,jobs:this.jobs}) as T;
    this.previews.push(path);
    const file=this.jobs[0].outputs[0];
    const content=file.name.endsWith('glb') ? triangle : video;
    return {...file,sha256:this.invalid ? 'bad' : file.sha256,base64:content.toString('base64')} as T;
  }
}

// Exercise the software renderer and check it actually paints visible pixels.
function canvasFixture(win:any) {
  win.HTMLCanvasElement.prototype.getContext=function(type:string) {
    if (type!=='2d') return null;
    return {canvas:this,createImageData:(w:number,h:number)=>({data:new Uint8ClampedArray(w*h*4)}),
      putImageData:(img:ImageData)=>{this.dataset.painted=String(img.data.some(value=>value!==0));}};
  };
}

test('expanding a GLB step renders it once across receipt updates, reopening and enlargement',async t=>{
  const api=new PreviewApi();
  api.native=true;
  const ui=await setup(t,api,canvasFixture);
  await ui.flush();
  assert.equal(api.previews.length,0);
  ui.click('details.trace-tool > summary');
  await ui.flush();
  const canvas=ui.root.querySelector('.media-mesh-preview[data-state="ready"] canvas');
  assert.equal(canvas?.getAttribute('data-painted'),'true');
  Object.assign(api.actions[0],{status:'succeeded',output:'Saved',evidenceId:'receipt'});
  await ui.app.refresh(); await ui.flush();
  assert.ok(canvas?.isConnected);
  assert.match(ui.root.querySelector('.trace-media-receipt')!.textContent!,/Saved/);
  ui.click('details.trace-tool > summary'); await ui.flush();
  ui.click('details.trace-tool > summary'); await ui.flush();
  ui.click('.media-mesh-preview'); await ui.flush();
  const dialog=ui.dom.window.document.querySelector('.media-mesh-dialog[open]')!;
  assert.equal(dialog.querySelector('canvas')?.getAttribute('data-painted'),'true');
  assert.equal(dialog.querySelectorAll('input[type="range"]').length,2);
  assert.equal(api.previews.length,1);
  api.jobs=[];
  ui.dom.window.document.dispatchEvent(new ui.dom.window.Event('visibilitychange'));
  await ui.flush();
  assert.equal(dialog.isConnected,false);
  assert.equal(canvas?.isConnected,false);
});

test('a mismatched mesh keeps the download available and retries only on request',async t=>{
  const api=new PreviewApi(); api.invalid=true;
  const ui=await setup(t,api,canvasFixture); await ui.flush();
  ui.click('details.trace-tool > summary'); await ui.flush();
  const retry=ui.root.querySelector<HTMLButtonElement>('.media-mesh-preview[data-state="error"]')!;
  assert.match(retry.textContent!,/Riprova/);
  ui.click('.media-job .media-actions button');
  assert.equal(api.downloads[0]?.[1],'model.glb');
  assert.equal(api.previews.length,1);
  api.invalid=false;
  retry.click(); await ui.flush();
  assert.equal(retry.dataset.state,'ready');
  assert.equal(api.previews.length,2);
});

test('expanding an MP4 step loads its preview without autoplay or stealing focus',async t=>{
  const api=new PreviewApi(true);
  const ui=await setup(t,api); await ui.flush();
  assert.equal(api.previews.length,0);
  const summary=ui.root.querySelector<HTMLElement>('details.trace-tool > summary')!;
  summary.focus(); summary.click(); await ui.flush();
  const preview=ui.root.querySelector<HTMLVideoElement>('.media-job video')!;
  assert.ok(preview.controls && preview.playsInline && !preview.autoplay);
  assert.equal(preview.src,'data:video/mp4;base64,'+video.toString('base64'));
  assert.ok(ui.dom.window.document.activeElement===summary);
});
