import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import type { Project } from '../src/contracts.ts';
import { releaseCandidatesPanel, releaseProfileEditor } from '../web/release-candidates.ts';
import { apiPath } from '../vscode/src/client.ts';

test('both language editions edit module origins and show the candidate evidence through the VS Code allowlisted API',async()=>{
  for(const english of [false,true]){
    const doc=new JSDOM('<main></main>').window.document;
    const project={id:'app',name:'Application',releaseProfile:{label:'RC A',reviewPaths:['main.ts'],modules:[{name:'shared',path:'core.ts',originProjectId:'other'}]}} as Project;
    const editor=releaseProfileEditor(doc,english,project,[project,{id:'other',name:'Library'} as Project]);
    assert.deepEqual(editor.value(),project.releaseProfile);
    editor.root.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();assert.equal(editor.value(),null);
    const requests:string[]=[];
    const api={request:async <T>(_method:string,path:string):Promise<T>=>{
      requests.push(apiPath(path));return {items:[{bill:{label:'RC A',baseCommit:'1234',candidateCommit:'5678',artifactDigest:'verified-fixture',modules:[],integrationTests:[{recipeId:'check'}]},verifiedAt:'2026-11-29'}],nextCursor:requests.length===1?17:null} as T;
    }};
    const panel=releaseCandidatesPanel(doc,api,project,english,false);
    await new Promise<void>(resolve=>setImmediate(resolve));
    assert.match(panel.textContent!,/verified-fixture/);
    const more=[...panel.querySelectorAll('button')].find(b=>b.textContent===(english?'More candidates':'Altre versioni candidate'))!;
    more.click();await new Promise<void>(resolve=>setImmediate(resolve));
    assert.deepEqual(requests,['/api/projects/app/candidates','/api/projects/app/candidates?before=17']);
    assert.equal(more.hidden,true);
    assert.throws(()=>apiPath('/api/projects/app/candidates?before=17&foreign=1'));
  }
});

test('recent missions show ordinary tasks directly and retain only their captured release candidate', async t => {
  const { FixtureApi, runFixture, setup, now } = await import('./fixtures/control-room.ts');
  const api = new FixtureApi();
  const project = api.state.projects[0]!;
  const conversation = api.state.conversations[0]!;
  conversation.title = 'Revisione del portale';
  project.releaseProfile = { label: 'Next release', modules: [], reviewPaths: [] };
  const ordinary = runFixture('succeeded');
  api.state.runs = [ordinary];
  const { root, app } = await setup(t, api, undefined, '#view=control&project=p1&conversation=c1&run=r1');
  const nav = root.querySelector('#mission-navigation')!;
  const recent = () => nav.querySelector<HTMLDetailsElement>(':scope > details')!;
  assert.equal(recent().open, false);
  assert.match(recent().querySelector('summary')!.textContent!, /Missioni recenti · 1/);
  assert.equal(recent().querySelector(':scope > button')?.textContent, conversation.title);
  assert.doesNotMatch(nav.textContent, /Senza RC|Next release/);
  assert.doesNotMatch(root.querySelector('#project-trail').textContent, /Next release/);

  const version = '<anteprima>';
  api.state.runs.push({
    ...ordinary, id: 'release-run', goal: 'Verifica il rilascio',
    spec: { releaseProfile: { ...project.releaseProfile, label: version }, capturedAt: now, routes: project.routes, verifyRecipeIds: [] }
  });
  recent().open = true;
  await app.refresh();
  const versionGroup = () => recent().querySelector<HTMLDetailsElement>('details')!;
  assert.equal(recent().open, true);
  assert.equal(versionGroup().open, false);
  assert.match(versionGroup().querySelector('summary')!.textContent!, /Versione candidata · <anteprima> \(1\)/);
  assert.equal(versionGroup().querySelector('anteprima'), null);
  versionGroup().open = true;
  versionGroup().querySelector('button')!.focus();
  await app.refresh();
  assert.equal(versionGroup().open, true);
  assert.equal(root.ownerDocument.activeElement?.getAttribute('data-run-id'), 'release-run');
});
