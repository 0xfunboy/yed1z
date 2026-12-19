import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChatQuotaStatus } from '../src/chat-status-types.ts';
import { FixtureApi, setup } from './fixtures/control-room.ts';

const ago=(n:number)=>new Date(Date.now()-n*60_000).toISOString();
const endpoint='/api/chat-status/quota/remote';
function sample():ChatQuotaStatus {
  const observedAt=ago(0);
  const account={accountId:'work',providerId:'gemrouter',enabled:true};
  const quotaBucketIds=['gemini'];
  return {observedAt,models:[
    {...account,id:'remote',model:'gemini-test',label:'Gemini 4 Neon',quotaBucketIds},
    {...account,id:'flash',model:'gemini-fast',label:'Gemini 4 Flash',quotaBucketIds},
    {...account,id:'opus',model:'claude-opus',label:'Claude Opus',quotaBucketIds:['other']},
    {...account,id:'wrong',accountId:'private',model:'private',label:'Private model',quotaBucketIds},
  ],accounts:[{id:'work',providerId:account.providerId,providerLabel:'Antigravity',kind:'antigravity',label:'Lavoro',
    status:'ready',enabled:true,local:false,quotaFresh:true,quota:{source:'provider',observedAt,windows:[
      {label:'Claude',bucketId:'other',windowMinutes:300,usedPercent:99,resetAt:ago(-50)},
      {label:'Gemini',bucketId:'gemini',windowMinutes:300,usedPercent:28,resetAt:ago(-50)},
      {label:'Gemini',bucketId:'gemini',windowMinutes:10080,usedPercent:41.5,resetAt:ago(-500)},
    ]}}]};
}
class QuotaApi extends FixtureApi {
  readings=0;
  result:ChatQuotaStatus|Promise<ChatQuotaStatus>=sample();
  override async request<T>(method:string,path:string,body?:unknown):Promise<T> {
    if(path===endpoint) {
      this.calls.push({method,path,body});
      this.readings++;
      return await this.result as T;
    }
    if(path==='/api/chat-status') return {observedAt:ago(0),recentSince:ago(60),accounts:[],models:[]} as T;
    return super.request<T>(method,path,body);
  }
  constructor() {
    super();
    Object.assign(this.state.providers[1],{kind:'antigravity',tag:'cloud',label:'Antigravity'});
    this.state.workbenchFeatures={...this.state.workbenchFeatures,isolatedAntigravityText:true};
    this.state.models[1].label='Gemini 4 Neon';
  }
}

for(const native of [true,false]) test((native?'VS Code':'Web')+' shows selected cloud usage and groups shared windows by provider account',async t=>{
  const api=new QuotaApi();
  api.native=native;
  const {root,click,flush,dom}=await setup(t,api);
  const meter=root.querySelector<HTMLButtonElement>('#model-quota')!;
  assert.ok(meter.hidden);
  assert.equal(api.readings,0);
  click('#model-picker'); click('[data-route-id="remote"]'); await flush();
  assert.equal(meter.hidden,false);
  assert.match(meter.title,/Gemini 4 Neon.*1 settimana.*41,5% usato/);
  assert.equal(meter.previousElementSibling?.id,'model-picker');
  const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;
  for(const text of ['Pr','Pro','Prova']) {
    input.value=text;
    input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  }
  click('#model-quota'); await flush();
  assert.equal(api.readings,1);
  const dialog=root.querySelector<HTMLDialogElement>('.model-quota-dialog[open]')!;
  const groups=dialog.querySelectorAll('.quota-group');
  assert.equal(groups.length,2);
  assert.equal(groups[0].getAttribute('data-selected'),'true');
  assert.match(groups[0].textContent!,/Quota condivisa.*Gemini 4 Neon.*Gemini 4 Flash.*28% usato72% residuo.*Rinnovo.*41,5% usato58,5% residuo/);
  assert.equal(groups[0].querySelectorAll('progress').length,2);
  assert.match(groups[1].textContent!,/Claude Opus.*99% usato/);
  assert.doesNotMatch(dialog.textContent!,/Private model/);
  assert.equal(input.value,'Prova');
  click('.quota-all-status'); await flush();
  assert.ok(!dialog.open);
  root.querySelector<HTMLDialogElement>('.chat-status-dialog[open]')!.close();
  click('#model-picker'); click('[data-route-id="qwen"]'); await flush();
  assert.ok(meter.hidden);
  assert.equal(meter.textContent,'');
  assert.deepEqual(api.calls.filter(c=>c.path===endpoint).map(c=>c.method),['GET']);
});

test('provider balances remain unknown when stale, reset, revoked or associated with another model',async t=>{
  const api=new QuotaApi();
  const data=sample(),quota=data.accounts[0].quota!;
  quota.windows![1].observedAt=ago(9);
  quota.windows![2].resetAt=ago(1);
  api.result=data;
  const {root,click,flush,setLanguage}=await setup(t,api);
  setLanguage('en'); await flush();
  click('#model-picker'); click('[data-route-id="remote"]'); await flush();
  const meter=root.querySelector<HTMLButtonElement>('#model-quota')!;
  assert.match(meter.title,/Usage unavailable/);
  click('#model-quota'); await flush();
  const content=root.querySelector('.quota-details')!;
  assert.match(content.textContent!,/Last reported.*Awaiting new data/);
  quota.remainingRequests=60;
  quota.remainingTokens=0;
  quota.windows![1].observedAt=ago(0);
  click('.model-quota-dialog .status-refresh'); await flush();
  assert.match(meter.title,/Tokens left · 0/);
  assert.ok(meter.classList.contains('quota-low'));
  assert.match(content.textContent!,/Requests left.*60/);
  quota.tokenResetAt=ago(1);
  click('.model-quota-dialog .status-refresh'); await flush();
  assert.doesNotMatch(meter.title,/Tokens left · 0/);
  quota.remainingRequests=0;
  click('.model-quota-dialog .status-refresh'); await flush();
  assert.match(meter.title,/Requests left · 0/);
  api.result={observedAt:ago(0),accounts:[],models:[]};
  click('.model-quota-dialog .status-refresh'); await flush();
  assert.match(meter.title,/Usage unavailable/);
  assert.doesNotMatch(content.textContent!,/Lavoro|Claude Opus|%/);
});

test('late cloud status never restores an old selection and concurrent refreshes share one request',async t=>{
  const api=new QuotaApi();
  const late=Promise.withResolvers<ChatQuotaStatus>();
  api.result=late.promise;
  const {root,click,flush}=await setup(t,api);
  click('#model-picker'); click('[data-route-id="remote"]'); await flush();
  click('#model-quota');
  click('.model-quota-dialog .status-refresh');
  assert.equal(api.readings,1);
  root.querySelector<HTMLDialogElement>('.model-quota-dialog')!.close();
  click('#model-picker'); click('[data-route-id="qwen"]'); await flush();
  late.resolve(sample()); await flush();
  assert.ok(root.querySelector<HTMLButtonElement>('#model-quota')!.hidden);
  assert.equal(root.querySelector('#model-quota')!.textContent,'');
});

for(const kind of ['codex','claude-cli'] as const) test(kind+' consumption stays per group even if only one model is visible',async t=>{
  const api=new QuotaApi(), data=sample(), id=kind==='codex'?'codex':'claude-subscription';
  const name=kind==='codex'?'GPT':'Claude';
  Object.assign(api.state.providers[1],{kind,label:name});
  Object.assign(api.state.models[1],{model:name,label:name});
  api.state.conversations[0].routeId='remote';
  data.accounts[0].kind=kind;
  data.accounts[0].quota!.windows=[{bucketId:id,windowMinutes:300,label:name,usedPercent:0}];
  data.models=[{...data.models[0],model:name,label:name,quotaBucketIds:[id]}];
  api.result=data;
  const {root,click,flush}=await setup(t,api);
  await flush();
  const button=root.querySelector<HTMLButtonElement>('#model-quota')!;
  assert.match(button.title,/0% usato/);
  click('#model-quota');
  assert.match(root.querySelector('.quota-group')!.textContent!,/Quota condivisa.*100% residuo/);
  data.accounts[0].quota!.windows![0].usedPercent=100;
  click('.model-quota-dialog .status-refresh'); await flush();
  assert.match(button.title,/100% usato/);
  assert.match(root.querySelector('.quota-group')!.textContent!,/0% residuo/);
});
