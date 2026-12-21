import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { encodeSprite } from '../ops/media/sprite-geometry.ts';
import { texturedMesh } from '../ops/media/glb.ts';
import type { Evidence, MediaJob, MediaModel, RunOperation } from '../src/contracts.ts';
import { ApiError } from '../web/api.ts';
import { meshGeometry } from '../web/chat/mesh-preview.ts';
import { legacyConclusion } from '../web/chat/legacy-updates.ts';
import { changedFileSource } from '../web/chat/file-preview.ts';
import { FixtureApi, now, runFixture, setup } from './fixtures/control-room.ts';

const model: MediaModel = {
  id:'fixture', name:'Generatore QA', types:['image.generate','image.texture'], node:'EVO02',
  source:'https://example.test', revision:'d'.repeat(40),code_commit:'c'.repeat(40),
  license:'MIT',vram_mb:2048,busy:true,queue:3,
};
const base64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const png = Buffer.from(base64,'base64');
const file = {name:'output.png',mime:'image/png',bytes:png.length,sha256:createHash('sha256').update(png).digest('hex')};
const job: MediaJob = {
  job_id:'media_abcdef0123456789abcdef0123456789',conversationId:'c1',runId:'r1',type:'image.generate',model,
  params:{prompt:'Crea una immagine',width:512,height:512},seed:0,created_at:now,status:'succeeded',
  inputs:[],outputs:[file],metrics:{duration_s:2.5,peak_vram_mb:1234,triangles:null,bones:null,frames:null,fps:null},
  host:{gpu:'fixture',driver:'fixture',cuda:null},
};

class MediaApi extends FixtureApi {
  jobs: MediaJob[] = [];
  models = [model];
  denied = false;
  gate?: Promise<void>;
  constructor() {
    super();
    this.state.mediaModels = [model];
    for (const message of this.state.conversations[0]!.messages) message.runId = 'r1';
  }
  override async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (!path.startsWith('/api/media') && path !== '/api/chat-status') return super.request(method,path,body);
    this.calls.push({method,path,body});
    if (path === '/api/chat-status') return {observedAt:now,accounts:[],models:[]} as T;
    if (this.denied) throw new ApiError('Accesso revocato',403);
    if (path === '/api/media/media_abcdef0123456789abcdef0123456789/preview/output.png') return {...file,base64} as T;
    if (path === '/api/media/media_abcdef0123456789abcdef0123456789/cancel') {
      this.jobs = [{...job,status:'cancelled',outputs:[]}];
      return this.jobs[0] as T;
    }
    const snapshot = structuredClone({models:this.models,jobs:this.jobs});
    await this.gate;
    return snapshot as T;
  }
}

for (const native of [true,false]) test((native?'VS Code':'Web')+' picks a local generator for one message without changing the route, including after a failed submit',async t=>{
  const api = new MediaApi();
  api.native = native;
  api.state.mediaModels = [];
  const ui = await setup(t,api);
  // Start with an empty client cache, then keep the bootstrap returned on
  // focus in sync with /api/media, as it is for an available generator.
  api.state.mediaModels = api.models;
  ui.click('#model-picker');
  await ui.flush();
  assert.equal(ui.root.querySelector('details[data-model-section="creative:images"]')?.hasAttribute('open'),false);
  ui.click('[data-origin-filter="cloud"]');
  assert.equal(ui.root.querySelector('[data-media-model-id]'),null);
  ui.click('[data-origin-filter="local"]');
  const search = ui.root.querySelector<HTMLInputElement>('.model-search input')!;
  search.value = 'generatore texture';
  search.dispatchEvent(new ui.dom.window.Event('input'));
  const group = ui.root.querySelector('details[open] [data-media-model-id]')!;
  assert.match(group.textContent!,/Generatore QA.*Texture ripetibili.*3 in coda/);
  assert.match(ui.root.querySelector('.model-choice-count')!.textContent!,/1 modello/);
  ui.click('[data-media-model-id]');
  assert.match(ui.root.querySelector('#model-label')!.textContent!,/Qwen/);
  assert.match(ui.root.querySelector('#media-choice')!.textContent!,/Prossimo messaggio.*Generatore QA/);
  const input = ui.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value = native ? 'Genera una immagine del logo di esempio' : 'Crea un tramonto in montagna';
  input.dispatchEvent(new ui.dom.window.Event('input'));
  api.fault = (method,path) => method==='POST' && path.endsWith('/messages') ? Error('Offline') : undefined;
  ui.click('#send'); await ui.flush();
  assert.equal(ui.root.querySelector<HTMLElement>('#media-choice')!.hidden,false);
  await ui.app.refresh();
  assert.equal(ui.root.querySelector<HTMLButtonElement>('#send')!.disabled,false);
  api.fault = undefined;
  ui.click('#send'); await ui.flush();
  const post = api.calls.filter(c=>c.path.endsWith('/messages'));
  assert.equal(post.length,2);
  assert.equal(post[1].body.mediaModelId,'fixture');
  assert.equal(post[1].body.routeId,'qwen');
  assert.equal(ui.root.querySelector<HTMLElement>('#media-choice')!.hidden,true);
  assert.ok(!api.calls.some(call=>call.method==='PATCH' && call.path==='/api/projects/p1'));
});

test('jobs are attached once to their own turn, PNG preview and downloads use the manifest, switching chats removes the choice', async t=>{
  const api = new MediaApi();
  api.state.conversations.push({...api.state.conversations[0]!,id:'c2',title:'Seconda',messages:[]});
  api.jobs = [job,{...job,job_id:'media_'+'e'.repeat(32),conversationId:'c2',error:'Private'}];
  const ui = await setup(t,api);
  await ui.flush();
  const card = ui.root.querySelector('.media-job')!;
  assert.equal(ui.root.querySelectorAll('.media-job').length,1);
  assert.equal(card.closest('[data-message-id]')?.getAttribute('data-message-id'),'m2');
  const unlinked=card.closest('details.turn-media')!;
  assert.equal(unlinked.hasAttribute('open'),false);
  unlinked.setAttribute('open','');
  assert.match(card.textContent!,/Completato.*Seed 0/);
  assert.doesNotMatch(card.textContent!,/Private/);
  assert.equal(card.querySelector('img')?.src,'data:image/png;base64,'+base64);
  ui.click('.media-job .message-image-download');
  ui.buttonText('Manifest JSON',card).click();
  assert.deepEqual(api.downloads,[['/api/media/media_abcdef0123456789abcdef0123456789/files/output.png','output.png'],['/api/media/media_abcdef0123456789abcdef0123456789','media_abcdef0123456789abcdef0123456789.json']]);
  ui.buttonText('Riusa seed',card).click();
  assert.match(ui.root.querySelector<HTMLTextAreaElement>('#message-input')!.value,/Seed 0$/);
  assert.equal(ui.root.querySelector<HTMLElement>('#media-choice')!.hidden,false);
  api.jobs = [];
  ui.click('[data-conversation-id="c2"]');
  await ui.flush();
  assert.equal(ui.root.querySelector<HTMLElement>('#media-choice')!.hidden,true);
  assert.equal(ui.root.querySelector('.media-job'),null);
});

test('media progress and cancellation in /status reflect authenticated state and disappear on revocation',async t=>{
  const api = new MediaApi();
  api.jobs = [{...job,status:'running',progress:47,outputs:[]}];
  const ui = await setup(t,api);
  await ui.flush();
  assert.equal(ui.root.querySelector<HTMLProgressElement>('.media-job progress')?.value,47);
  const input = ui.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.focus(); input.value='/status';
  input.dispatchEvent(new ui.dom.window.Event('input',{bubbles:true}));
  input.dispatchEvent(new ui.dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
  await ui.flush();
  const dialog = ui.root.querySelector<HTMLDialogElement>('.chat-status-dialog[open]')!;
  assert.match(dialog.textContent!,/Studio creativo.*In corso · 47%.*Immagini e texture · 1.*Generatore QA.*3 in coda/);
  ui.buttonText('Cloud',dialog).click();
  assert.equal(dialog.querySelector('.status-media'),null);
  ui.buttonText('Locali',dialog).click();
  ui.buttonText('Annulla generazione',dialog).click();
  await ui.flush();
  assert.match(dialog.textContent!,/Annullato/);
  assert.match(ui.root.querySelector('.media-job')!.textContent!,/Annullato/);
  assert.equal(api.calls.filter(c=>c.method==='POST' && c.path.endsWith('/cancel')).length,1);
  dialog.close();
  api.denied = true;
  ui.dom.window.document.dispatchEvent(new ui.dom.window.Event('visibilitychange'));
  await ui.flush();
  assert.equal(ui.root.querySelector('.media-job'),null);
});

test('late media replies after switching chats or returning to the same chat cannot restore stale results',async t=>{
  const api = new MediaApi();
  api.state.conversations.push({...api.state.conversations[0]!,id:'c2',title:'Seconda',messages:[]});
  api.jobs = [job];
  let resume!: () => void;
  api.gate = new Promise<void>(resolve => { resume = resolve; });
  const ui = await setup(t,api);
  assert.ok(api.calls.some(call=>call.path === '/api/media?conversationId=c1'));
  api.jobs = [];
  api.gate = undefined;
  ui.click('[data-conversation-id="c2"]');
  await ui.flush();
  ui.click('[data-conversation-id="c1"]');
  await ui.flush();
  resume();
  await ui.flush();
  assert.equal(ui.root.querySelector('.media-job'),null);
  assert.ok(!api.calls.some(call=>call.path.includes('/preview/')));
});

test('queued jobs retain the cancel button focus as the queue advances',async t=>{
  const api = new MediaApi();
  api.jobs = [{...job,status:'queued',position:3,outputs:[]}];
  const ui = await setup(t,api);
  await ui.flush();
  const card = ui.root.querySelector('.media-job')!;
  const cancel = ui.buttonText('Annulla generazione',card);
  cancel.focus();
  assert.match(card.textContent!,/In coda · posizione 3/);
  api.jobs[0]!.position=2;
  ui.dom.window.document.dispatchEvent(new ui.dom.window.Event('visibilitychange'));
  await ui.flush();
  assert.equal(ui.dom.window.document.activeElement,cancel);
  assert.match(card.textContent!,/In coda · posizione 2/);
});

test('GLB preview requires bounded internal geometry and finite vertex coordinates',()=>{
  function triangle(uri?: string, value=1) {
    const raw = JSON.stringify({asset:{version:'2.0'},meshes:[{primitives:[{attributes:{POSITION:0}}]}],
      buffers:[{byteLength:36,uri}],bufferViews:[{buffer:0,byteLength:36}],
      accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3'}]});
    const json = Buffer.from(raw.padEnd(Math.ceil(raw.length/4)*4));
    const bin = Buffer.alloc(36);
    bin.writeFloatLE(value,12); bin.writeFloatLE(1,28);
    const head = Buffer.alloc(20), body = Buffer.alloc(8);
    head.write('glTF'); head.writeUInt32LE(2,4); head.writeUInt32LE(28+json.length+bin.length,8);
    head.writeUInt32LE(json.length,12); head.write('JSON',16);
    body.writeUInt32LE(bin.length); body.write('BIN\0',4);
    return Buffer.concat([head,json,body,bin]);
  }
  const parse = (buffer: Buffer) => meshGeometry(buffer.toString('base64'),buffer.length);
  assert.deepEqual([...parse(triangle()).indices],[0,1,2]);
  assert.throws(()=>parse(triangle('https://example.test/geometry.bin')));
  assert.throws(()=>parse(triangle(undefined,Number.NaN)));
  assert.throws(()=>parse(triangle().subarray(0,-1)));
});

test('only recognised local generator output can supply a bounded PNG and matching UVs',()=>{
  const source = {png,width:2,height:2,resolution:8,alpha:new Uint8Array([0,255,255,0])};
  const parse = (input: Buffer, modelId = 'sprite-extrude') => meshGeometry(input.toString('base64'),input.length,modelId);
  const raw = encodeSprite(source).bytes;
  for (const mesh of [parse(raw),parse(encodeSprite(source,true).bytes,'sprite-rig')]) {
    assert.deepEqual(Buffer.from(mesh.texture!.png),png);
    assert.equal(mesh.texture!.uv.length*3,mesh.vertices.length*2);
  }
  assert.equal(parse(raw,'other').texture,undefined);
  assert.equal(parse(raw,'triposr').texture,undefined);
  const geometry = {
    positions:[0,0,0,1,0,0,0,1,0],normals:[0,0,1,0,0,1,0,0,1],uv:[0,0,1,0,0,1],indices:[0,1,2],min:[0,0,0],max:[1,1,0],
  };
  for (const rigged of [true,false]) {
    const {bytes} = texturedMesh(geometry,{generator:'YED1Z TripoSR v1',name:'TripoSR',material:'TripoSR',resolution:32,png,rigged,linear:true});
    assert.deepEqual(Buffer.from(parse(bytes,rigged?'sprite-rig':'triposr').texture!.png),png);
    assert.equal(parse(bytes,'sprite-extrude').texture,undefined);
  }
  const length = raw.readUInt32LE(12);
  const gltf = JSON.parse(raw.toString('utf8',20,20+length));
  const unsafe = Buffer.from(raw);
  unsafe.writeFloatLE(NaN,28+length+gltf.bufferViews[3].byteOffset);
  assert.equal(parse(unsafe).texture,undefined);
  const oversized = Buffer.from(raw);
  oversized.writeUInt32BE(2049,28+length+16);
  assert.equal(parse(oversized).texture,undefined);
  gltf.images[0].uri = 'https://example.test/texture.png';
  const json = JSON.stringify(gltf);
  const external = Buffer.concat([raw.subarray(0,20),Buffer.from(json.padEnd(Math.ceil(json.length/4)*4)),raw.subarray(20+length)]);
  external.writeUInt32LE(external.length,8);
  external.writeUInt32LE(external.length-raw.length+length,12);
  assert.equal(parse(external).texture,undefined);
});

test('video receipts distinguish playback length from generation time',async t=>{
  const api = new MediaApi();
  api.jobs = [{...job,type:'video.generate',outputs:[{...file,name:'clip.mp4',mime:'video/mp4'}],
    metrics:{...job.metrics,frames:49,fps:24,clip_duration_s:49/24,duration_s:164}}];
  const ui=await setup(t,api);
  await ui.flush();
  assert.match(ui.root.querySelector('.media-job')!.textContent!,/Durata video 2[,.]04 s.*Elaborazione 164 s/);
});

test('one ordered disclosure per generation, lazy previews and a separate historical conclusion',async t=>{
  const api = new MediaApi();
  const reply=api.state.conversations[0]!.messages[1]!;
  const answer='Fatto. Progetto aggiornato.\n\n## Verifica\nTest completato.';
  const original='Controllo il progetto.\n\nProgress: Creo la prima immagine.\n\nProgress: Creo la seconda.\n\n'+answer;
  Object.assign(reply,{text:original,status:'complete',inference:{origin:'local',modelLabel:'Qwen',providerLabel:'Gufo'},
    actions:['one','two'].map(id=>({id,title:'generate_asset',kind:'tool',status:'succeeded',evidenceId:'evt-'+id,
      output:'ricevuta '+id, invocation:'generate_asset(...)'}))});
  api.jobs=[{...job,actionId:'two',job_id:'media_'+'e'.repeat(32),seed:123,outputs:[]},{...job,actionId:'one'}];
  const ui=await setup(t,api);
  await ui.flush();
  const article=ui.root.querySelector('[data-message-id="m2"]')!;
  const steps=article.querySelector<HTMLDetailsElement>('details.model-progress')!;
  const cards=[...steps.querySelectorAll<HTMLDetailsElement>('details.trace-tool')];
  assert.equal(cards.length,2);
  assert.equal(steps.open,false);
  assert.equal(ui.root.querySelector('.media-job, .turn-media'),null);
  assert.equal(api.calls.some(c=>c.path.includes('/preview/')),false);
  assert.equal(article.querySelector('.legacy-updates'),null);
  assert.doesNotMatch(article.textContent!,/Aggiornamenti precedenti|Progress:|Creo la seconda|Controllo il progetto/);
  const body=article.querySelector(':scope > .message-body')!;
  assert.match(body.textContent!,/Fatto.*Verifica/s);
  assert.doesNotMatch(body.textContent!,/Progress:|Controllo il progetto/);
  assert.equal(reply.text,original);
  steps.open=true;
  for (const card of cards) {
    card.open=true;
    card.dispatchEvent(new ui.dom.window.Event('toggle'));
    await ui.flush();
  }
  assert.equal(cards[0]!.querySelector('img')?.src,'data:image/png;base64,'+base64);
  assert.match(cards[0]!.querySelector('.trace-media-receipt')!.textContent!,/Crea una immagine.*ricevuta one/s);
  assert.match(cards[1]!.querySelector('.media-job')!.textContent!,/Seed 123/);
  assert.equal(cards[1]!.querySelector('img'),null);
  assert.equal(ui.root.querySelectorAll('.media-job').length,2);
});

test('legacy conclusion extraction leaves ambiguous answers, examples and ordinary reports intact',()=>{
  const notes='Progress: Uno\n\nProgress: Due\n\n';
  const end='Fatto.\n\n## Esito\nRisultato';
  for (const text of ['Progress: Uno\n\n'+end,notes+'Risultato',notes+end+'\n\n'+end,
    '## Diario\n'+notes+end,'```\n'+notes+'```\n\n'+end,notes+end+'\nProgress: esempio']) {
    assert.equal(legacyConclusion(text),undefined);
  }
  assert.equal(legacyConclusion((notes+end).replaceAll('\n','\r\n'))?.replaceAll('\r',''),end);
});

function exportReceipt(path:string) {
  const operation:RunOperation={id:'save',taskId:'t1',kind:'write',state:'succeeded',label:'export_asset',digest:'record',
    startedAt:now,evidenceId:'proof',fileChanges:[{path,kind:'created'}]};
  const proof:Evidence={id:'proof',title:'export_asset',taskId:'t1',ok:true,runId:'r1',projectId:'p1',kind:'tool',
    createdAt:now,output:'',details:{operationId:operation.id,mediaJobId:job.job_id,outputIndex:1,
      requestedPath:path,fileChanges:[{path,beforeSha256:null,sha256:file.sha256}]}};
  return {operation,proof};
}

test('changed files bind exported media to the recorded output and conversation', async ()=>{
  const api=new MediaApi(), run=runFixture('succeeded');
  const path='game/art/renamed.PNG', {operation,proof}=exportReceipt(path);
  const manifest={...job,runId:'earlier',outputs:[{...file,sha256:'b'.repeat(64)},file]};
  const base='/api/media/'+job.job_id;
  let requests=0;
  const original=api.request.bind(api);
  api.request=async function<T>(method:string,url:string):Promise<T>{
    requests++;
    if (url===base) return manifest as T;
    assert.equal(url,base+'/preview/output.png');
    return original<T>(method,url);
  };
  const lookup=(p=proof)=>changedFileSource(api,run,operation,p,path);
  for(const detail of [{operationId:'other'},{fileChanges:[]},{mediaJobId:'../media'},{requestedPath:'different.png'}])
    assert.equal(await lookup({...proof,details:{...proof.details,...detail}}),undefined);
  assert.equal(await lookup({...proof,projectId:'other'}),undefined);
  assert.equal(await lookup({...proof,taskId:'other'}),undefined);
  assert.equal(requests,0);
  assert.equal(await lookup({...proof,details:{...proof.details,outputIndex:0}}),undefined);
  assert.equal(await lookup({...proof,details:{...proof.details,outputIndex:3}}),undefined);
  manifest.conversationId='another';
  assert.equal(await lookup(),undefined);
  manifest.conversationId=run.conversationId;
  manifest.status='failed';
  assert.equal(await lookup(),undefined);
  manifest.status='succeeded';
  const source=await lookup();
  assert.equal(source?.file.name,'renamed.PNG');
  assert.equal(await source?.read(),base64);
  api.denied=true;
  await assert.rejects(source!.read(),/Accesso revocato/);
});

test('changed files load previews on expansion and preserve text diffs',async t=>{
  const api=new MediaApi(), run=runFixture('succeeded');
  const path='game/assets/sky.png', {operation,proof}=exportReceipt(path);
  run.mode='chat';
  run.operations=[operation,{...operation,id:'notes',evidenceId:'notes',fileChanges:[{path:'notes.md',kind:'modified'}]}];
  api.state.runs.push(run);
  const requests:string[]=[];
  const original=api.request.bind(api);
  api.request=async function<T>(method:string,url:string,body?:unknown):Promise<T>{
    if (url.startsWith('/api/evidence/') || url.includes(job.job_id)) requests.push(url);
    if(url==='/api/evidence/proof') return proof as T;
    if(url==='/api/evidence/notes') return {...proof,id:'notes',details:{operationId:'notes',
      execution:[{patch:{path:'notes.md',text:'@@ -0,0 +1 @@\n+hello\n'}}]}} as T;
    if(url==='/api/media/'+job.job_id)return {...job,outputs:[{...file,name:'first.png'},file]} as T;
    return original<T>(method,url,body);
  };
  const ui=await setup(t,api);
  const files=ui.root.querySelector<HTMLDetailsElement>('.turn-files')!;
  const [image,notes]=files.querySelectorAll<HTMLDetailsElement>('.turn-file-diff');
  const toggle=async (element:HTMLDetailsElement)=>{
    element.open=!element.open;
    element.dispatchEvent(new ui.dom.window.Event('toggle'));
    await ui.flush();
  };
  await toggle(files);
  assert.deepEqual(requests,[]);
  await toggle(image!);
  const thumb=image!.querySelector<HTMLImageElement>('.turn-file-preview img')!;
  assert.equal(thumb.src,'data:image/png;base64,'+base64);
  assert.equal(thumb.alt,'sky.png');
  assert.doesNotMatch(image!.textContent!,/senza anteprima del diff/);
  thumb.dispatchEvent(new ui.dom.window.Event('load'));
  image!.querySelector<HTMLButtonElement>('.message-image-open')!.click();
  assert.equal(ui.root.querySelector<HTMLImageElement>('.message-image-dialog img')?.src,thumb.src);
  ui.root.querySelector<HTMLDialogElement>('.message-image-dialog')!.close();
  await toggle(image!);
  await toggle(image!);
  await toggle(notes!);
  assert.equal(notes!.querySelector('.trace-line.add code')?.textContent,'+hello');
  assert.deepEqual(requests,['/api/evidence/proof','/api/media/'+job.job_id,'/api/media/'+job.job_id+'/preview/output.png','/api/evidence/notes']);
});

test('a command audio preview requires the recorded bytes and pauses when the file section closes',async t=>{
  const api=new MediaApi(),run=runFixture('succeeded');
  const path='game/audio/tone.wav', {operation,proof}=exportReceipt(path);
  const bytes=Buffer.from('524946462600000057415645666d74201000000001000100401f0000803e00000200100064617461020000000000','hex');
  const sha256=createHash('sha256').update(bytes).digest('hex');
  run.mode='chat';
  run.spec={capturedAt:now,verifyRecipeIds:[],routes:api.state.projects[0]!.routes};
  Object.assign(operation,{kind:'command',label:'run_command'});
  run.operations=[operation];
  api.state.runs.push(run);
  proof.title='run_command';
  proof.details={operationId:operation.id,fileChanges:[{path,sha256,beforeSha256:null}]};
  const recorded={sha256,path,mediaMime:'audio/wav',content:bytes.toString('base64'),bytes:bytes.length};
  const original=api.request.bind(api);
  api.request=async function<T>(method:string,url:string,body?:unknown):Promise<T>{
    if (url==='/api/evidence/proof') return proof as T;
    if (url==='/api/projects/p1/file?path=game%2Faudio%2Ftone.wav&previewSha256='+sha256) return recorded as T;
    return original<T>(method,url,body);
  };
  const ui=await setup(t,api);
  const panel=ui.root.querySelector<HTMLDetailsElement>('.turn-files')!;
  const row=panel.querySelector<HTMLDetailsElement>('.turn-file-diff')!;
  panel.open=row.open=true;
  row.dispatchEvent(new ui.dom.window.Event('toggle'));
  await ui.flush();
  const audio=row.querySelector('audio')!;
  assert.equal(audio.controls,true);
  assert.equal(audio.autoplay,false);
  assert.equal(audio.src,'data:audio/wav;base64,'+recorded.content);
  let paused=false;
  Object.defineProperty(audio,'paused',{get:()=>paused});
  audio.pause=()=>{paused=true;};
  panel.open=false;
  panel.dispatchEvent(new ui.dom.window.Event('toggle'));
  assert.equal(paused,true);
  recorded.sha256='f'.repeat(64);
  assert.equal(await changedFileSource(api,run,operation,proof,path),undefined);
});

test('settings combine machine and media type, refresh the registry and keep chat selection for one message', async t=>{
  const api = new MediaApi();
  const mesh:MediaModel = {...model,id:'mesh',name:'Mesh QA',types:['mesh.from_image'],vram_mb:0};
  api.state.mediaModels!.push(mesh);
  const ui=await setup(t,api);
  const field=ui.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  field.value='Genera un logo';
  field.dispatchEvent(new ui.dom.window.Event('input'));
  ui.click('[data-view="models"]');
  const media=()=>[...ui.root.querySelectorAll<HTMLElement>('[data-catalog-media]')].map(e=>e.dataset.catalogMedia);
  const select=(id:string,value:string)=>{
    const el=ui.root.querySelector<HTMLSelectElement>(id)!;
    el.value=value;
    el.dispatchEvent(new ui.dom.window.Event('change'));
  };
  assert.deepEqual(media(),['fixture','mesh']);
  assert.ok(ui.root.querySelector('[data-model-section="creative:3d"]:not([open]) [data-catalog-media="mesh"]'));
  select('#catalog-kind','mesh.from_image');
  assert.deepEqual(media(),['mesh']);
  assert.equal(ui.root.querySelector('[data-catalog-route]'),null);
  assert.doesNotMatch(ui.root.querySelector('[data-catalog-media]')!.textContent!, /VRAM/);
  select('#catalog-source','machine:strix01+strix02');
  assert.deepEqual(media(),[]);
  select('#catalog-source','machine:strix02');
  assert.deepEqual(media(),['mesh']);
  select('#catalog-kind','image.texture');
  const row=ui.root.querySelector('[data-catalog-media]')!;
  assert.match(row.textContent!,/Occupato.*3 in coda/);
  assert.equal(ui.root.querySelectorAll('[data-catalog-media]').length,1);
  api.state.mediaModels=[{...model,busy:false,queue:0}];
  ui.click('#catalog-refresh');await ui.flush();
  assert.equal(ui.root.querySelector('#catalog-kind option[value="mesh.from_image"]'),null);
  assert.equal(ui.root.querySelector<HTMLSelectElement>('#catalog-kind')!.value,'image.texture');
  assert.doesNotMatch(ui.root.querySelector('[data-catalog-media]')!.textContent!,/Occupato|in coda/);
  ui.click('#view-back');
  assert.equal(ui.root.querySelector<HTMLDetailsElement>('#settings-models')!.open,true);
  assert.equal(ui.dom.window.document.activeElement,ui.root.querySelector('#settings-models [data-view="models"]'));
  ui.click('[data-view="models"]');
  assert.ok(ui.root.querySelector('details[open] [data-catalog-media]'));
  ui.buttonText('Usa in chat', ui.root.querySelector('[data-catalog-media]')!).click();
  assert.equal(field.value,'Genera un logo');
  assert.match(ui.root.querySelector('#media-choice')!.textContent!,/Generatore QA/);
  assert.equal(api.calls.filter(c=>c.path.endsWith('/messages')).length,0);
  ui.click('#send'); await ui.flush();
  const post=api.calls.find(c=>c.path.endsWith('/messages'))!;
  assert.equal(post.body.mediaModelId,'fixture');
  assert.equal(post.body.routeId,'qwen');
  assert.equal(ui.root.querySelector<HTMLElement>('#media-choice')!.hidden,true);
});

test('settings separate chat and creative families on a single node and respect effective capabilities', async t=>{
  const api=new MediaApi();
  api.state.models.push({...api.state.models[0]!, id:'on-second', model:'on-second', label:'Solo',nodeIds:['strix02'],
    resourceGroupIds:[],capabilities:['chat','tools'],effectiveCapabilities:['chat']});
  const ui=await setup(t,api);
  ui.click('[data-view="models"]');
  const group='[data-model-section="machine:strix02"]';
  assert.equal(ui.root.querySelectorAll(group).length,1);
  assert.ok(ui.root.querySelector(group+' [data-catalog-route="on-second"]'));
  assert.equal(ui.root.querySelector(group+' [data-catalog-media]'),null);
  assert.ok(ui.root.querySelector('[data-model-section="creative:images"] [data-catalog-media]'));
  const search=ui.root.querySelector<HTMLInputElement>('#catalog-search')!;
  search.value='tools';
  search.dispatchEvent(new ui.dom.window.Event('input'));
  assert.equal(ui.root.querySelector('[data-catalog-route="on-second"]'),null);
  assert.equal(ui.root.querySelector('[data-catalog-media]'),null);
  assert.ok(ui.root.querySelector('[data-catalog-route="remote"]'));
});
