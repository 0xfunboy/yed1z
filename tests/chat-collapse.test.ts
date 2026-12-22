import assert from 'node:assert/strict';
import test from 'node:test';
import { FixtureApi, now, runFixture, setup } from './fixtures/control-room.ts';

function footer(panel: HTMLElement) {
  const button = panel.querySelector<HTMLButtonElement>(':scope > button.turn-collapse');
  assert.ok(button);
  assert.equal(button.type,'button');
  assert.equal(panel.lastElementChild,button);
  assert.equal(panel.querySelectorAll(':scope > button.turn-collapse').length,1);
  assert.ok(button.querySelector('[data-icon="down"]'));
  return button;
}

for (const native of [false,true]) test('collapse from the bottom of live steps keeps reading focus in ' + (native ? 'VS Code' : 'Web'), async t => {
  const api = new FixtureApi();
  api.native = native;
  const run = runFixture('executing'), task = run.tasks[0]!;
  run.mode = 'chat'; run.tasks = [task];
  task.status = 'running';
  task.actions = Array.from({length:12},(_,i)=>({id:'step'+i,title:'read_file',kind:'tool',status:i<11?'succeeded':'running'}));
  task.reasoningSummary = {source:'codex',text:'Controllo i file.',truncated:false};
  api.state.runs.push(run);
  Object.assign(api.state.conversations[0]!.messages[1]!,{status:'streaming',text:'',runId:run.id});
  const {root,app} = await setup(t,api);
  const steps = () => root.querySelector<HTMLDetailsElement>('[data-message-id=m2] details.model-progress')!;
  assert.ok(steps().open);
  const checkLayout = () => {
    assert.equal(steps().querySelectorAll('.model-progress-state').length,1);
    assert.ok(steps().querySelector(':scope > summary .model-progress-state'));
    assert.equal(footer(steps()).previousElementSibling,steps().querySelector(':scope > ol.trace-summary'));
    assert.equal(root.querySelector('.activity-jump,.model-progress-current'),null);
    assert.equal(steps().querySelector('summary [role=status]')?.textContent,'');
    assert.equal(steps().querySelector('[data-executing] .pill')?.textContent,'In corso');
  };
  checkLayout();
  assert.equal(steps().querySelector('.trace-tool .turn-collapse'),null);
  assert.equal(steps().querySelectorAll('button.turn-collapse').length,1);
  assert.equal(steps().querySelector('.trace-reasoning'),null);
  footer(steps()).focus();
  task.reasoningSummary.text += '\n\nConfronto i risultati.';
  await app.refresh();
  checkLayout();
  assert.equal(root.ownerDocument.activeElement,footer(steps()));
  assert.match(footer(steps()).getAttribute('aria-label')!,/Comprimi · Passaggi/);
  const heading = steps().querySelector('summary')!;
  let scrolled = false;
  heading.scrollIntoView = options => { scrolled = typeof options === 'object' && options.block === 'nearest'; };
  footer(steps()).click();
  assert.ok(!steps().open);
  assert.ok(scrolled);
  assert.equal(root.ownerDocument.activeElement,heading);
  task.actions[11]!.status = 'succeeded';
  await app.refresh();
  assert.ok(!steps().open);
  assert.equal(root.ownerDocument.activeElement,steps().querySelector('summary'));
});

test('each chat section collapses independently while nested rows keep their own state', async t => {
  const api = new FixtureApi(), run = runFixture('succeeded'), task = run.tasks[0]!;
  run.mode = 'chat'; run.tasks = [task];
  run.operations = [{id:'change',taskId:task.id,kind:'write',state:'succeeded',label:'write_file',digest:'digest',startedAt:now,
    evidenceId:'proof',fileChanges:[{path:'part.ts',kind:'modified'}]}];
  run.webQuery = 'public release';
  run.webResearch = {provider:'Brave',query:run.webQuery,evidenceId:'search-receipt',observedAt:now,
    sources:[{title:'Published release',url:'https://example.com/release',excerpt:'Public release'}]};
  api.state.runs.push(run);
  Object.assign(api.state.conversations[0]!.messages[1]!,{runId:run.id,status:'complete',text:'Done.',
    webResearch:run.webResearch,metrics:{source:'provider',inputTokens:123}});
  const {root,setLanguage,flush} = await setup(t,api);
  setLanguage('en');
  await flush();
  const reply = root.querySelector<HTMLElement>('[data-message-id=m2]')!;
  const files = reply.querySelector<HTMLDetailsElement>('.turn-files')!;
  const web = reply.querySelector<HTMLDetailsElement>('.message-web-sources')!;
  const row = files.querySelector<HTMLDetailsElement>('.turn-file-diff')!;
  files.open = web.open = row.open = true;
  assert.equal(row.querySelector('.turn-collapse'),null);
  assert.match(footer(files).getAttribute('aria-label')!,/Collapse · Changed files/);
  footer(files).click();
  assert.ok(!files.open && web.open && row.open);
  assert.equal(root.ownerDocument.activeElement,files.querySelector('summary'));
  footer(web).click();
  assert.ok(!web.open);
  assert.equal(root.ownerDocument.activeElement,web.querySelector('summary'));
  const toggle = reply.querySelector<HTMLButtonElement>('.message-measure-toggle')!;
  const measures = reply.querySelector<HTMLElement>('.measure-details')!;
  toggle.click();
  assert.ok(!measures.hidden);
  footer(measures).click();
  assert.ok(measures.hidden);
  assert.equal(toggle.getAttribute('aria-expanded'),'false');
  assert.equal(root.ownerDocument.activeElement,toggle);
});
