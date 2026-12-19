import assert from 'node:assert/strict';
import test from 'node:test';
import type { Approval, Run } from '../src/contracts.ts';
import { ApiError } from '../web/api.ts';
import { FixtureApi, now, runFixture, setup } from './fixtures/control-room.ts';

const dialog='.download-review-dialog[open]';
const review='#inline-approvals .download-review';
const confirm=dialog+' .dialog-actions .primary';
const future=()=>new Date(Date.now()+60_000).toISOString();
class DownloadApi extends FixtureApi {
  outcomes=new Map<string,Error>();
  gate?:Promise<void>;
  run(id='r1',conversationId='c1') {
    const run=runFixture();
    Object.assign(run,{id,conversationId,mode:'chat',spec:{targetId:'gpu',workspace:'INFERENCE/project',
      routes:{primary:'qwen'},verifyRecipeIds:[],workspaceActions:true},operations:[]});
    this.state.runs.push(run);
    return run;
  }
  add(run:Run,id:string) {
    const operationId='op-'+id, path='family/shard-'+id+'.gguf', sha256='d'.repeat(64);
    const origin='https://files.test/'+path;
    const a:Approval={id,runId:run.id,projectId:run.projectId,ownerId:run.ownerId,taskId:'t1',kind:'write',
      operationId,digest:'proof-'+id,status:'pending',title:'Scarica '+path,detail:origin,createdAt:now,expiresAt:future(),
      download:{targetId:'gpu',workspace:'MODELS',url:origin,path,sha256}};
    run.operations!.push({id:operationId,approvalIds:[id],kind:'write',state:'awaiting_approval',
      taskId:'t1',label:'download_file · '+path,digest:'transfer-'+id,startedAt:now,
      resource:{machineId:'gpu',path:'/home/test/MODELS/'+path}});
    this.state.approvals.push(a);
    return a;
  }
  get decisions() {return this.calls.filter(call=>call.path.startsWith('/api/approvals/'));}
  override async request<T>(method:string,path:string,body?:unknown):Promise<T> {
    if (!path.startsWith('/api/approvals/')) return super.request<T>(method,path,body);
    this.calls.push({method,path,body});
    await this.gate;
    const id=decodeURIComponent(path.split('/').at(-1)!);
    const error=this.outcomes.get(id);
    if(error) throw error;
    const a=this.state.approvals.find(a=>a.id===id)!;
    a.status=(body as {approved:boolean}).approved?'approved':'denied';
    return structuredClone(a) as T;
  }
}

for (const native of [true,false]) test((native?'VS Code':'Web')+' reviews exactly one turn’s pinned downloads and leaves other decisions intact',async t=>{
  const api=new DownloadApi();
  api.native=native;
  const run=api.run();
  api.add(run,'one');
  api.add(run,'two');
  api.add(run,'unsigned').download!.sha256='';
  delete api.add(run,'untyped').download;
  api.add(run,'command').kind='command';
  api.add(run,'expired').expiresAt=now;
  api.add(run,'rejected').status='denied';
  api.add(run,'mismatch').download!.path='other.gguf';
  api.add(run,'malformed').download!.url='broken';
  api.add(run,'query').download!.url='https://files.test/file.gguf?temporary=1';
  api.add(api.run('other'),'another-turn');
  const unrelated=api.run('unrelated','another-chat');
  api.add(unrelated,'other1');
  api.add(unrelated,'other2');
  const {root,app,click,flush,setLanguage}=await setup(t,api);
  if (!native) {setLanguage('en'); await flush();}
  const card=root.querySelector('#inline-approvals [data-approval-id="one"]')!;
  assert.match(card.textContent!,/gpu · \/home\/test\/MODELS\/family\/shard-one\.gguf/);
  assert.equal(card.querySelectorAll('button').length,2);
  assert.equal(root.querySelectorAll(review).length,1);
  click(review);
  const panel=root.querySelector(dialog)!;
  assert.equal(panel.querySelectorAll('li').length,2);
  assert.match(panel.textContent!,native?/Approva 2 download/:/Approve 2 downloads/);
  assert.match(panel.textContent!,/\/home\/test\/MODELS\/family\//);
  assert.equal(panel.querySelector<HTMLElement>('.download-review-folder')!.title,'/home/test/MODELS/family/shard-one.gguf');
  assert.match(panel.textContent!,/https:\/\/files.test\/family\/shard-two\.gguf/);
  click(dialog+' li details summary');
  assert.equal(panel.querySelector('li details')!.open,true);
  assert.match(panel.textContent!,/d{64}/);
  click(dialog+' .dialog-actions .subtle');
  await flush();
  assert.equal(api.decisions.length,0);
  assert.equal(root.querySelector(dialog),null);

  click(review);
  api.add(run,'later');
  await app.refresh();
  assert.equal(root.querySelectorAll(dialog+' li').length,2,'a late arrival cannot change the confirmed scope');
  const allow=root.querySelector<HTMLButtonElement>(confirm)!;
  allow.click(); allow.click();
  await flush();
  assert.deepEqual(api.decisions,['one','two'].map(id=>({method:'POST',path:'/api/approvals/'+id,body:{approved:true}})));
  assert.equal(root.querySelector(dialog),null);
  assert.equal(root.querySelector(review),null);
  click('#inline-approvals [data-approval-id="later"] .subtle');
  await flush();
  assert.deepEqual(api.decisions.at(-1),{method:'POST',path:'/api/approvals/later',body:{approved:false}});
});

test('partial approvals show individual outcomes without retries or authorizing changed and expired requests',async t=>{
  const api=new DownloadApi();
  const run=api.run();
  const changed=api.add(run,'changed');
  const expired=api.add(run,'expired');
  api.add(run,'other-user');
  api.add(run,'network');
  api.add(run,'valid');
  api.outcomes.set('other-user',new ApiError('Approvazione non più attiva.',409,'EXPIRED'));
  api.outcomes.set('network',new Error('Network failed'));
  const {root,app,click,flush}=await setup(t,api);
  click(review);
  changed.download!.sha256='f'.repeat(64);
  expired.expiresAt=now;
  await app.refresh();
  click(confirm); await flush();
  const panel=root.querySelector(dialog)!;
  assert.deepEqual(api.decisions.map(c=>c.path),['other-user','network','valid'].map(id=>'/api/approvals/'+id));
  assert.deepEqual([...panel.querySelectorAll('li .inline-approval-heading span')].map(e=>e.textContent),
    ['Non più disponibile','Non più disponibile','Chiusa o scaduta','Decisione non confermata','Approvata']);
  assert.match(panel.querySelector('[role=status]')!.textContent!,/1 su 5/);
  assert.equal(root.querySelector(confirm),null);
  click(dialog+' .dialog-actions .subtle');
  await flush();
  assert.equal(api.decisions.length,3);
  assert.ok(root.querySelector('#inline-approvals [data-approval-id="network"]'));
});

test('losing approval authority cancels a stale review, and a viewer never sees it',async t=>{
  const api=new DownloadApi(),run=api.run();
  api.add(run,'first'); api.add(run,'second');
  const {root,app,click,flush}=await setup(t,api);
  click(review);
  const button=root.querySelector<HTMLButtonElement>(confirm)!;
  api.state.user.role='viewer';
  await app.refresh();
  button.click(); await flush();
  assert.equal(api.decisions.length,0);
  assert.equal(root.querySelector(review),null);
});

test('closing a review during submission never sends an individual decision twice',async t=>{
  const api=new DownloadApi(),run=api.run();
  api.add(run,'first'); api.add(run,'second');
  const sent=Promise.withResolvers<void>();
  api.gate=sent.promise;
  const {root,click,flush}=await setup(t,api);
  click(review);
  click(confirm);
  assert.equal(api.decisions.length,2);
  click(dialog+' .dialog-actions .subtle');
  click('#inline-approvals [data-approval-id="first"] .primary');
  await flush();
  assert.equal(api.decisions.length,2);
  sent.resolve();
  await flush();
  assert.equal(root.querySelector(review),null);
  assert.match(root.querySelector('#toasts')!.textContent!,/Approvazioni confermate · 2 su 2/);
});

for (const native of [true,false]) test((native?'VS Code':'Web')+' opens only personal, live approvals in their chat without losing a draft',async t=>{
  const api=new DownloadApi();
  api.native=native;
  api.state.conversations.push({...api.state.conversations[0],id:'c2',title:'Second',messages:[]});
  const run=api.run('r2','c2');
  const first=api.add(run,'visible');
  const second=api.add(run,'decided');
  api.add(run,'old').expiresAt=now;
  api.add(run,'private').ownerId='another-user';
  const {root,click,flush,app,dom}=await setup(t,api,undefined,'#view=control&project=p1&conversation=c1');
  const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value='unfinished';
  input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  assert.equal(root.querySelector('#approval-inbox strong')?.textContent,'2');
  click('#approval-inbox');
  assert.equal(root.querySelectorAll('.approval-inbox-item').length,2);
  second.status='denied';
  await app.refresh();
  assert.match(root.querySelector('[data-request="decided"]')!.textContent!,/Negata/);
  click('[data-request="visible"]'); await flush();
  assert.equal(input.value,'');
  assert.equal(root.querySelector('.history-item[aria-current="true"]')?.getAttribute('data-conversation-id'),'c2');
  assert.equal(dom.window.document.activeElement?.closest('[data-approval-id]')?.getAttribute('data-approval-id'),first.id);
  click('.history-item[data-conversation-id="c1"]'); await flush();
  assert.equal(input.value,'unfinished');
  assert.equal(api.decisions.length,0);
  first.status='approved'; await app.refresh();
  assert.ok(root.querySelector<HTMLButtonElement>('#approval-inbox')!.hidden);
});

test('excluding a file from the batch keeps its decision pending and cannot approve an empty selection',async t=>{
  const api=new DownloadApi(), run=api.run();
  const skipped=api.add(run,'later');
  api.add(run,'now');
  const {root,click,flush}=await setup(t,api);
  click(review);
  const items=root.querySelectorAll<HTMLInputElement>(dialog+' input[type=checkbox]');
  const allow=root.querySelector<HTMLButtonElement>(confirm)!;
  items[0]!.click();items[1]!.click();
  assert.ok(allow.disabled);
  items[1]!.click();
  assert.match(allow.textContent!,/Approva 1 download/);
  allow.click();await flush();
  assert.equal(skipped.status,'pending');
  assert.deepEqual(api.decisions.map(item=>item.path),['/api/approvals/now']);
});

test('background approvals opt in per session, group private alerts and report changes on return',async t=>{
  const api=new DownloadApi(),run=api.run(),seen:string[]=[];
  class Mock {
    static permission='default';
    static async requestPermission(){this.permission='granted';return this.permission;}
    constructor(title:string,options:unknown){seen.push(JSON.stringify([title,options]));}
  }
  api.add(run,'first');
  const {app,root,click,dom,flush}=await setup(t,api,win=>Object.defineProperty(win,'Notification',{value:Mock}));
  const visibility=(hidden:boolean)=>{
    Object.defineProperty(dom.window.document,'hidden',{configurable:true,value:hidden});
    dom.window.document.dispatchEvent(new dom.window.Event('visibilitychange'));
  };
  visibility(true);
  api.add(run,'second'); await app.refresh();
  assert.equal(Mock.permission,'default');assert.deepEqual(seen,[]);
  click('#approval-inbox');click('.approval-inbox-list .approval-notify');await flush();
  api.add(run,'private'); await app.refresh();
  api.add(run,'burst'); await app.refresh();
  assert.equal(seen.length,1);
  assert.match(seen[0],/approvazione/); assert.doesNotMatch(seen[0],/MODELS|shard|private|files\.test/);
  visibility(false);
  assert.match(root.querySelector('#toasts')!.textContent!,/Conferme aggiornate · In attesa · 4/);
});

test('native approval alerts pass only the language and stop immediately when opted out',async t=>{
  const native:boolean[]=[];
  const api=Object.assign(new DownloadApi(),{native:true,notifyApproval:(english:boolean)=>native.push(english)});
  const run=api.run();api.add(run,'existing');
  const {app,click,dom}=await setup(t,api);
  click('#approval-inbox');click('.approval-inbox-list .approval-notify');
  Object.defineProperty(dom.window.document,'hidden',{value:true});
  api.add(run,'sensitive');await app.refresh();await app.refresh();
  assert.deepEqual(native,[false]);
  click('.approval-inbox-list .approval-notify');
  dom.window.localStorage.clear();
  api.add(run,'ignored');await app.refresh();assert.deepEqual(native,[false]);
});

test('denied browser permission keeps personal approval decisions in-app',async t=>{
  const api=new DownloadApi(),run=api.run();api.add(run,'active');
  const {root,click}=await setup(t,api,win=>Object.defineProperty(win,'Notification',{value:{permission:'denied'}}));
  click('#approval-inbox');click('.approval-inbox-list .approval-notify');
  assert.equal(root.querySelector<HTMLInputElement>('.approval-inbox-list .approval-notify')!.checked,false);
  assert.match(root.querySelector('#toasts')!.textContent!,/solo dentro YED1Z/);
  assert.equal(root.querySelector<HTMLButtonElement>('.approval-inbox-item')!.disabled,false);
});
