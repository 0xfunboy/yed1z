import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogOrder, creativeGroups } from '../web/catalog-groups.ts';
import { FixtureApi, now, setup } from './fixtures/control-room.ts';

test('creative catalog groups are capability driven, bilingual and include new generator types', () => {
  const mixed = {types:['image.generate','image.edit','video.generate']};
  const items = [{types:['audio.generate']},{types:['rig.auto']},mixed,{types:[]}];
  const groups = creativeGroups(items,false);
  assert.deepEqual(groups.map(g=>g.title), ['Immagini e texture','Video','Modelli 3D e rigging','Altri generatori']);
  assert.deepEqual(groups.map(g=>g.items), [[mixed],[mixed],[items[1]],[items[0],items[3]]]);
  assert.deepEqual(creativeGroups(items,true).map(g=>g.title), ['Images and textures','Video','3D models and rigging','Other generators']);
  assert.deepEqual(creativeGroups([],false), []);
  const sources = ['Antigravity','Codex','Claude Code','Server-Prod-GPU','Dual Strix'];
  assert.deepEqual(sources.map((title,i)=>catalogOrder(title,i<3?'cloud':'local')), [5,4,3,1,0]);
});

test('picker and settings share placement, cloud order, capabilities, standby and disclosure state', async t=>{
  const api = new FixtureApi();
  api.state.teamCloudCatalogue = [{provider:'antigravity',models:['Example']},{provider:'codex',models:['Example']},{provider:'claude',models:['Example']}];
  api.state.residency=[{providerId:'cluster',service:'chat',priority:1,control:'guarded',ready:'standby',resourceGroupIds:['dual']}];
  api.state.routeAvailability=[{routeId:'qwen',status:'available',activeCount:0,queueCount:0,resourceGroupIds:['dual'],
    busyResourceIds:[],busyResourceLabels:[],observedAt:now,source:'coordinator',reason:''}];
  const ui = await setup(t,api);
  const groups = () => [...ui.root.querySelectorAll<HTMLDetailsElement>('[data-model-section]')];
  const order = ['machine:strix01+strix02','team-cloud:claude','team-cloud:codex','team-cloud:antigravity','provider:gemrouter'];
  for (const selector of ['#model-picker','[data-view="models"]']) {
    ui.click(selector);
    const picker=selector==='#model-picker';
    const input=()=>{
      const el=ui.root.querySelector<HTMLInputElement>(picker?'.model-search input':'#catalog-search')!;
      return (value:string)=>{el.value=value;el.dispatchEvent(new ui.dom.window.Event('input'));};
    };
    assert.deepEqual(groups().map(g=>g.dataset.modelSection), order);
    assert.ok(groups().every(g=>!g.open && g.querySelector('.model-group-count')?.textContent==='1'));
    assert.match(groups()[0]!.textContent!, /Da caricare/);
    groups().at(-1)!.open=true;
    input()('evo02 strumenti');
    assert.equal(groups().length,1);
    assert.ok(groups()[0]!.open);
    assert.equal(groups()[0]!.dataset.modelSection,order[0]);
    input()('');
    assert.deepEqual(groups().map(group=>group.open),[false,false,false,false,true]);
    if(picker) ui.root.querySelector<HTMLDialogElement>('.model-choice-dialog')!.close();
  }
});
