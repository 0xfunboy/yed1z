import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { encodeSprite } from '../ops/media/sprite-geometry.ts';
import { texturedMesh } from '../ops/media/glb.ts';
import type { MediaJob, MediaModel } from '../src/contracts.ts';
import { ApiError } from '../web/api.ts';
import { meshGeometry } from '../web/chat/mesh-preview.ts';
import { legacyConclusion } from '../web/chat/legacy-updates.ts';
import { FixtureApi, now, setup } from './fixtures/control-room.ts';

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
  ui.click('#model-picker');
  await ui.flush();
  assert.equal(ui.root.querySelector('details[data-model-section="media:local"]')?.hasAttribute('open'),false);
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
  assert.match(dialog.textContent!,/Multimediali locali.*In corso · 47%/);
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
