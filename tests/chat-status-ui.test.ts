import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChatStatus } from '../src/chat-status-types.ts';
import { FixtureApi, setup } from './fixtures/control-room.ts';

const ago=(n:number)=>new Date(Date.now()-n*60_000).toISOString();
function sample():ChatStatus {
  const observedAt=ago(0), lastAt=ago(2);
  return {observedAt,recentSince:ago(60),accounts:[
    {id:'work',providerId:'cloud',providerLabel:'Cloud QA',kind:'codex',label:'Lavoro',status:'ready',enabled:true,local:false,
      quotaFresh:true,quota:{source:'provider',observedAt,remainingRequests:0,windows:[
        {label:'primary',windowMinutes:300,usedPercent:100,resetAt:ago(-50)},
        {label:'secondary',windowMinutes:10080,usedPercent:0,resetAt:ago(-500),observedAt:ago(8)},
        {label:'hourly',windowMinutes:60,usedPercent:27,resetAt:ago(1)},
      ]}},
    {id:'local',providerId:'cluster',providerLabel:'Motore QA',kind:'openai-compatible',label:'Locale',local:true,
      status:'unknown',enabled:true,quotaFresh:false}
  ],models:[{id:'qwen',label:'Qwen',model:'fixture',accountId:'local',providerId:'cluster',resourceGroupIds:[],enabled:true,
    activity:{mine:['c2'],others:3,mineQueued:['c1'],queued:2,gateway:0,gatewayQueued:1,positions:[{conversationId:'c1',position:2}]},
    recent:{mine:14,others:23,lastAt,mineByChat:[{conversationId:'c1',calls:5},{conversationId:'c2',calls:9}]}
  }]};
}

test('cloud /status groups Antigravity windows and distinguishes unavailable Claude usage from an empty allowance',async t=>{
  const data=sample(), observedAt=data.observedAt;
  const window=(minutes:number)=>({windowMinutes:minutes,label:'Gemini · period',windowName:'period',bucketId:'antigravity-gemini',usedPercent:35});
  data.accounts=[
    {...data.accounts[0],id:'agy',kind:'antigravity',providerLabel:'Antigravity',usageCheck:'observed',usageCheckedAt:observedAt,
      quota:{source:'provider',observedAt,windows:[window(10080),window(300)]}},
    {...data.accounts[0],kind:'claude-cli',providerLabel:'Claude Code',usageCheck:'unavailable',quota:undefined}
  ];
  class StatusApi extends FixtureApi {
    override async request<T>(method:string,path:string,body?:unknown):Promise<T> {
      if(path==='/api/chat-status') return data as T;
      return super.request<T>(method,path,body);
    }
  }
  const ui=await setup(t,new StatusApi());
  const input=ui.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.focus();input.value='/status';
  input.dispatchEvent(new ui.dom.window.Event('input',{bubbles:true}));
  input.dispatchEvent(new ui.dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
  await ui.flush();
  const dialog=ui.root.querySelector<HTMLDialogElement>('.chat-status-dialog[open]')!;
  const [claude,agy]=dialog.querySelectorAll('.status-account');
  assert.match(claude.textContent!,/Lettura quote non riuscita/);
  assert.equal(claude.querySelector('progress'),null);
  assert.match(agy.textContent!,/Gemini · 5 ore65% residuo.*Gemini · 1 settimana65% residuo.*agy usage/);
  assert.doesNotMatch(agy.textContent!,/Rinnovo/);
  dialog.close();
});

for (const native of [true,false]) test((native?'VS Code':'Web')+' /status shows observed balances and personal queues without sending a message',async t=>{
  let failed=false;
  class StatusApi extends FixtureApi {
    override async request<T>(method:string,path:string,body?:unknown):Promise<T> {
      if(path!=='/api/chat-status') return super.request<T>(method,path,body);
      this.calls.push({method,path,body});
      if(failed) throw Error('private details');
      return sample() as T;
    }
  }
  const api=new StatusApi();api.native=native;
  api.state.projects[0]!.chatLimits={maxDurationMs:604800000,maxModelCalls:32768,maxOutputTokens:67108864};
  api.state.conversations.push({...api.state.conversations[0],id:'c2',title:'Progetto <script>QA</script>',messages:[]});
  const ui=await setup(t,api);
  const input=ui.root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.focus();input.value='/status';
  input.dispatchEvent(new ui.dom.window.Event('input',{bubbles:true}));
  input.dispatchEvent(new ui.dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
  await ui.flush();
  assert.equal(input.value,'');
  const dialog=ui.root.querySelector<HTMLDialogElement>('.chat-status-dialog[open]')!;
  assert.ok(dialog);
  assert.match(dialog.textContent!,/Chat e codice.*Dual Strix.*Motore QA.*Codex.*Cloud QA/);
  assert.equal(dialog.querySelectorAll('.status-account').length,2);
  assert.doesNotMatch(dialog.textContent!,/GemRouter/);
  const limits=dialog.querySelector('.status-chat-limits')!;
  assert.deepEqual([...limits.querySelectorAll('dd')].map(e=>e.textContent),['7 giorni','32.768','67.108.864']);
  assert.match(dialog.textContent!,/Questa chat · posizione 2/);
  assert.match(dialog.textContent!,/Chat di altri utenti · 3/);
  assert.match(dialog.textContent!,/Chat di altri utenti · 1/);
  assert.match(dialog.textContent!,/API · 1/);
  assert.match(dialog.textContent!,/Progetto <script>QA<\/script>/);
  assert.equal(dialog.querySelector('script'),null);
  assert.deepEqual([...dialog.querySelectorAll('.status-history span')].map(n=>n.textContent),['5','9']);
  ui.buttonText('Attività',dialog).click();
  assert.match(dialog.textContent!,/Risorse locali.*01-COMPUTE.*CPU 5%.*GPU 0%.*RAM 40/);
  ui.buttonText('Consumi',dialog).click();
  assert.match(dialog.textContent!,/Locali 14 · Cloud 0 · Questa chat 5/);
  assert.doesNotMatch(dialog.textContent!,/23 chiamate|Chat di altri utenti/);
  ui.buttonText('Cloud',dialog).click();
  assert.doesNotMatch(dialog.textContent!,/Qwen/);
  assert.match(dialog.textContent!,/5 ore0% residuo/);
  assert.match(dialog.textContent!,/1 settimana100% residuo/);
  assert.match(dialog.textContent!,/Ultimo dato/);
  assert.match(dialog.textContent!,/In attesa di nuovi dati/);
  assert.match(dialog.textContent!,/Richieste residue0/);
  assert.doesNotMatch(dialog.textContent!,/73%/);
  assert.deepEqual([...dialog.querySelectorAll('progress')].map(n=>n.value),[0,100]);
  ui.buttonText('Locali',dialog).click();
  assert.match(dialog.textContent!,/Qwen/);
  assert.doesNotMatch(dialog.textContent!,/Cloud QA/);
  failed=true;
  ui.click('.status-refresh');await ui.flush();
  assert.match(dialog.textContent!,/Dati non disponibili/);
  assert.doesNotMatch(dialog.textContent!,/Qwen|private details/);
  ui.buttonText('Tutti',dialog).click();
  assert.equal(dialog.querySelectorAll('.status-account').length,0);
  assert.deepEqual(api.calls.filter(c=>c.path==='/api/chat-status').map(c=>c.method),['GET','GET']);
  failed=false;
  ui.click('.status-refresh');await ui.flush();
  assert.equal(dialog.querySelectorAll('.status-chat').length,2);
  ui.click('.status-chat:not(.status-here)');await ui.flush();
  assert.equal(ui.root.querySelector('.history-item[aria-current="true"]')?.getAttribute('data-conversation-id'),'c2');
  assert.ok(!api.calls.some(c=>c.path.endsWith('/messages')));
  dialog.close();
});
