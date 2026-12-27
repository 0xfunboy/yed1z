import assert from 'node:assert/strict';
import test from 'node:test';
import { FixtureApi, now, runFixture, setup } from './fixtures/control-room.ts';

const wire = '<tool_call>\n<function=web_search>\n<parameter=query>city gardens</parameter>\n</function>\n</tool_call>';

function actionSteps(scope: ParentNode): HTMLDetailsElement {
  const steps = scope.querySelectorAll<HTMLDetailsElement>('details.model-progress.message-tool-activity');
  assert.equal(steps.length, 1);
  return steps[0]!;
}

function singleAction(steps: HTMLDetailsElement): HTMLDetailsElement {
  const actions = steps.querySelectorAll<HTMLDetailsElement>('details.trace-tool');
  assert.equal(actions.length,1);
  return actions[0]!;
}

function openAction(steps: HTMLDetailsElement) {
  assert.equal(steps.open,true);
  const action = singleAction(steps);
  assert.equal(action.open,false);
  assert.equal(action.querySelector('.trace-tool-body'),null);
  const summary = action.querySelector<HTMLElement>(':scope > summary.trace-tool-header')!;
  summary.focus();
  summary.click();
  assert.equal(action.open,true);
}

test('only bare legacy tool envelopes leave the local answer and clipboard', async t => {
  const api = new FixtureApi();
  const copied: string[] = [];
  Object.assign(api, {copyText: (text: string) => copied.push(text)});
  const conversation = api.state.conversations[0]!;
  conversation.messages[0]!.text = wire;
  const example = '```xml\n' + wire + '\n```';
  const answer = conversation.messages[1]!;
  Object.assign(answer, {status: 'complete', text: 'Esempio `<tool_call>`\n\n' + example + '\n\n' + wire + '\nConclusione', thinking: 'Private reasoning'});
  const {root, app} = await setup(t, api);
  const reply = () => root.querySelector<HTMLElement>('[data-message-id="m2"]')!;
  const body = () => reply().querySelector<HTMLElement>('.message-body')!;
  assert.match(root.querySelector('[data-message-id="m1"] .message-body')!.textContent!, /<function=web_search>/);
  assert.equal(body().querySelector('pre code')?.textContent, wire);
  assert.equal(body().querySelector('p code')?.textContent, '<tool_call>');
  assert.equal(body().textContent!.match(/<function=web_search>/g)?.length, 1);
  assert.match(body().textContent!, /Conclusione/);
  assert.match(body().textContent!, /formato testuale/);
  assert.doesNotMatch(reply().textContent!, /Private reasoning|Sintesi del ragionamento|Attività degli strumenti/);
  reply().querySelector<HTMLButtonElement>('.chat-message-copy')!.click();
  assert.equal(copied[0]?.match(/<function=web_search>/g)?.length, 1);
  assert.match(copied[0]!, /Conclusione/);
  assert.doesNotMatch(copied[0]!, /formato testuale/);

  answer.webResearch = {provider: 'Bing', observedAt: now, sources: [
    {title: 'Current time', url: 'https://clock.example/', excerpt: ''},
  ]};
  await app.refresh();
  assert.equal(reply().querySelector('.message-web-sources'), null);
  answer.text = '<tool_call>Descrizione di esempio</tool_call>';
  await app.refresh();
  assert.equal(body().textContent, answer.text);
  assert.match(reply().querySelector('.message-web-sources')!.textContent!, /Current time/);
  answer.text = wire;
  answer.routeId = 'remote';
  await app.refresh();
  assert.match(body().textContent!, /<function=web_search>/);
});

test('the chat shows observed tool state and sources without claiming private reasoning', async t => {
  const api = new FixtureApi();
  api.state.webSearchProvider = 'Brave';
  const chat = runFixture('executing');
  chat.mode = 'chat';
  chat.tasks = [chat.tasks[0]!];
  chat.tasks[0]!.actions = [{title: 'web_search', kind: 'tool', status: 'running'}];
  api.state.runs.push(chat);
  const answer = api.state.conversations[0]!.messages[1]!;
  Object.assign(answer, {runId: chat.id, text: '', status: 'streaming'});
  const {root, dom, app} = await setup(t, api);
  const reply = () => root.querySelector<HTMLElement>('[data-message-id="m2"]')!;
  const tools = () => actionSteps(reply());
  assert.match(tools().querySelector('summary')!.textContent!, /Passaggi/);
  assert.equal(tools().querySelector('.trace-tool-title')?.textContent, 'Ricerca sul web');
  assert.equal(tools().querySelector('.trace-tool-header .pill')?.textContent, 'In corso');
  assert.equal(tools().querySelector('.trace-tool-preview')?.textContent, 'web_search');
  assert.equal(singleAction(tools()).open,false);
  assert.equal(tools().querySelector('.trace-tool-body'),null);
  assert.equal(reply().querySelector('.message-body'),null);
  assert.equal(tools().open, true);
  tools().querySelector('summary')!.focus();

  chat.tasks[0]!.actions![0]!.status = 'succeeded';
  chat.webQuery = 'city gardens';
  chat.webResearch = {provider: 'Brave', observedAt: now, query: 'city gardens', sources: [
    {title: 'Garden', url: 'https://garden.example/', excerpt: 'A garden'},
    {title: 'Invalid source', url: 'javascript:alert(1)', excerpt: ''},
    {title: 'Private address', url: 'https://username:secret@invalid.example/', excerpt: ''},
    {title: 'Loopback address', url: 'http://127.0.0.1/', excerpt: ''},
  ]};
  await app.refresh();
  assert.match(tools().textContent!, /Completato/);
  assert.equal(singleAction(tools()).open,false);
  assert.equal(tools().open, true);
  assert.equal(dom.window.document.activeElement, tools().querySelector('summary'));
  const sources = reply().querySelector<HTMLDetailsElement>('.message-web-sources')!;
  assert.equal(sources.open, false);
  assert.equal(sources.querySelector('summary .web-source-query'), null);
  assert.equal(sources.querySelector('summary + .web-source-query-box .web-source-query')?.textContent,'city gardens');
  assert.equal(sources.querySelector('summary .web-source-overview')?.textContent,'Risultati della ricerca web | 1 fonte | Brave');
  assert.match(sources.textContent!, /Risultati della ricerca web \| 1 fonte \|/);
  assert.equal(sources.querySelector('summary .web-source-provider')?.textContent, 'Brave');
  assert.equal(sources.querySelector('.web-source-query')?.textContent, 'city gardens');
  assert.equal(sources.querySelector('a')?.hostname, 'garden.example');
  assert.doesNotMatch(sources.textContent!, /Invalid source|Private address|Loopback address/);
  assert.equal(reply().querySelectorAll('.model-progress').length, 1);
  chat.webQuery = 'new topic';
  await app.refresh();
  assert.equal(reply().querySelector('.message-web-sources'), null);
});

test('native web search distinguishes a provider summary, cited pages and searches without links', async t => {
  const api = new FixtureApi();
  const answer = api.state.conversations[0]!.messages[1]!;
  const research = answer.webResearch = {
    provider:'Codex', observedAt:now, query:'published release', sources:[],
    summary:'Reported <img src=x> by the provider.'
  };
  const {root,app,setLanguage} = await setup(t,api);
  const panel = () => root.querySelector<HTMLDetailsElement>('[data-message-id="m2"] .message-web-sources')!;
  assert.equal(panel().querySelector('summary .web-source-provider')?.textContent,'Codex');
  assert.equal(panel().querySelector('time')?.dateTime,now);
  assert.equal(panel().querySelector('.web-source-query')?.textContent,research.query);
  assert.equal(panel().querySelector('.web-provider-summary p')?.textContent,research.summary);
  assert.equal(panel().querySelector('img, a, ol'),null);
  assert.match(panel().textContent!,/Il provider ha completato la ricerca senza restituire collegamenti/);
  setLanguage('en');
  assert.match(panel().textContent!,/Provider search summary/);

  answer.webResearch = {...research, provider:'Claude Code', sources:[{title:'Publisher',url:'https://publisher.example/',excerpt:'Quoted excerpt'}]};
  await app.refresh();
  assert.match(panel().querySelector('summary')!.textContent!,/Web search results \| 1 source \| Claude Code/);
  assert.equal(panel().querySelector('ol .web-source-excerpt')?.textContent,'Quoted excerpt');
  assert.equal(panel().querySelectorAll('a').length,1);
  answer.webResearch = {...research, provider:'Antigravity', summary:undefined};
  await app.refresh();
  assert.equal(panel().querySelector('.web-provider-summary, ol'),null);
  assert.match(panel().textContent!,/provider completed the search without returning links/i);
});

test('native and coordinator web results share formatted summaries and excerpts without promoting links to observed pages', async t => {
  const api = new FixtureApi();
  const answer = api.state.conversations[0]!.messages[1]!;
  const summary = [
    '## Network overview', '', 'A **public** service.', '', '### Settings', '',
    '| Name | Value |', '|---|---|', '| Chain ID | `4663` |',
    '| Docs | [Official](https://docs.example.org/start) |',
    '| Local | [Private](http://127.0.0.1/) |', '',
    '- **Status** online', '- [Admin](command:doSomething)', '',
    '> [Internal](https://dev.internal/) ![Logo](https://example.org/logo.png)',
    '', '~~~ts', 'const id = 4663;', '~~~',
  ].join('\n');
  const excerpt = 'See **section 2** of [the manual](https://manual.example.org/). [Private](https://user:pass@example.org/)';
  const {root,app} = await setup(t,api);
  for (const provider of ['Codex','Claude Code','Antigravity','DuckDuckGo','Brave','Bing','GitHub','Documentation'] as const) {
    answer.webResearch = {provider, observedAt:now, query:'network settings', summary,
      sources:[{title:'Reference', url:'https://example.org/guide', retrieval:'page', excerpt}]};
    await app.refresh();
    const panel = root.querySelector<HTMLDetailsElement>('[data-message-id="m2"] .message-web-sources')!;
    const report = panel.querySelector('.web-provider-summary')!;
    assert.equal(report.querySelector('h3')?.textContent,'Network overview',provider);
    assert.equal(report.querySelector('h4')?.textContent,'Settings');
    assert.equal(report.querySelector('p strong')?.textContent,'public');
    assert.equal(report.querySelector('table td code')?.textContent,'4663');
    assert.equal(report.querySelector('ul li strong')?.textContent,'Status');
    assert.equal(report.querySelector('pre code')?.textContent,'const id = 4663;');
    assert.equal(panel.querySelector('.web-source-excerpt strong')?.textContent,'section 2');
    assert.match(panel.querySelector('summary')!.textContent!,/Risultati della ricerca web \| 1 fonte \|/);
    assert.equal(panel.querySelectorAll('ol > li').length,1);
    assert.equal(panel.querySelector('img,iframe,script,svg[onload],object'),null);
    const links = [...panel.querySelectorAll('a')];
    assert.deepEqual(links.map(a=>a.href),['https://docs.example.org/start','https://example.org/guide','https://manual.example.org/']);
    assert.ok(links.every(a=>a.target==='_blank' && a.rel==='noopener noreferrer'));
    assert.doesNotMatch(panel.textContent!,/user:pass|command:doSomething|\*\*|\|---/);
    assert.equal(answer.webResearch.summary,summary);
  }
});

test('mission workspace changes appear before the answer, persist across updates and load only their own diff', async t => {
  const api = new FixtureApi();
  const run = runFixture('executing');
  const chat = api.state.conversations[0]!;
  chat.messages = [chat.messages[0]!];
  chat.messages[0]!.runId = run.id;
  const task = run.tasks[1]!;
  const write = {id:'write',taskId:task.id,kind:'write' as const,state:'succeeded' as const,label:'write_file',digest:'proof',startedAt:now,
    evidenceId:'proof',fileChanges:[{path:'src/work.ts',kind:'created' as const}]};
  run.operations = [write, ...Array.from({length:18}, (_, i) => ({
    ...write, id:'extra-' + i, evidenceId:'extra-proof-' + i, fileChanges:[{path:`src/file-${i}.ts`,kind:'created' as const}],
  }))];
  task.actions = [{title:'read_file',status:'succeeded',evidenceId:'other'}];
  task.timeline = [{id:'delegate',kind:'delegate',at:now,afterActions:0,model:'Helper',state:'completed'}];
  api.state.runs.push(run);
  const original = api.request.bind(api);
  let requests = 0, toolRequests = 0;
  api.request = async function<T>(method: string, path: string, body?: any): Promise<T> {
    if (path === '/api/evidence/proof') {
      requests++;
      return {id:'proof',runId:run.id,taskId:task.id,details:{execution:[
        {patch:{path:'different.ts',text:'foreign patch'}},
        {patch:{path:'src/work.ts',text:'--- /dev/null\n+++ b/src/work.ts\n@@ -0,0 +1 @@\n+hello\n'}},
      ]}} as T;
    }
    if (path === '/api/evidence/other') {
      toolRequests++;
      if (toolRequests === 1) return {id:'other',runId:'other-run',taskId:task.id,output:'foreign output'} as T;
      if (toolRequests === 2) return {id:'other',runId:run.id,taskId:run.tasks[0]!.id,output:'foreign output'} as T;
      return {id:'other',runId:run.id,taskId:task.id,output:'Recorded output'} as T;
    }
    return original<T>(method,path,body);
  };
  const {root,app,flush} = await setup(t,api);
  const panel = () => root.querySelector<HTMLElement>('.mission-turn-activity')!;
  const file = () => panel().querySelector<HTMLDetailsElement>('.turn-file-diff')!;
  const changes = () => panel().querySelector<HTMLDetailsElement>('details.turn-files')!;
  assert.equal(changes().open,false);
  changes().querySelector('summary')!.click();
  assert.equal(changes().querySelectorAll(':scope > details.turn-file-diff').length,19);
  assert.equal(changes().querySelector('details[open]'),null);
  assert.equal(changes().querySelector('.turn-file-count')?.textContent,'19');
  assert.equal(changes().querySelector('summary')?.textContent,'File interessati | 19');
  assert.ok(changes().lastElementChild!.matches('button.turn-collapse'));
  assert.match(changes().lastElementChild!.previousElementSibling!.textContent!,/src\/file-17.tsCreato/);
  assert.match(file().textContent!,/src\/work.tsCreato/);
  assert.equal(requests,0);
  file().open = true;
  await new Promise(resolve => setTimeout(resolve,30));
  assert.equal(file().querySelector('.trace-line.add code')?.textContent,'+hello');
  assert.doesNotMatch(panel().textContent!,/foreign patch/);
  run.phase = 'Verifica';
  chat.messages.push({id:'m3',role:'assistant',runId:run.id,text:'Pronto',createdAt:now,status:'complete'});
  await app.refresh();
  await new Promise(resolve => setTimeout(resolve,30));
  assert.equal(root.querySelectorAll('.mission-turn-activity').length,1);
  assert.equal(panel().nextElementSibling,root.querySelector('[data-message-id="m3"]'));
  assert.equal(file().open,true);
  assert.equal(requests,1);
  const steps = actionSteps(panel());
  assert.equal(steps.open,false);
  assert.equal(toolRequests,0);
  assert.ok(steps.querySelector('summary')!.textContent!.includes(task.label));
  assert.match(steps.querySelector('[data-step="1"] .trace-event')!.textContent!,/Delega.*Helper/);
  assert.ok(steps.querySelector('[data-step="2"] .trace-tool'));
  steps.querySelector('summary')!.click();
  await flush();
  assert.equal(toolRequests,0);
  openAction(steps);
  for (const attempt of [1,2]) {
    await flush();
    assert.equal(toolRequests,attempt);
    assert.match(steps.textContent!, /Ricevuta non disponibile/);
    assert.doesNotMatch(steps.textContent!, /foreign output/);
    steps.querySelector<HTMLButtonElement>('.trace-load')!.click();
  }
  await flush();
  assert.equal(steps.querySelector('.trace-output')?.textContent,'Recorded output');
  assert.equal(steps.querySelector('.trace-load'),null);
  assert.equal(requests,1);
  assert.equal(changes().open,true);
  run.status = 'succeeded';
  await app.refresh();
  assert.equal(changes().open,false);
  assert.equal(file().open,false);
  assert.equal(panel().querySelector('details[open]'),null);
  assert.equal(requests,1);
});

test('older chat turns retain saved terminal receipts when the run is outside the current history page', async t => {
  const api = new FixtureApi();
  const copied: string[] = [];
  Object.assign(api, {copyText: (text: string) => copied.push(text)});
  const reply = api.state.conversations[0]!.messages[1]!;
  Object.assign(reply,{runId:'older',actions:[{title:'pwd',kind:'command',status:'succeeded',
    terminal:{command:'pwd',cwd:'/workspace',output:'/workspace\n',outputTruncated:false,exitCode:0}}]});
  const {root,flush} = await setup(t,api);
  const message = root.querySelector('[data-message-id="m2"]')!;
  const saved = actionSteps(message);
  assert.equal(saved.open,false);
  saved.querySelector('summary')!.click();
  assert.equal(saved.querySelector('.trace-tool-preview')?.textContent,'pwd');
  openAction(saved);
  await flush();
  assert.equal(saved.querySelector('.trace-shell')?.textContent,'pwd');
  assert.equal(saved.querySelector('.trace-output')?.textContent,'/workspace\n');
  saved.querySelector<HTMLButtonElement>('.trace-copy-command')!.click();
  saved.querySelector<HTMLButtonElement>('.trace-copy-output')!.click();
  assert.deepEqual(copied,['pwd','/workspace\n']);
  assert.match(saved.textContent!,/exit 0/);
  assert.doesNotMatch(saved.textContent!,/Codex CLI/);
  assert.equal(message.querySelector('[data-trace-key="execution"]'),null);
});

test('dependency diagnostics live in the expanded terminal detail without changing command output', async t => {
  const api = new FixtureApi();
  const reply=api.state.conversations[0]!.messages[1]!;
  Object.assign(reply,{runId:'older',actions:[{title:'build',kind:'command',status:'failed',
    terminal:{command:'pnpm run build',cwd:'/workspace',output:'tsc failed',outputTruncated:false,exitCode:2,
      dependencyLinks:{readOnly:123,masked:2}}}]});
  const {root,flush}=await setup(t,api);
  const saved=actionSteps(root.querySelector('[data-message-id="m2"]')!);
  saved.querySelector('summary')!.click();
  assert.doesNotMatch(saved.textContent!,/Collegamenti protetti/);
  openAction(saved);await flush();
  assert.match(saved.textContent!,/sola lettura · 123/);
  assert.match(saved.textContent!,/Collegamenti protetti · 2/);
  assert.equal(saved.querySelector('.trace-output')?.textContent,'tsc failed');
});

test('twenty archived actions expand independently and only the selected receipts are fetched', async t => {
  const api = new FixtureApi();
  const reply = api.state.conversations[0]!.messages[1]!;
  reply.runId = 'older';
  reply.actions = Array.from({length:20},(_,i) => ({
    title:'read_file',status:'succeeded',evidenceId:'read-' + i,invocation:'read_file(path="file-' + i + '.ts")',
  }));
  const request = api.request.bind(api);
  const reads: string[] = [];
  api.request = async function<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (!path.startsWith('/api/evidence/')) return request<T>(method,path,body);
    const id = path.split('/').at(-1)!;
    reads.push(id);
    return {id,runId:reply.runId,output:'Result for ' + id} as T;
  };
  const {root,app,flush} = await setup(t,api);
  const steps = () => actionSteps(root);
  const actions = () => steps().querySelectorAll<HTMLDetailsElement>('details.trace-tool');
  const toggle = async (index: number) => {
    actions()[index]!.querySelector('summary')!.click();
    await flush();
  };
  steps().querySelector('summary')!.click();
  await flush();
  assert.deepEqual(reads,[]);
  assert.equal(actions().length,20);
  assert.equal(steps().querySelector('.trace-tool[open], .trace-tool-body, .trace-output, .trace-copy-command'),null);
  assert.deepEqual(Array.from(actions(),row => row.querySelector('.trace-tool-preview')?.textContent),
    reply.actions.map(action=>action.invocation));
  await toggle(19);
  await toggle(2);
  assert.deepEqual(reads,['read-19','read-2']);
  assert.equal(steps().querySelectorAll('.trace-tool[open]').length,2);
  assert.equal(actions()[2]!.querySelector('.trace-output')?.textContent,'Result for read-2');
  assert.equal(actions()[19]!.querySelector('.trace-output')?.textContent,'Result for read-19');
  await toggle(2);
  reply.text += ' Updated.';
  await app.refresh();
  await flush();
  assert.equal(steps().querySelectorAll('.trace-tool[open]').length,1);
  assert.equal(actions()[19]!.open,true);
  assert.equal(actions()[2]!.open,false);
  await toggle(19);
  await toggle(19);
  assert.equal(actions()[19]!.querySelector('.trace-output')?.textContent,'Result for read-19');
  assert.deepEqual(reads,['read-19','read-2']);
});

test('a pending receipt survives an unrelated update and cannot replace a different action', async t => {
  const api = new FixtureApi();
  const reply = api.state.conversations[0]!.messages[1]!;
  reply.runId = 'older';
  reply.actions = [{title:'read_file',status:'succeeded',evidenceId:'first'}];
  const request = api.request.bind(api);
  const first = Promise.withResolvers<string>();
  const reads: string[] = [];
  api.request = async function<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (!path.startsWith('/api/evidence/')) return request<T>(method,path,body);
    const id = path.split('/').at(-1)!;
    reads.push(id);
    return {id,runId:reply.runId,output:id === 'first' ? await first.promise : 'New output'} as T;
  };
  const {root,app,flush} = await setup(t,api);
  actionSteps(root).querySelector('summary')!.click();
  await flush();
  assert.deepEqual(reads,[]);
  openAction(actionSteps(root));
  await flush();
  assert.deepEqual(reads,['first']);
  reply.text += ' Updated.';
  await app.refresh();
  await flush();
  assert.deepEqual(reads,['first']);
  assert.equal(singleAction(actionSteps(root)).open,true);
  reply.actions[0]!.evidenceId = 'second';
  await app.refresh();
  await flush();
  assert.deepEqual(reads,['first']);
  openAction(actionSteps(root));
  await flush();
  first.resolve('Late output');
  await flush();
  assert.deepEqual(reads,['first','second']);
  assert.equal(actionSteps(root).querySelector('.trace-output')?.textContent,'New output');
  assert.doesNotMatch(actionSteps(root).textContent!,/Late output/);
});

test('archived mission activity loads on demand for the matching owner, project and conversation', async t => {
  const api = new FixtureApi();
  const chat = api.state.conversations[0]!, run = runFixture('succeeded');
  run.id = 'archived';
  for (const message of chat.messages) message.runId = run.id;
  run.operations = [{id:'cmd',kind:'command',taskId:run.tasks[0]!.id,startedAt:now,label:'format',digest:'format',state:'succeeded',
    evidenceId:'command-proof', fileChanges:[{path:'src/renamed.ts',kind:'deleted'}]}];
  let requested = 0;
  let wrongOwner = true;
  const original = api.request.bind(api);
  api.request = async function<T>(method: string,path: string,body?: any): Promise<T> {
    if (path === '/api/runs/archived') {
      requested++;
      return {...run,ownerId:wrongOwner?'other':chat.ownerId} as T;
    }
    return original<T>(method,path,body);
  };
  const {root,app} = await setup(t,api);
  const load = () => root.querySelector<HTMLButtonElement>('.load-turn-activity');
  assert.equal(requested,0);
  assert.equal(root.querySelectorAll('.load-turn-activity').length,1);
  load()!.click();
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(root.querySelector('.mission-turn-activity'),null);
  wrongOwner = false;
  load()!.click();
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(load(),null);
  assert.match(root.querySelector('.turn-file-diff')!.textContent!,/src\/renamed.tsEliminato/);
  await app.refresh();
  assert.equal(requested,2);
  assert.match(root.querySelector('.mission-turn-activity')!.textContent!,/src\/renamed.ts/);
});

test('providers without a public summary disclose only measured reasoning activity', async t => {
  const api = new FixtureApi();
  const chat = api.state.conversations[0]!;
  Object.assign(chat.messages[1]!,{thinking:'private',thinkingMs:1250});
  const {root} = await setup(t,api);
  const reply = root.querySelector('[data-message-id="m2"]')!;
  assert.equal(reply.querySelector('.model-progress'),null);
  const metrics = reply.querySelector<HTMLElement>('.measure-details')!;
  assert.equal(metrics.hidden,true);
  reply.querySelector<HTMLButtonElement>('.message-measure-toggle')!.click();
  assert.equal(metrics.hidden,false);
  assert.match(metrics.textContent!,/1,25 s/);
  assert.doesNotMatch(reply.textContent!,/private|Sintesi del ragionamento/);
});

for (const native of [false, true]) test('editor replies retain the recorded path and identify only the matching PC in ' + (native ? 'VS Code' : 'Web'), async t => {
  const api = new FixtureApi();
  api.native = native;
  const project = api.state.projects[0]!;
  delete project.targetId;
  delete project.workspace;
  const device = 'a'.repeat(64), path = 'C:\\Users\\Ada\\Source\\Repos';
  project.editorFolder = {host:'DESKTOP-WORK',path:'C:\\Users\\Ada',deviceRoot:true,device};
  const run = runFixture('succeeded');
  run.mode = 'chat';
  run.tasks = [run.tasks[0]!];
  run.spec = {capturedAt:now, targetId:'editor:' + project.id,
    editorWorkspace:{machineIdentity:'machine-sha256:' + device,windowRoot:true,path,directoryIdentity:'d'.repeat(64)},
    routes:project.routes,verifyRecipeIds:[]};
  run.tasks[0]!.actions = [{title:'run_command',status:'succeeded',evidenceId:'pc-command'}];
  const request = api.request.bind(api);
  let reads = 0;
  api.request = async function<T>(method: string, url: string, body?: unknown): Promise<T> {
    if (url === '/api/evidence/pc-command') {
      reads++;
      return {id:'pc-command',runId:run.id,taskId:run.tasks[0]!.id,
        details:{execution:[{targetId:run.spec!.targetId,terminal:{command:'pwd',cwd:path,exitCode:0,output:path,outputTruncated:false}}]}} as T;
    }
    return request<T>(method,url,body);
  };
  api.state.runs.push(run);
  Object.assign(api.state.conversations[0]!.messages[1]!,{runId:run.id,status:'complete'});
  const {root,app,setLanguage,flush} = await setup(t, api);
  const checkLocation = async (label: string) => {
    const workspace = label + ' · ' + path;
    assert.equal(root.querySelector('[data-message-id="m2"] .turn-workspace')?.textContent,workspace);
    await flush();
    const steps = actionSteps(root);
    assert.equal(steps.open,true);
    assert.equal(singleAction(steps).open,true);
    assert.equal(steps.querySelector('.trace-tool-preview')?.textContent,'pwd');
    assert.equal(steps.querySelector('.trace-command-meta')?.textContent,workspace + ' · exit 0');
    assert.equal(steps.querySelector('.trace-shell')?.textContent,'pwd');
    assert.equal(steps.querySelector('.trace-output')?.textContent,path);
  };
  assert.equal(actionSteps(root).open,false);
  assert.equal(reads,0);
  actionSteps(root).querySelector('summary')!.click();
  await flush();
  assert.equal(reads,0);
  openAction(actionSteps(root));
  await checkLocation('Questo PC · DESKTOP-WORK');
  assert.equal(reads,1);
  assert.equal(actionSteps(root).querySelector('.trace-command-label')?.textContent,'Comando');
  setLanguage('en');
  await checkLocation('This PC · DESKTOP-WORK');
  assert.equal(actionSteps(root).querySelector('.trace-command-label')?.textContent,'Command');
  assert.match(actionSteps(root).querySelector('summary')!.textContent!,/Steps/);
  project.editorFolder = {...project.editorFolder,device:'b'.repeat(64),host:'LAPTOP'};
  await app.refresh();
  openAction(actionSteps(root));
  await checkLocation('VS Code');
});

for (const native of [false, true]) test(`workspace replies separate prose from operational state in ${native ? 'VS Code' : 'Web'}`, async t => {
  const api = new FixtureApi();
  api.native = native;
  const run = runFixture('succeeded');
  run.mode = 'chat';
  run.tasks = [run.tasks[0]!];
  run.spec = {capturedAt:now, targetId:'coordinator', resource:{machineId:'original',path:'/home/operator/original'},
    routes:{primary:'qwen',reviewer:'remote'},verifyRecipeIds:[]};
  api.state.runs.push(run);
  const transcript = api.state.conversations[0]!.messages;
  transcript[0]!.attachmentIds = ['doc1'];
  const answer = transcript[1]!;
  Object.assign(answer, {runId:run.id,status:'complete',text:'Fatto! Ho letto e modificato tutti i file.'});
  const requestApi = api.request.bind(api);
  let reads = 0;
  api.request = async function<T>(method: string,path: string,body?: unknown): Promise<T> {
    if (path === '/api/evidence/same-proof') {
      reads++;
      return {id:'same-proof',runId:run.id,taskId:run.tasks[0]!.id,output:'File contents'} as T;
    }
    return requestApi<T>(method,path,body);
  };
  const {root,app,setLanguage,flush} = await setup(t, api);
  const reply = () => root.querySelector<HTMLElement>('[data-message-id="m2"]')!;
  const summary = () => reply().querySelector<HTMLElement>('.message-operation-summary')!;
  const panel = () => reply().querySelector<HTMLElement>('.message-evidence.message-activity-panel')!;
  const request = root.querySelector<HTMLElement>('[data-message-id="m1"]')!;
  assert.equal(request.querySelector('.message-identity')?.lastElementChild?.textContent,'Richiesta');
  assert.ok(request.querySelector('.message-header-actions time'));
  assert.match(request.querySelector('.message-body.message-content.message-section')!.textContent!,/contesto da mantenere/);
  assert.equal(request.querySelector('.message-attachments.message-section button')?.textContent?.trim(),'Metodo.md');
  assert.equal(request.querySelector('.message-activity-panel'),null);
  assert.equal(summary().dataset.state,'empty');
  assert.match(summary().textContent!,/Nessuno strumento eseguito/);
  assert.equal(summary().closest('.message-activity-panel'),panel());
  assert.equal(reply().querySelector('.message-body.message-content.message-section')!.previousElementSibling,panel());
  assert.equal(summary().querySelector('button'),null);
  assert.match(reply().querySelector('.turn-workspace')!.textContent!,/original/);
  assert.equal(reply().querySelectorAll('.turn-workspace').length,1);
  assert.doesNotMatch(summary().textContent!,/Fatto|modificato/);

  run.status = 'failed'; answer.status = 'error';
  run.tasks[0]!.error = 'WORKSPACE_ACTION_NOT_PERFORMED';
  await app.refresh();
  assert.equal(summary().dataset.state,'warning');
  assert.match(summary().textContent!,/Turno non riuscito.*Nessuno strumento eseguito/);
  assert.doesNotMatch(summary().textContent!,/azione riuscita/);
  assert.equal(summary().closest('.message-activity-panel'),panel());
  assert.ok(panel().querySelector('.chat-failure'));
  run.status = 'succeeded'; answer.status = 'complete';
  delete run.tasks[0]!.error;

  const invocation = 'read_file({"path":"src/main.ts"})';
  run.tasks[0]!.actions = [{title:'read_file',kind:'tool',status:'succeeded',evidenceId:'same-proof',invocation}];
  run.operations = [{id:'operation',taskId:run.tasks[0]!.id,kind:'write',state:'succeeded',label:'write_file',
    digest:'proof',startedAt:now,evidenceId:'same-proof'}];
  api.state.projects[0]!.workspace = 'changed-after-turn';
  await app.refresh();
  assert.match(summary().textContent!,/1 azione riuscita/);
  assert.doesNotMatch(summary().textContent!,/2 azioni/);
  assert.match(reply().querySelector('.turn-workspace')!.textContent!,/\/home\/operator\/original/);
  const details = actionSteps(panel());
  assert.equal(details.nextElementSibling,summary());
  assert.ok(details.matches('.message-section'));
  assert.ok(summary().matches('.message-section'));
  assert.equal(summary().parentElement,panel());
  assert.equal(panel().lastElementChild,summary());
  assert.ok(summary().querySelector('.activity-successes .icon[data-icon=check]'));
  assert.equal(summary().closest('.message-activity-panel'),panel());
  assert.equal(summary().querySelector('.operation-summary-details'),null);
  assert.equal(panel().querySelector('[data-trace-key="execution"]'),null);
  assert.equal(reads,0);
  const disclosure = details.querySelector('summary')!;
  disclosure.focus();
  disclosure.click();
  assert.equal(details.open,true);
  assert.equal(root.ownerDocument.activeElement,disclosure);
  await flush();
  assert.equal(reads,0);
  assert.equal(details.querySelector('.trace-tool-preview')?.textContent,invocation);
  openAction(details);
  await flush();
  assert.equal(reads,1);
  assert.equal(details.querySelector('.trace-shell')?.textContent,invocation);
  assert.equal(details.querySelector('.trace-output')?.textContent,'File contents');

  run.status = 'failed'; answer.status = 'error';
  await app.refresh();
  assert.equal(summary().dataset.state,'warning');
  assert.match(summary().textContent!,/Turno non riuscito.*1 azione riuscita/);
  assert.doesNotMatch(summary().textContent!,/Nessuno strumento/);
  assert.equal(summary().closest('.message-activity-panel'),panel());
  assert.equal(reply().querySelectorAll('.message-activity-panel').length,1);
  assert.ok(panel().querySelector('.chat-failure'));
  assert.equal(actionSteps(panel()).open,true);
  assert.equal(singleAction(actionSteps(panel())).open,true);
  assert.equal(root.ownerDocument.activeElement,actionSteps(panel()).querySelector('.trace-tool-header'));
  await flush();
  assert.equal(actionSteps(panel()).querySelector('.trace-output')?.textContent,'File contents');
  assert.equal(reads,1);

  run.tasks[0]!.actions![0]!.status = 'denied';
  run.operations[0]!.state = 'uncertain';
  await app.refresh();
  assert.equal(summary().dataset.state,'uncertain');
  assert.match(summary().textContent!,/Esito incerto.*Turno non riuscito.*Proposta rifiutata/);
  assert.doesNotMatch(summary().textContent!,/Nessuno strumento|azione riuscita/);
  setLanguage('en');
  assert.match(summary().textContent!,/Uncertain outcome.*Proposal denied/);
});

test('activity summary distinguishes pending approval, rejected arguments and unavailable history', async t => {
  const api = new FixtureApi();
  const run = runFixture('executing');
  run.mode = 'chat'; run.tasks = [run.tasks[0]!];
  run.tasks[0]!.actions = [{title:'write_file',kind:'tool',status:'running'}];
  run.operations = [{id:'operation',taskId:run.tasks[0]!.id,kind:'write',state:'awaiting_approval',label:'write_file',digest:'proof',startedAt:now}];
  api.state.runs.push(run);
  api.state.approvals.push({id:'turn-approval',ownerId:'u1',projectId:'p1',runId:run.id,taskId:run.tasks[0]!.id,
    kind:'write',title:'Salva file',detail:'Scrive il file di prova',status:'pending',createdAt:now,expiresAt:'2027-01-01T10:00:00Z'});
  const answer = api.state.conversations[0]!.messages[1]!;
  Object.assign(answer,{runId:run.id,status:'streaming',text:'Fatto!'});
  const {root,app} = await setup(t,api);
  const summary = () => root.querySelector<HTMLElement>('[data-message-id="m2"] .message-operation-summary')!;
  assert.match(summary().textContent!,/In attesa di approvazione/);
  assert.doesNotMatch(summary().textContent!,/Nessuno strumento|azione riuscita|Azione in corso/);
  const decision = root.querySelector<HTMLElement>('#inline-approvals [data-approval-id="turn-approval"]')!;
  assert.equal(decision.closest('.message-evidence'),null);
  assert.deepEqual([...decision.querySelectorAll('button:not(:disabled)')].map(button=>button.textContent?.trim()),['Nega','Approva']);
  api.state.approvals = [];
  run.operations = [];
  run.status = 'failed'; answer.status = 'error';
  run.tasks[0]!.actions = [{title:'write_file',kind:'tool',status:'failed',evidenceId:'rejected'}];
  api.state.evidence.push({id:'rejected',runId:run.id,taskId:run.tasks[0]!.id,kind:'tool',title:'write_file',ok:false,
    output:'Invalid arguments',createdAt:now,details:{actionRejected:true}});
  await app.refresh();
  assert.match(summary().textContent!,/Chiamata rifiutata/);
  assert.doesNotMatch(summary().textContent!,/azione riuscita|Nessuno strumento/);
  api.state.runs = []; api.state.evidence = [];
  answer.status = 'complete';
  await app.refresh();
  assert.equal(summary().dataset.state,'unavailable');
  assert.match(summary().textContent!,/Attività del turno non caricata/);
  assert.equal(root.querySelectorAll('.load-turn-activity').length,1);
});

test('operational summary counts prefetched research once and excludes a stale search from the current turn', async t => {
  const api = new FixtureApi(), run = runFixture('succeeded');
  run.mode = 'chat'; run.tasks = [run.tasks[0]!];
  run.webQuery = 'public release';
  run.webResearch = {provider:'Brave',query:run.webQuery,evidenceId:'search-receipt',observedAt:now,
    sources:[{title:'Published release',url:'https://example.com/release',excerpt:'Public release'}]};
  api.state.runs.push(run);
  const message = api.state.conversations[0]!.messages[1]!;
  Object.assign(message,{runId:run.id,status:'complete',text:'Research returned.',webResearch:run.webResearch});
  const {root,app} = await setup(t,api);
  const reply = () => root.querySelector<HTMLElement>('[data-message-id="m2"]')!;
  const summary = () => reply().querySelector<HTMLElement>('.message-operation-summary')!;
  assert.match(summary().textContent!,/1 azione riuscita/);
  assert.equal(summary().querySelector('.operation-summary-details'),null);
  const sources = reply().querySelector<HTMLDetailsElement>('.message-web-sources')!;
  const section = sources.closest('.message-section');
  assert.ok(section?.parentElement?.classList.contains('message-evidence'));
  assert.notEqual(section,summary().closest('.message-section'));
  sources.querySelector('summary')!.click();
  assert.equal(sources.open,true);
  run.tasks[0]!.actions = [{title:'search_web',kind:'tool',status:'succeeded',evidenceId:'search-receipt'}];
  await app.refresh();
  assert.match(summary().textContent!,/1 azione riuscita/);
  assert.doesNotMatch(summary().textContent!,/2 azioni/);
  run.tasks[0]!.actions = []; run.webQuery = 'another release';
  run.status = 'executing'; run.phase = 'Ricerca sul web'; message.status = 'streaming';
  await app.refresh();
  assert.match(summary().textContent!,/Azione in corso/);
  assert.doesNotMatch(summary().textContent!,/azione riuscita|Nessuno strumento/);
  run.tasks[0]!.actions = [{title:'search_web',kind:'tool',status:'cancelled'}];
  run.status = 'cancelled'; message.status = 'cancelled';
  await app.refresh();
  assert.match(summary().textContent!,/Azione annullata/);
  assert.doesNotMatch(summary().textContent!,/Azione in corso|Attività senza ricevuta/);
});

for (const native of [false,true]) test(`${native?'VS Code':'Web'} waits for the selected diff range before sending the draft`, async t => {
  const api=new FixtureApi(), run=runFixture('succeeded'), chat=api.state.conversations[0]!;
  api.native=native;
  const gate=Promise.withResolvers<void>();
  run.mode='chat';
  for (const msg of chat.messages) msg.runId=run.id;
  const task=run.tasks[0]!;
  run.operations=[{id:'change',taskId:task.id,kind:'write',state:'succeeded',label:'write_file',digest:'digest',startedAt:now,
    evidenceId:'proof-quote',fileChanges:[{path:'part.ts',kind:'modified'}]}];
  api.state.runs.push(run);
  const original=api.request.bind(api);
  let request:unknown;
  api.request=async function<T>(method:string,path:string,body?:unknown):Promise<T> {
    if (path==='/api/evidence/proof-quote') return {id:'proof-quote',runId:run.id,taskId:task.id,details:{execution:[
      {patch:{path:'part.ts',text:'--- a/part.ts\n+++ b/part.ts\n@@ -1 +1,2 @@\n-old\n+one\n+two\n'}}
    ]}} as T;
    if (method==='POST' && path===`/api/conversations/${chat.id}/diff-selection`) {
      request=body;
      await gate.promise;
      return {id:'quote',name:'part.ts · 1–2.diff',projectId:chat.projectId,ownerId:chat.ownerId,kind:'attachment',attachmentScope:'chat',conversationId:chat.id} as T;
    }
    return original<T>(method,path,body);
  };
  const {root,dom,flush}=await setup(t,api);
  const file=root.querySelector<HTMLDetailsElement>('.turn-file-diff')!;
  root.querySelector<HTMLElement>('.turn-files > summary')!.click();
  file.open=true; await new Promise(resolve=>setTimeout(resolve,30));
  const buttons=file.querySelectorAll<HTMLButtonElement>('.trace-line.add button');
  const ask=file.querySelector<HTMLButtonElement>('.trace-diff-quote button')!;
  assert.ok(ask.disabled);
  assert.ok(ask.hidden);
  buttons[0]!.click(); buttons[1]!.dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true,shiftKey:true}));
  assert.equal(file.querySelectorAll('.diff-selected').length,2);
  assert.equal(ask.hidden,false);
  assert.equal(ask.disabled,false);
  const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.value='Spiegami la selezione'; input.dispatchEvent(new dom.window.Event('input'));
  const send=root.querySelector<HTMLButtonElement>('#send')!;
  assert.equal(send.disabled,false);
  ask.click(); await flush();
  assert.deepEqual(request,{evidenceId:'proof-quote',path:'part.ts',first:4,last:5});
  assert.equal(send.disabled,true);
  const submit=()=>root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
  const sent=()=>api.calls.find(call=>call.path===`/api/conversations/${chat.id}/messages`);
  submit(); await flush(); assert.equal(sent(),undefined);
  gate.resolve(); await flush();
  assert.match(root.querySelector('#attachments-preview')!.textContent!,/part\.ts · 1–2.diff/u);
  assert.equal(root.ownerDocument.activeElement,root.querySelector('#message-input'));
  assert.equal(send.disabled,false);
  submit(); await flush(); assert.deepEqual(sent()?.body.attachmentIds,['quote']);
});

test('completed turns filter failed attempts without renumbering or losing receipts', async t => {
  const api = new FixtureApi(), run = runFixture('succeeded'), task = run.tasks[0]!;
  run.mode = 'chat';
  run.tasks = [task];
  task.actions = Array.from({length:121},(_,i) => ({
    id:'op'+i, title:'run_command', kind:'command', evidenceId:'proof'+i,
    status: (i+1)%8 === 0 ? 'failed' : 'succeeded',
    terminal:{command:'check '+i,exitCode:(i+1)%8 === 0 ? 1 : 0,output:'receipt '+i,outputTruncated:false}
  }));
  run.operations = task.actions.map((action,i)=>({
    id:action.id!,taskId:task.id,kind:'command',state:action.status==='failed'?'failed':'succeeded',
    label:'run_command',digest:i.toString(16).padStart(64,'0'),startedAt:now,evidenceId:action.evidenceId
  }));
  api.state.runs.push(run);
  const answer = api.state.conversations[0]!.messages[1]!;
  Object.assign(answer,{runId:run.id,status:'complete',text:'Fatto.'});
  const {root,app,flush} = await setup(t,api);
  const section = () => root.querySelector<HTMLElement>('[data-message-id=m2] .message-operation-summary')!;
  const filter = () => section().querySelector<HTMLButtonElement>('.activity-failures')!;
  const steps = () => actionSteps(root);
  const visible = () => [...steps().querySelectorAll<HTMLLIElement>('.progress-item:not([hidden])')];
  assert.equal(section().dataset.tone,'warning');
  assert.match(section().textContent!,/Turno completato.*106 azioni riuscite.*15 tentativi falliti/);
  assert.equal(steps().open,false);
  filter().click();
  assert.equal(steps().open,true);
  assert.deepEqual(visible().map(step=>step.value),Array.from({length:15},(_,i)=>8*(i+1)));
  assert.equal(visible()[0]!.querySelector('.pill')?.textContent,'Fallito definitivamente');
  visible()[0]!.querySelector('summary')!.click();
  await flush();
  assert.match(visible()[0]!.textContent!,/receipt 7/);
  filter().focus();
  answer.text='Scritto e verificato.';
  await app.refresh();
  assert.equal(root.ownerDocument.activeElement,filter());
  assert.equal(filter().getAttribute('aria-pressed'),'true');
  assert.equal(visible().length,15);
  filter().click();
  assert.equal(visible().length,121);
  assert.equal(visible()[7]!.querySelector('details')!.open,true);
  filter().click();
  steps().open=false;
  await flush();
  assert.equal(filter().getAttribute('aria-pressed'),'false');
  answer.actions=task.actions;
  api.state.runs=[];
  await app.refresh();
  assert.match(section().textContent!,/Turno completato.*106 azioni riuscite.*15 tentativi falliti/);
  assert.equal(steps().open,false);
});

test('only verified repeats recover a failed step and a later edit remains distinct', async t => {
  const api = new FixtureApi(), run = runFixture('executing'), task = run.tasks[0]!;
  run.mode = 'chat';
  run.tasks=[task];
  task.actions = [
    {kind:'status',title:'progress'},
    {id:'first',title:'apply_patch',invocation:'apply_patch(path="game.ts", …)',status:'failed',evidenceId:'a'},
    {id:'second',title:'apply_patch',invocation:'apply_patch(path="game.ts", …)',status:'succeeded',evidenceId:'b'},
  ];
  const first = {id:'first',taskId:task.id,kind:'write' as const,state:'failed' as const,label:'apply_patch',
    digest:'a'.repeat(64),startedAt:now,evidenceId:'a'};
  run.operations=[first,{...first,id:'second',digest:'b'.repeat(64),state:'succeeded',evidenceId:'b',
    fileChanges:[{path:'game.ts',kind:'modified'}]}];
  api.state.runs.push(run);
  const answer = api.state.conversations[0]!.messages[1]!;
  Object.assign(answer,{runId:run.id,status:'streaming',text:''});
  const {root,app,flush} = await setup(t,api);
  const heading = () => root.querySelector<HTMLElement>('[data-message-id=m2] .message-operation-summary')!;
  const filter = () => heading().querySelector<HTMLButtonElement>('.activity-failures')!;
  const reference = () => root.querySelector<HTMLButtonElement>('.attempt-reference')!;
  assert.equal(heading().dataset.tone,'active');
  assert.doesNotMatch(heading().textContent!,/Turno completato/);
  assert.equal(reference().textContent?.trim(),'File aggiornato al passaggio 2');
  assert.equal(root.querySelector('[data-step="1"] .pill')?.textContent,'Tentativo fallito');
  filter().click();
  assert.ok(root.querySelector('[data-step="2"][hidden]'));
  reference().click();
  await flush();
  assert.equal(filter().getAttribute('aria-pressed'),'false');
  assert.equal(root.querySelector<HTMLDetailsElement>('[data-step="2"] details')!.open,true);
  run.operations[1]!.digest=first.digest;
  run.operations[1]!.state='running';
  Object.assign(task.actions[2]!,{status:'running',evidenceId:undefined});
  await app.refresh();
  assert.equal(root.querySelector('[data-step="1"] .pill')?.textContent,'Fallito, ma ritento');
  assert.equal(reference().textContent?.trim(),'Nuovo tentativo al passaggio 2');
  run.operations[1]!.state='succeeded';
  Object.assign(task.actions[2]!,{status:'succeeded',evidenceId:'b'});
  run.status='succeeded';
  Object.assign(answer,{status:'complete',text:'Completato.'});
  await app.refresh();
  assert.equal(heading().dataset.tone,'success');
  assert.match(heading().textContent!,/Turno completato.*1 tentativo fallito \| 1 recuperato/);
  assert.equal(reference().textContent?.trim(),'Recuperato al passaggio 2');
  assert.equal(root.querySelector('[data-step="1"] .pill')?.textContent,'Recuperato');
  assert.equal(actionSteps(root).open,false);
  run.operations[1]!.taskId='not-the-same-task';
  await app.refresh();
  assert.equal(reference(),null);
  assert.equal(heading().dataset.tone,'warning');
  run.status='failed';answer.status='error';
  await app.refresh();
  assert.equal(heading().dataset.tone,'danger');
  assert.match(heading().textContent!,/Turno non riuscito/);
});

test('read retries require matching coordinator arguments, tool and workspace', async t => {
  const api = new FixtureApi(), run = runFixture('succeeded'), task = run.tasks[0]!;
  run.mode='chat';
  run.tasks=[task];
  task.actions = ['a','b','c','d','e'].map((id,i)=>({
    id,title:'read_file',status:i===0?'failed':'succeeded',evidenceId:id,kind:'tool'
  }));
  api.state.runs.push(run);
  for (const [i,id] of ['a','b','c','d','e'].entries()) {
    api.state.evidence.push({id,runId:run.id,taskId:task.id,kind:'tool',title:'read_file',ok:i!==0,
      output:'',createdAt:now,details:{action:{taskId:task.id,runId:run.id,ownerId:'u1',
        tool:i===3?'search_files':'read_file',workspace:i===2?'another':'original',
        argumentDigest:(i===1?'b':'a').repeat(64)}}});
  }
  Object.assign(api.state.conversations[0]!.messages[1]!,{runId:run.id,status:'complete',text:'Fatto.'});
  const {root,setLanguage} = await setup(t,api);
  setLanguage('en');
  assert.equal(root.querySelector('.attempt-reference')?.textContent?.trim(),'Recovered in step 5');
  assert.match(root.querySelector('.message-operation-summary')!.textContent!,/Turn completed.*4 successful actions/);
});

test('download summary distinguishes verified receipts and expired proposals from unrelated actions in either language',async()=>{
  const {operationSummary}=await import('../web/chat/operation-summary.ts');
  const run=runFixture();
  const msg=new FixtureApi().state.conversations[0]!.messages[1]!;
  msg.runId=run.id;
  msg.status='streaming';
  const actions=['succeeded','succeeded','expired','expired','running','succeeded'].map((status,i)=>({
    id:'a'+i,title:(i===5?'create_directory':'download_file')+' · weights/'+i,kind:'tool' as const,status,
    ...(status==='succeeded' && {evidenceId:'receipt'+i}),
  }));
  const it=operationSummary(msg,run,[],false,actions);
  assert.match(it.text,/Download completati 2\/5 \| 2 approvazioni scadute/u);
  const en=operationSummary(msg,run,[],true,actions);
  assert.match(en.text,/2\/5 downloads completed \| 2 approvals expired/u);
  delete actions[1]!.evidenceId;
  assert.match(operationSummary(msg,run,[],false,actions).text,/Download completati 1\/5/u);
});

for (const native of [false,true]) test(`one numbered step per command, even without measured file changes in ${native ? 'VS Code' : 'Web'}`, async t => {
  const api = new FixtureApi(), run = runFixture('succeeded'), task = run.tasks[0]!;
  api.native = native;
  run.mode = 'chat';
  run.tasks = [task];
  task.actions = [
    {id:'first',title:'run_command',kind:'command',status:'succeeded',evidenceId:'receipt-one',
      terminal:{command:'bash -lc "pwd"',output:'/first',exitCode:0,outputTruncated:false}},
    {title:'run_command',kind:'command',status:'failed',evidenceId:'receipt-two'},
    {id:'third',title:'run_command',kind:'command',status:'succeeded',output:'legacy preview'},
  ];
  const base = {taskId:task.id,kind:'command' as const,state:'succeeded' as const,startedAt:now,
    label:'run_command · bash',digest:'abc',fileChangesUnavailable:true};
  run.operations = [
    {...base,id:'second',state:'failed',evidenceId:'receipt-two'},
    {...base,id:'third',evidenceId:'receipt-three'},
    {...base,id:'first',evidenceId:'receipt-one',fullAccessApproved:true},
    {...base,id:'legacy',kind:'verify',label:'Smoke tests',evidenceId:'verification'},
    {...base,id:'other',taskId:'foreign',label:'Another task'},
  ];
  api.state.runs.push(run);
  Object.assign(api.state.conversations[0]!.messages[1]!,{runId:run.id,status:'complete'});
  const reads:string[] = [];
  const original = api.request.bind(api);
  api.request = async function<T>(method: string, url: string, body?: unknown): Promise<T> {
    if (!url.startsWith('/api/evidence/')) return original<T>(method,url,body);
    const id = url.split('/').at(-1)!;
    reads.push(id);
    return {id,runId:run.id,taskId:task.id,details:{execution:(id==='verification' ? ['build','test'] : [id]).map(command=>({
      terminal:{command,output:'log '+command,exitCode:id==='receipt-two'?1:0,outputTruncated:false},targetId:'dev'
    }))}} as T;
  };
  const {root,flush} = await setup(t,api);
  const steps = actionSteps(root);
  assert.equal(root.querySelector('[data-trace-key="execution"]'),null);
  const rows = [...steps.querySelectorAll<HTMLLIElement>('.progress-item')];
  assert.deepEqual(rows.map(row=>row.value),[1,2,3,4]);
  assert.doesNotMatch(steps.textContent!,/Another task/);
  steps.open = true;
  await flush();
  assert.deepEqual(reads,[]);
  for (const row of rows) row.querySelector('summary')!.click();
  await flush();
  assert.deepEqual(reads.sort(),['receipt-three','receipt-two','verification']);
  assert.match(rows[0]!.textContent!,/Full Access/);
  assert.match(rows[1]!.textContent!,/exit 1/);
  assert.deepEqual(rows.map(row=>[...row.querySelectorAll('.trace-output')].map(output=>output.textContent)),
    [['/first'],['log receipt-two'],['log receipt-three'],['log build','log test']]);
  for (const row of rows) assert.equal(row.textContent!.match(/rilevare i file cambiati/g)?.length,1);
});

test('mission steps keep unassigned execution receipts distinct and drop the trace when workspace access is revoked', async t => {
  const api = new FixtureApi(), run = runFixture('executing'), task = run.tasks[0]!;
  const chat = api.state.conversations[0]!;
  chat.messages = [chat.messages[0]!];
  chat.messages[0]!.runId = run.id;
  const base = {kind:'command' as const,state:'succeeded' as const,startedAt:now,label:'run_command',digest:'abc'};
  run.operations = [
    {...base,id:'linked',taskId:task.id,evidenceId:'linked-receipt'},
    {...base,id:'standalone',taskId:'previous-task',kind:'verify',label:'Independent check'},
  ];
  task.actions = [{title:'run_command',status:'succeeded',evidenceId:'linked-receipt'}];
  api.state.runs.push(run);
  const {root,app} = await setup(t,api);
  const section = () => root.querySelector('.mission-turn-activity')!;
  assert.equal(section().querySelector('[data-trace-key="execution"]'),null);
  assert.equal(section().querySelectorAll('.progress-record .trace-operation').length,1);
  assert.ok(section().querySelector('.progress-record [data-trace-key="standalone"]'));
  assert.ok(section().querySelector('.progress-record .trace-tool'));
  run.errorCode='WORKSPACE_READ_REVOKED';
  await app.refresh();
  assert.equal(section()?.querySelector('.progress-record') ?? null,null);
});

for (const native of [false,true]) test('reconnected steps follow their own parallel receipt and release the live indicator in '+(native?'VS Code':'Web'), async t=>{
  const api=new FixtureApi(), run=runFixture('executing'), task=run.tasks[0]!;
  api.native=native;
  run.mode='chat';
  run.tasks=[task];
  task.status='running';
  const base={taskId:task.id,kind:'command' as const,startedAt:now,label:'run_command · bash',digest:'abc'};
  run.operations=[{...base,id:'second',state:'running'},{...base,id:'first',state:'running'}];
  task.actions=['first','second'].map(id=>({id,title:'run_command',kind:'command',status:'running',
    proposedCommand:{command:'bash -c "pwd"'}}));
  api.state.runs.push(run);
  Object.assign(api.state.conversations[0]!.messages[1]!,{runId:run.id,status:'streaming',text:''});
  const {root,app,flush}=await setup(t,api);
  const steps=()=>actionSteps(root);
  const labels=()=>Array.from(steps().querySelectorAll('li.progress-item .pill'),el=>el.textContent);
  steps().open=true;
  await flush();
  assert.deepEqual(labels(),['In corso','In corso']);
  const phase=()=>steps().querySelector('button.turn-collapse .model-progress-label')?.textContent;
  assert.equal(phase(),'Esecuzione in parallelo');
  run.operations[0]!.state='awaiting_approval';
  await app.refresh();
  assert.deepEqual(labels(),['In corso','In attesa di approvazione']);
  Object.assign(run.operations[0]!,{state:'succeeded',evidenceId:'receipt-second'});
  await app.refresh();
  assert.deepEqual(labels(),['In corso','Completato']);
  assert.equal(phase(),'In corso · Terminale');
  assert.equal(steps().querySelectorAll('[data-executing]').length,1);
  Object.assign(run.operations[1]!,{state:'failed',evidenceId:'receipt-first'});
  await app.refresh();
  assert.deepEqual(labels(),['Tentativo fallito','Completato']);
  assert.equal(steps().querySelector('[data-executing]'),null);
  assert.doesNotMatch(root.querySelector('.message-operation-summary')!.textContent!,/Azione in corso/);
  assert.equal(phase(),'Elaborazione del modello');
  assert.doesNotMatch(steps().querySelector('summary')!.textContent!,/Elaborazione del modello/);
  assert.equal(task.actions[0]!.status,'running');
  assert.equal(task.actions[1]!.evidenceId,undefined);
});

test('parallel refresh ignores ambiguous receipts, foreign tasks and conflicts with a saved result',async()=>{
  const {withReconciliations}=await import('../web/chat/operation-summary.ts');
  const run=runFixture('executing'), task=run.tasks[0]!;
  const base={taskId:task.id,kind:'command' as const,state:'failed' as const,startedAt:now,label:'run_command',digest:'abc'};
  run.operations=[
    {...base,id:'a',evidenceId:'same'},
    {...base,id:'b',evidenceId:'same'},
    {...base,id:'c',taskId:'other',state:'reconciled'},
    {...base,id:'d',evidenceId:'prev',state:'reconciled'},
    {...base,id:'e',evidenceId:'ok',state:'succeeded'},
  ];
  const items=[
    {evidenceId:'same',status:'running'},
    {id:'b',evidenceId:'same',status:'running'},
    {id:'c',status:'uncertain'},
    {id:'d',evidenceId:'other',status:'uncertain'},
    {id:'e',evidenceId:'ok',status:'uncertain'},
  ].map(item=>({...item,title:'run_command'}));
  const rendered=withReconciliations(items,run,undefined,task.id)!;
  assert.deepEqual(rendered.map(a=>a.status),['running','failed','uncertain','uncertain','uncertain']);
});
