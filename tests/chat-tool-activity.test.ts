import assert from 'node:assert/strict';
import test from 'node:test';
import { FixtureApi, now, runFixture, setup } from './fixtures/control-room.ts';

const wire = '<tool_call>\n<function=web_search>\n<parameter=query>city gardens</parameter>\n</function>\n</tool_call>';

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
  const tools = () => reply().querySelector<HTMLDetailsElement>('.message-tool-activity')!;
  assert.match(reply().querySelector('.model-progress .progress-step')!.textContent!, /Ricerca sul web In corso/);
  assert.equal(reply().querySelector('.message-body'),null);
  assert.match(tools().textContent!, /Ricerca sul webIn corso/);
  assert.equal(tools().open, false);
  tools().open = true;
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
  assert.equal(tools().open, true);
  assert.equal(dom.window.document.activeElement, tools().querySelector('summary'));
  const sources = reply().querySelector<HTMLDetailsElement>('.message-web-sources')!;
  assert.equal(sources.open, false);
  assert.match(sources.textContent!, /Risultati della ricerca web · 1/);
  assert.equal(sources.querySelector('summary .web-source-provider')?.textContent, 'Brave');
  assert.equal(sources.querySelector('.web-source-query')?.textContent, 'city gardens');
  assert.equal(sources.querySelector('a')?.hostname, 'garden.example');
  assert.doesNotMatch(sources.textContent!, /Invalid source|Private address|Loopback address/);
  assert.equal(reply().querySelector('[data-trace-key^="summary-"]'), null);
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
  assert.match(panel().querySelector('summary')!.textContent!,/Web search results · 1/);
  assert.equal(panel().querySelector('ol .web-source-excerpt')?.textContent,'Quoted excerpt');
  assert.equal(panel().querySelectorAll('a').length,1);
  answer.webResearch = {...research, provider:'Antigravity', summary:undefined};
  await app.refresh();
  assert.equal(panel().querySelector('.web-provider-summary, ol'),null);
  assert.match(panel().textContent!,/provider completed the search without returning links/i);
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
  run.operations = [write];
  task.actions = [{title:'read_file',status:'succeeded',evidenceId:'other'}];
  api.state.runs.push(run);
  const original = api.request.bind(api);
  let requests = 0;
  api.request = async function<T>(method: string, path: string, body?: any): Promise<T> {
    if (path === '/api/evidence/proof') {
      requests++;
      return {id:'proof',runId:run.id,taskId:task.id,details:{execution:[
        {patch:{path:'different.ts',text:'foreign patch'}},
        {patch:{path:'src/work.ts',text:'--- /dev/null\n+++ b/src/work.ts\n@@ -0,0 +1 @@\n+hello\n'}},
      ]}} as T;
    }
    if (path === '/api/evidence/other') return {id:'other',runId:'other-run',taskId:task.id,output:'foreign output'} as T;
    return original<T>(method,path,body);
  };
  const {root,app} = await setup(t,api);
  const panel = () => root.querySelector<HTMLElement>('.mission-turn-activity')!;
  const file = () => panel().querySelector<HTMLDetailsElement>('.turn-file-diff')!;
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
  assert.equal(file().open,true);
  assert.equal(requests,1);
  panel().querySelector<HTMLDetailsElement>('.trace-tool-receipt')!.open = true;
  await new Promise(resolve => setTimeout(resolve,30));
  assert.match(panel().textContent!, /Ricevuta non disponibile/);
  assert.doesNotMatch(panel().textContent!, /foreign output/);
});

test('older chat turns retain saved terminal receipts when the run is outside the current history page', async t => {
  const api = new FixtureApi();
  const reply = api.state.conversations[0]!.messages[1]!;
  Object.assign(reply,{runId:'older',actions:[{title:'pwd',kind:'command',status:'succeeded',
    terminal:{command:'pwd',cwd:'/workspace',output:'/workspace\n',outputTruncated:false,exitCode:0}}]});
  const {root} = await setup(t,api);
  const saved = root.querySelector('[data-message-id="m2"] [data-trace-key="execution"]')!;
  assert.equal(saved.querySelector('.trace-shell')?.textContent,'pwd');
  assert.match(saved.textContent!,/exit 0/);
  assert.doesNotMatch(saved.textContent!,/Codex CLI/);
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
  api.request = async function<T>(method: string, url: string, body?: unknown): Promise<T> {
    if (url === '/api/evidence/pc-command') return {id:'pc-command',runId:run.id,taskId:run.tasks[0]!.id,
      details:{execution:[{targetId:run.spec!.targetId,terminal:{command:'pwd',cwd:path,exitCode:0}}]}} as T;
    return request<T>(method,url,body);
  };
  api.state.runs.push(run);
  Object.assign(api.state.conversations[0]!.messages[1]!,{runId:run.id,status:'complete'});
  const {root,app,setLanguage} = await setup(t, api);
  const checkLocation = async (label: string) => {
    const workspace = label + ' · ' + path;
    assert.equal(root.querySelector('[data-message-id="m2"] .turn-workspace')?.textContent,workspace);
    await new Promise(resolve => setTimeout(resolve,30));
    assert.equal(root.querySelector('.trace-command-meta')?.textContent,workspace + ' · exit 0');
  };
  root.querySelector<HTMLDetailsElement>('.trace-tool-receipt')!.open = true;
  await checkLocation('Questo PC · DESKTOP-WORK');
  setLanguage('en');
  await checkLocation('This PC · DESKTOP-WORK');
  project.editorFolder = {...project.editorFolder,device:'b'.repeat(64),host:'LAPTOP'};
  await app.refresh();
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
  const {root,app,setLanguage} = await setup(t, api);
  const reply = () => root.querySelector<HTMLElement>('[data-message-id="m2"]')!;
  const summary = () => reply().querySelector<HTMLElement>('.message-operation-summary')!;
  const panel = () => reply().querySelector<HTMLElement>('.message-evidence > .message-section.message-activity-panel')!;
  const request = root.querySelector<HTMLElement>('[data-message-id="m1"]')!;
  assert.equal(request.querySelector('.message-identity')?.lastElementChild?.textContent,'Richiesta');
  assert.ok(request.querySelector('.message-header-actions time'));
  assert.match(request.querySelector('.message-body.message-content.message-section')!.textContent!,/contesto da mantenere/);
  assert.equal(request.querySelector('.message-attachments.message-section button')?.textContent?.trim(),'Metodo.md');
  assert.equal(request.querySelector('.message-activity-panel'),null);
  assert.equal(summary().dataset.state,'empty');
  assert.match(summary().textContent!,/Nessuno strumento eseguito/);
  assert.equal(summary().closest('.message-activity-panel'),panel());
  assert.equal(reply().querySelector('.message-body.message-content.message-section')!.nextElementSibling,panel().parentElement);
  assert.equal(summary().querySelector('button'),null);
  assert.match(reply().querySelector('.turn-workspace')!.textContent!,/original/);
  assert.equal(reply().querySelectorAll('.turn-workspace').length,1);
  assert.doesNotMatch(summary().textContent!,/Fatto|modificato/);

  run.status = 'failed'; answer.status = 'error';
  run.tasks[0]!.error = 'WORKSPACE_ACTION_NOT_PERFORMED';
  await app.refresh();
  assert.equal(summary().dataset.state,'warning');
  assert.match(summary().textContent!,/Turno non riuscito.*Nessuno strumento eseguito/);
  assert.doesNotMatch(summary().textContent!,/con ricevuta/);
  assert.equal(summary().closest('.message-activity-panel'),panel());
  assert.ok(panel().querySelector('.chat-failure'));
  run.status = 'succeeded'; answer.status = 'complete';
  delete run.tasks[0]!.error;

  run.tasks[0]!.actions = [{title:'read_file',kind:'tool',status:'succeeded',evidenceId:'same-proof'}];
  run.operations = [{id:'operation',taskId:run.tasks[0]!.id,kind:'write',state:'succeeded',label:'write_file',
    digest:'proof',startedAt:now,evidenceId:'same-proof'}];
  api.state.projects[0]!.workspace = 'changed-after-turn';
  await app.refresh();
  assert.match(summary().textContent!,/1 azione con ricevuta/);
  assert.doesNotMatch(summary().textContent!,/2 azioni/);
  assert.match(reply().querySelector('.turn-workspace')!.textContent!,/\/home\/operator\/original/);
  const details = panel().querySelector<HTMLDetailsElement>('.message-tool-activity')!;
  assert.equal(summary().closest('.message-activity-panel'),panel());
  assert.equal(summary().querySelector('.operation-summary-details'),null);
  const disclosure = details.querySelector('summary')!;
  disclosure.focus();
  disclosure.click();
  assert.equal(details.open,true);
  assert.equal(root.ownerDocument.activeElement,disclosure);
  assert.equal(api.calls.filter(call=>call.path.startsWith('/api/evidence/')).length,0);

  run.status = 'failed'; answer.status = 'error';
  await app.refresh();
  assert.equal(summary().dataset.state,'warning');
  assert.match(summary().textContent!,/Turno non riuscito.*1 azione con ricevuta/);
  assert.doesNotMatch(summary().textContent!,/Nessuno strumento/);
  assert.equal(summary().closest('.message-activity-panel'),panel());
  assert.equal(reply().querySelectorAll('.message-activity-panel').length,1);
  assert.ok(panel().querySelector('.chat-failure'));
  assert.equal(panel().querySelector<HTMLDetailsElement>('.message-tool-activity')?.open,true);

  run.tasks[0]!.actions![0]!.status = 'denied';
  run.operations[0]!.state = 'uncertain';
  await app.refresh();
  assert.equal(summary().dataset.state,'uncertain');
  assert.match(summary().textContent!,/Esito incerto.*Turno non riuscito.*Proposta rifiutata/);
  assert.doesNotMatch(summary().textContent!,/Nessuno strumento|con ricevuta/);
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
  assert.doesNotMatch(summary().textContent!,/Nessuno strumento|con ricevuta|Azione in corso/);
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
  assert.doesNotMatch(summary().textContent!,/con ricevuta|Nessuno strumento/);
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
  assert.match(summary().textContent!,/1 azione con ricevuta/);
  assert.equal(summary().querySelector('.operation-summary-details'),null);
  const sources = reply().querySelector<HTMLDetailsElement>('.message-web-sources')!;
  const section = sources.closest('.message-section');
  assert.ok(section?.parentElement?.classList.contains('message-evidence'));
  assert.notEqual(section,summary().closest('.message-section'));
  sources.querySelector('summary')!.click();
  assert.equal(sources.open,true);
  run.tasks[0]!.actions = [{title:'search_web',kind:'tool',status:'succeeded',evidenceId:'search-receipt'}];
  await app.refresh();
  assert.match(summary().textContent!,/1 azione con ricevuta/);
  assert.doesNotMatch(summary().textContent!,/2 azioni/);
  run.tasks[0]!.actions = []; run.webQuery = 'another release';
  run.status = 'executing'; run.phase = 'Ricerca sul web'; message.status = 'streaming';
  await app.refresh();
  assert.match(summary().textContent!,/Azione in corso/);
  assert.doesNotMatch(summary().textContent!,/con ricevuta|Nessuno strumento/);
  run.tasks[0]!.actions = [{title:'search_web',kind:'tool',status:'cancelled'}];
  run.status = 'cancelled'; message.status = 'cancelled';
  await app.refresh();
  assert.match(summary().textContent!,/Azione annullata/);
  assert.doesNotMatch(summary().textContent!,/Azione in corso|Attività senza ricevuta/);
});

test('selecting a diff range attaches the coordinator snapshot to the active chat draft', async t => {
  const api=new FixtureApi(), run=runFixture('succeeded'), chat=api.state.conversations[0]!;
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
      return {id:'quote',name:'part.ts · 1–2.diff',projectId:chat.projectId,ownerId:chat.ownerId,kind:'attachment'} as T;
    }
    return original<T>(method,path,body);
  };
  const {root,dom,flush}=await setup(t,api);
  const file=root.querySelector<HTMLDetailsElement>('.turn-file-diff')!;
  file.open=true; await new Promise(resolve=>setTimeout(resolve,30));
  const buttons=file.querySelectorAll<HTMLButtonElement>('.trace-line.add button');
  const ask=file.querySelector<HTMLButtonElement>('.trace-diff-quote button')!;
  assert.ok(ask.disabled);
  assert.ok(ask.hidden);
  buttons[0]!.click(); buttons[1]!.dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true,shiftKey:true}));
  assert.equal(file.querySelectorAll('.diff-selected').length,2);
  assert.equal(ask.hidden,false);
  assert.equal(ask.disabled,false);
  ask.click(); await flush();
  assert.deepEqual(request,{evidenceId:'proof-quote',path:'part.ts',first:4,last:5});
  assert.match(root.querySelector('#attachments-preview')!.textContent!,/part\.ts · 1–2.diff/u);
  assert.equal(root.ownerDocument.activeElement,root.querySelector('#message-input'));
});
