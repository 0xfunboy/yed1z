import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureApi, JSDOM, setup } from './fixtures/control-room.ts';
import { settingsTools } from '../src/studio/settings-tools.ts';
import { studioMcpTools } from '../src/studio/gateway.ts';
import { renderSettingsTools } from '../web/settings-tools.ts';
import type { ClientApi } from '../web/api.ts';
import type { ExecutionTarget } from '../src/execution/types.ts';

const actor = {id:'reader',role:'member'} as const;

test('Settings exposes registered contracts and authorized host tools without targets, command arguments or resource aliases',()=>{
  const target: ExecutionTarget = {
    id:'internal-ssh',kind:'ssh',nodeId:'internal-node',workspaceRoot:'/internal/path',
    commands:[{id:'internal-recipe',label:'internal-command',argv:['internal-executable']}],
    infrastructure:{
      readers:{reader:['service_logs','rpc_health']},
      services:{'internal-alias':{unit:'internal.service',restart:true}}
    }
  };
  const tools = settingsTools(actor, [], [target]);
  assert.deepEqual(tools.filter(tool=>tool.kind==='infrastructure').map(tool=>tool.name), ['service_logs']);
  assert.ok(!tools.some(tool=>tool.kind==='media'));
  assert.ok(!tools.some(tool=>tool.name==='service_restart'));
  assert.ok(!tools.some(tool=>['run_command','write_file','studio_file'].includes(tool.name) || tool.kind==='team'));
  const memberMedia = settingsTools(actor, [{modelId:'internal-edit',types:['image.edit']}], [target]);
  assert.ok(!memberMedia.some(tool=>tool.name==='export_asset'));
  assert.ok(memberMedia.find(tool=>tool.name==='generate_asset')?.optional.includes('attachmentId'));
  assert.ok(!memberMedia.find(tool=>tool.name==='generate_asset')?.optional.includes('savePath'));
  const admin = settingsTools({...actor,role:'admin'}, [{modelId:'internal-image',types:['image.generate']}], [target]);
  assert.ok(admin.some(tool=>tool.name==='service_restart'));
  assert.ok(admin.some(tool=>tool.kind==='media' && tool.name==='generate_asset'));
  assert.ok(!admin.some(tool=>tool.name==='rpc_health'));
  assert.deepEqual(admin.filter(tool=>tool.kind==='mcp').map(tool=>tool.name), studioMcpTools.map(tool=>tool.name));
  assert.doesNotMatch(JSON.stringify([tools,admin]),/internal|description|enum/);
  assert.deepEqual(settingsTools({...actor,role:'viewer'}, [], [target]),[]);
  assert.deepEqual(settingsTools({...actor,id:'guest'}, [], [target]),[]);
  assert.deepEqual(admin.filter(tool=>tool.name==='delegate_task').map(tool=>[tool.kind,tool.required]),[
    ['models',['modelId','prompt']], ['team',['roleId','title','instruction','idempotencyKey']]
  ]);
});

test('Tool settings filters live MCP registrations and copies examples and commands without running them',async t=>{
  const dom = new JSDOM('<main></main>');
  t.after(()=>dom.window.close());
  const page = dom.window.document.querySelector('main') as HTMLElement;
  const calls:string[] = [];
  let copied = '';
  let tools = settingsTools(actor,[],[]);
  const api = {request:async (method:string,path:string)=>{
    calls.push(method+' '+path);
    return {tools};
  }} as ClientApi;
  const show = () => renderSettingsTools(page,api,false,'first',undefined,
    async text=>{copied=text;},[{name:'status',label:'Quote e code'}]);
  show();
  await Promise.resolve();
  const search = page.querySelector<HTMLInputElement>('#tools-search')!;
  const filter = page.querySelector<HTMLSelectElement>('#tools-kind')!;
  assert.equal(page.querySelectorAll('details[open]').length,0);
  page.querySelector<HTMLButtonElement>('[data-command="status"] [data-copy]')!.click();
  assert.equal(copied,'/status');
  filter.value = 'mcp';
  filter.dispatchEvent(new dom.window.Event('change'));
  search.value = 'studio_manifest';
  search.dispatchEvent(new dom.window.Event('input'));
  assert.equal(page.querySelectorAll('[data-tool]').length,1);
  assert.equal(page.querySelector('details[open]')?.getAttribute('data-kind'),'mcp');
  page.querySelector<HTMLButtonElement>('[data-tool="studio_manifest"] [data-copy]')!.click();
  assert.match(copied,/Game Studio/);
  show();
  assert.equal(search,page.querySelector('#tools-search'));
  assert.deepEqual(calls,['GET /api/studio']);
  tools = [{kind:'mcp',name:'new_manifest',required:['format'],optional:[]}];
  page.querySelector<HTMLButtonElement>('#tools-refresh')!.click();
  await Promise.resolve();
  assert.equal(search.value,'studio_manifest');
  assert.equal(filter.value,'mcp');
  assert.equal(page.querySelector('[data-tool]'),null);
  search.value = 'format';
  search.dispatchEvent(new dom.window.Event('input'));
  assert.ok(page.querySelector('[data-tool="new_manifest"]'));
  assert.deepEqual(calls,['GET /api/studio','GET /api/studio']);
});

test('Tool settings ignores outdated replies after identity changes and clears inaccessible entries on refresh failure',async t=>{
  const dom = new JSDOM('<main></main>');
  t.after(()=>dom.window.close());
  const page = dom.window.document.querySelector('main') as HTMLElement;
  const stale = Promise.withResolvers<unknown>();
  const show = (identity:string,request:()=>Promise<unknown>)=>renderSettingsTools(page,{request} as ClientApi,true,identity,undefined,async()=>{},[]);
  show('old',()=>stale.promise);
  let available = true;
  show('new',async()=>{
    if(!available) throw new Error('Forbidden');
    return {tools:settingsTools(actor,[],[])};
  });
  await Promise.resolve();
  stale.resolve({tools:[{kind:'mcp',name:'old_manifest',required:[],optional:[]}]});
  await Promise.resolve();
  assert.ok(!page.querySelector('[data-tool="old_manifest"]'));
  assert.ok(page.querySelector('[data-tool="studio_manifest"]'));
  available = false;
  page.querySelector<HTMLButtonElement>('#tools-refresh')!.click();
  await Promise.resolve();
  assert.equal(page.querySelector('[data-tool]'),null);
  assert.match(page.querySelector('[role=alert]')!.textContent!,/unavailable/);
  assert.equal(page.querySelector<HTMLButtonElement>('#tools-refresh')!.disabled,false);
});

test('a viewer opening settings or the tools link cannot query the private inventory',async t=>{
  const api = new FixtureApi();
  api.state.user.role='viewer';
  const {root,click}=await setup(t,api,undefined,'#view=tools');
  assert.match(root.querySelector('#page-view')!.textContent!, /profilo abilitato alla chat/);
  click('#app-settings');
  assert.equal(root.querySelector('#settings-models [data-view="tools"]'),null);
  assert.ok(root.querySelector('#settings-models [data-view="models"]'));
  assert.ok(!api.calls.some(call=>call.path==='/api/studio'));
});
