import assert from 'node:assert/strict';
import test from 'node:test';
import type { ClientApi } from '../web/api.ts';
import { showStudio } from '../web/chat/studio.ts';
import { FixtureApi, JSDOM, setup } from './fixtures/control-room.ts';

function localProfiles() {
  const api = new FixtureApi();
  const {models, providers, accounts} = api.state;
  const route = models[0]!;
  Object.assign(route, {
    model:'deepseek-v4.1-flash-1214-strixfold', label:'DeepSeek V4.1 Flash 1214 · Nixlab · Dual Strix',
    searchAliases:['nixlab-1214'], contextWindow:1_048_558, configuredContextWindow:1_048_558,
  });
  providers.push({...providers[0]!, id:'evo', label:'Qwen4 · EVO 01', inferenceHostNodeIds:['strix01']});
  accounts.push({...accounts[0]!, id:'solo', providerId:'evo'});
  // The model reserves both EVOs even though only one hosts the engine.
  models.push({...route, id:'solo-route', providerId:'evo', accountId:'solo',
    model:'qwen4-35b-a3b-evo', label:'Qwen4 35B A3B · EVO 01', searchAliases:['qwen4-evo'],
    contextWindow:1_048_576, configuredContextWindow:1_048_576});
  models.push({...route, id:'encoder', model:'minilm', label:'MiniLM', capabilities:['embedding'],
    searchAliases:[], contextWindow:512, configuredContextWindow:512});
  api.state.modelManagement={editableAccountIds:['local'],removableAccountIds:[],removableModelIds:[]};
  return api;
}

for (const native of [false,true]) test(`local aliases, node placement and effective windows stay in sync in ${native?'VS Code':'Web'}`,async t=>{
  const api = localProfiles();
  api.native = native;
  const {root,click,dom,flush,app} = await setup(t,api);
  const find = (selector:string,value:string)=>{
    const search = root.querySelector<HTMLInputElement>(selector)!;
    search.value=value;
    search.dispatchEvent(new dom.window.Event('input'));
  };
  click('[data-view="models"]');
  find('#catalog-search','dual strix');
  assert.equal(root.querySelector('[data-catalog-route="solo-route"]'),null);
  find('#catalog-search','nixlab-1214');
  assert.match(root.querySelector('[data-catalog-route="qwen"]')!.textContent!,/1\.048\.558/);
  find('#catalog-search','qwen4-evo');
  assert.match(root.querySelector('[data-catalog-route="solo-route"]')!.textContent!,/1\.048\.576/);
  click('[data-view="control"]'); click('#model-picker');
  const search = (value:string)=>find('.model-choice-dialog input[type=search]',value);
  const option = (id:string)=>root.querySelector<HTMLButtonElement>('.model-choice-dialog [data-route-id="'+id+'"]');
  assert.equal(option('encoder'),null);
  search('strix02');
  assert.ok(option('qwen'));
  assert.equal(option('solo-route'),null);
  search('qwen4-evo');
  assert.ok(option('solo-route')!.closest('[data-model-section="machine:strix01"]'));
  assert.match(option('solo-route')!.textContent!,/1\.048\.576/);
  search('nixlab-1214');
  assert.match(option('qwen')!.textContent!,/1\.048\.558/);
  api.state.models[0]!.contextWindow = 262144;
  await app.refresh();
  assert.match(option('qwen')!.textContent!,/262\.144/);
  option('qwen')!.click(); await flush();
  assert.match(root.querySelector<HTMLButtonElement>('#composer-context')!.title,/262\.144/);
});

test('model edits respect engine limits and leave untouched defaults under coordinator control',async t=>{
  const api=localProfiles();
  const {root,click,buttonText,flush}=await setup(t,api);
  click('[data-view="models"]');
  const open = async (id:string)=>{
    buttonText('Dettagli',root.querySelector('[data-catalog-route="'+id+'"]')!).click();
    const dialog=root.querySelector<HTMLDialogElement>('.model-settings-dialog[open]')!;
    dialog.querySelector<HTMLDetailsElement>('.model-routing')!.open=true;
    await flush();
    return {dialog,context:dialog.querySelector<HTMLInputElement>('.model-routing input[type=number]')!};
  };
  const {dialog,context}=await open('qwen');
  const facts=dialog.querySelector('.model-settings-identity')!.textContent!;
  assert.match(facts,/nixlab-1214/);
  assert.match(facts,/1\.048\.558/);
  context.value='1048576';
  assert.equal(context.validity.rangeOverflow,true);
  context.value='262144';
  buttonText('Salva impostazioni',dialog).click(); await flush();
  const patch=api.calls.find(call=>call.method==='PATCH' && call.path==='/api/models/qwen')!;
  assert.equal(patch.body.contextWindow,262144);
  assert.ok(!('capabilities' in patch.body));
  const encoder=await open('encoder');
  assert.ok(encoder.context.readOnly && encoder.context.checkValidity());
  buttonText('Salva impostazioni',encoder.dialog).click(); await flush();
  const saved=api.calls.find(call=>call.method==='PATCH' && call.path==='/api/models/encoder')!;
  assert.ok(!('contextWindow' in saved.body));
});

test('Studio shows and searches the exact context reported by each deployment',async t=>{
  const dom=new JSDOM('<dialog open><div></div></dialog>');
  t.after(()=>dom.window.close());
  const dialog=dom.window.document.querySelector('dialog') as HTMLDialogElement;
  const body=dialog.querySelector('div')!;
  const inference=localProfiles().state.models.filter(model=>model.capabilities.includes('chat')).map(model=>({
    name:model.model,source:'local',context:model.contextWindow,capabilities:model.capabilities,status:'available',
  }));
  const api={request:async()=>({inference,recipes:[],mcp:[],nodes:[],media:[]})} as unknown as ClientApi;
  showStudio(dialog,body,api,true,()=>true);
  await Promise.resolve();
  const input=body.querySelector<HTMLInputElement>('#studio-filter')!;
  input.value='1048558';
  input.dispatchEvent(new dom.window.Event('input'));
  const rows=body.querySelectorAll('.studio-model:not([hidden])');
  assert.equal(rows.length,1);
  assert.match(rows[0]!.textContent!,/1214-strixfold.*1,048,558 context tokens/);
});
