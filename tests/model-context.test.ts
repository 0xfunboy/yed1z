import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { advertisedWindow, claudeDefaultWindow, CodexModelWindows } from '../src/adapters/model-windows.ts';
import { FixtureApi, runFixture, setup } from './fixtures/control-room.ts';

test('model context accepts explicit metadata and known defaults, never optional maxima', async t => {
  assert.equal(claudeDefaultWindow('claude-opus-5-5'), 1_000_000);
  assert.equal(claudeDefaultWindow('claude-sonnet-4-6'), 200_000);
  assert.equal(claudeDefaultWindow('claude-sonnet-4-6[1m]'), 1_000_000);
  assert.equal(claudeDefaultWindow('other-claude-opus-5-5'), undefined);
  assert.equal(advertisedWindow({contextWindow:0,context_length:131072}), 131072);
  assert.equal(advertisedWindow({max_context_window:872000}), undefined);
  const base = await mkdtemp(path.join(tmpdir(), 'yed1z-window-'));
  t.after(() => rm(base, {recursive:true,force:true}));
  const windows = new CodexModelWindows(), entry = {slug:'native',context_window:32768};
  const rows = [
    {fetched_at:new Date(0),models:[entry]},
    {fetched_at:new Date(),models:[entry, {...entry,context_window:272000}]},
    {fetched_at:new Date(),models:[{...entry,context_window:-1}]}
  ];
  for (const [index,row] of rows.entries()) {
    const account = 'profile-' + index;
    const directory = path.join(base,'accounts',account);
    await mkdir(directory,{recursive:true});
    await writeFile(path.join(directory,'models_cache.json'),JSON.stringify(row));
    assert.equal(windows.forModel(base,account,'native'),undefined);
  }
});

function chat(native: boolean) {
  const api = new FixtureApi(), run = runFixture('succeeded');
  api.native = native;
  api.state.workbenchFeatures = {workspaceGit:true, catalogRefresh:true, contextCompaction:true, automaticCompactionPercent:85};
  run.tasks[1].role = 'primary';
  run.tasks[1].status = 'succeeded';
  Object.assign(run.tasks[1].context!, {estimatedTokens:1244, budgetTokens:1291, contextWindow:32768,
    requestTokens:5000, requestBudgetTokens:20000, automaticCompaction:{replyCount:7,estimatedTokensSaved:23500}});
  api.state.conversations[0].messages.at(-1)!.runId=run.id;
  api.state.runs=[run];
  return api;
}

for (const native of [false,true]) test('model switch updates the next window and preserves last input separately in ' + (native ? 'VS Code' : 'web'), async t => {
  const api = chat(native);
  api.state.models[1].contextWindow = 272000;
  const {root,click,flush} = await setup(t,api);
  const meter = root.querySelector<HTMLButtonElement>('#composer-context')!;
  assert.match(meter.textContent!,/25%/);
  assert.match(meter.title,/32[.]768/);
  click('#model-picker');
  assert.match(root.querySelector('[data-route-id="remote"]')!.textContent!,/272[.]000/);
  click('[data-route-id="remote"]'); await flush();
  assert.match(meter.textContent!,/272k/);
  assert.ok((meter.getAttribute('aria-label') ?? meter.textContent!).includes('272k'));
  assert.doesNotMatch(meter.textContent!,/%/);
  click('#composer-context');
  const current = root.querySelector('.chat-context-summary')!.textContent!;
  assert.match(current,/Gemini/);
  assert.match(current,/272[.]000/);
  assert.doesNotMatch(current,/Qwen|1.291/);
  assert.match(root.querySelector('.chat-context-history')!.textContent!,/Qwen.*5[.]?000 \/ 20[.]000.*automatico.*7/);
  assert.match(root.querySelector('.context-compaction')!.textContent!,/85%/);
  root.querySelector('dialog')!.close();
  click('#model-picker'); click('[data-route-id="qwen"]'); await flush();
  assert.match(meter.textContent!,/25%/);
  assert.match(meter.title,/32[.]768/);
});

for (const native of [false,true]) test('a nearly full input budget keeps the reply reserve distinct in ' + (native ? 'VS Code' : 'web'), async t => {
  const api = chat(native);
  api.state.models[0].contextWindow = 196608;
  const report = api.state.runs[0].tasks[1].context!;
  Object.assign(report, {contextWindow:196608,requestTokens:150700,requestBudgetTokens:150732,reservedOutputTokens:16384});
  const {app,root,click,setLanguage,flush} = await setup(t,api);
  if (native) { setLanguage('en'); await flush(); }
  const meter = root.querySelector<HTMLButtonElement>('#composer-context')!;
  assert.match(meter.textContent!,/196[.,]6k · Input >99%/);
  assert.match(meter.getAttribute('aria-label')!,/Context|Contesto/);
  assert.match(meter.title,native ? />99% of input budget.*150,700 \/ 150,732/ : />99% del budget di input.*150\.700 \/ 150\.732/);
  click('#composer-context');
  const history = root.querySelector('.chat-context-history')!.textContent!;
  assert.match(history,native ? /16,384 tokens for the reply/ : /Per la risposta.*16\.384 token/);
  root.querySelector('dialog')!.close();
  report.requestTokens = report.requestBudgetTokens;
  await app.refresh();
  assert.match(meter.textContent!,/Input ≈100%/);
});

test('legacy prefix counts cannot masquerade as window usage on an unreported model',async t=>{
  const api=chat(false);
  delete api.state.models[0].contextWindow;
  const report=api.state.runs[0].tasks[1].context!;
  delete report.requestTokens; delete report.requestBudgetTokens; delete report.contextWindow;
  const {click,root}=await setup(t,api);
  assert.doesNotMatch(root.querySelector('#context-meter-value')!.textContent!,/%/);
  click('#composer-context');
  assert.match(root.querySelector('.chat-context-summary')!.textContent!,/Limite prudenziale.*16[.]384/);
  assert.match(root.querySelector('.chat-context-history')!.textContent!,/1[.]?244 \/ 1[.]?291 token del prefisso/);
});

test('automatic selection shows the last input without promising a fixed next window', async t=>{
  const api=chat(false);
  api.state.teamModels={}; api.state.conversations[0].intentRouting=true;
  const {root,click}=await setup(t,api);
  assert.match(root.querySelector('#context-meter-value')!.textContent!,/Auto.*25%/);
  click('#composer-context');
  assert.match(root.querySelector('.chat-context-summary')!.textContent!,/Modello automatico.*invio/);
  assert.equal(root.querySelector('.chat-context-capacity'),null);
});

for (const native of [false,true]) test('Antigravity reports the usable session window and explains a lower published ceiling in '+(native?'VS Code':'web'), async t=>{
  const api=chat(native);
  const model=api.state.models[0];
  Object.assign(model,{model:'gemini-4-neon',contextWindow:512000,acpContextWindow:1048576,contextWindowSource:'antigravity-ceiling'});
  const {root,click,app}=await setup(t,api);
  const meter=root.querySelector<HTMLButtonElement>('#composer-context')!;
  assert.match(meter.textContent!,/512k/);
  click('#composer-context');
  assert.match(root.querySelector('.chat-context-summary')!.textContent!,/Limite del modello su Antigravity.*512\.000.*1\.048\.576.*Google/);
  root.querySelector('dialog')!.close();
  Object.assign(model,{model:'gemini-4-carbon',contextWindow:1048576,contextWindowSource:'antigravity-session'});
  await app.refresh();
  assert.match(meter.title,/Finestra della sessione Antigravity.*1\.048\.576/);
  assert.match(meter.textContent!,/1,05M/);
});
