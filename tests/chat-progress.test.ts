import assert from 'node:assert/strict';
import test from 'node:test';
import { FixtureApi, now, runFixture, setup } from './fixtures/control-room.ts';
import { workspaceInvocation } from '../src/shared/turn-trace.ts';

// Output is mounted by the native toggle event, which can run after a fixed
// sleep on a busy CI worker. Wait for the specific card that was opened.
async function openAction(action: HTMLDetailsElement) {
    assert.equal(action.open,false);
    const toggled = new Promise<void>(resolve => action.addEventListener('toggle',()=>resolve(),{once:true}));
    action.querySelector('summary')!.click();
    assert.equal(action.open,true);
    await toggled;
}

for (const native of [false,true]) test('model activity follows the current turn, keeps manual disclosure and folds on completion in ' + (native ? 'VS Code' : 'Web'), async t => {
    const api = new FixtureApi();
    api.native = native;
    const run = runFixture('executing');
    const task = run.tasks[0]!;
    run.mode = 'chat'; run.tasks = [task];
    Object.assign(task,{status:'running',startedAt:now,output:undefined,thinking:'INTERNAL'});
    api.state.runs.push(run);
    const answer = api.state.conversations[0]!.messages[1]!;
    Object.assign(answer,{status:'streaming',text:'',runId:run.id,thinking:'INTERNAL'});
    const {app,root,dom} = await setup(t,api);
    const reply = () => root.querySelector<HTMLElement>('[data-message-id="m2"]')!;
    const panel = () => reply().querySelector<HTMLDetailsElement>('.message-activity-panel .model-progress')!;
    assert.equal(panel().querySelector('summary'),null);
    assert.match(panel().textContent!,/Preparazione della risposta/);
    assert.doesNotMatch(reply().textContent!,/INTERNAL|Ragionamento in corso|Sintesi del ragionamento/);
    api.emit({type:'task.reasoning_started',runId:run.id,taskId:task.id,createdAt:now});
    await new Promise(resolve => dom.window.requestAnimationFrame(resolve));
    assert.match(panel().textContent!,/Ragionamento in corso/);
    assert.equal(reply().querySelector('.trace-summary'),null);
    task.reasoningSummary = {source:'codex',text:'Ho verificato',truncated:false};
    await app.refresh();
    assert.ok(panel().open);
    const heading = panel().querySelector('summary')!;
    heading.focus();
    heading.click();
    assert.ok(!panel().open);
    task.reasoningSummary = {source:'codex',text:'Ho verificato **`app.ts`**.',truncated:false};
    task.actions = [{title:'read_file',status:'succeeded',progressOffset:task.reasoningSummary.text.length,
        invocation:'read_file(path="app.ts")', output:'export const answer = 42;'}];
    api.emit({type:'task.summary_updated', runId:run.id, taskId:task.id});
    await app.refresh();
    assert.ok(!panel().open);
    assert.equal(dom.window.document.activeElement,panel().querySelector('summary'));
    assert.equal(panel().querySelector('strong code')?.textContent,'app.ts');
    panel().open = true;
    task.reasoningSummary.text += '\n\nConfronto i test.';
    answer.text = 'Il file è pronto.';
    await app.refresh();
    assert.ok(panel().open);
    assert.match(panel().textContent!,/Scrittura della risposta/);
    assert.equal(panel().querySelector('.model-progress-last'),null);
    assert.match(panel().textContent!,/Confronto i test/);
    assert.equal(reply().querySelector('.message-body')?.textContent,answer.text);
    assert.equal(reply().querySelectorAll('.message-activity-panel').length,1);
    assert.equal(panel(),reply().querySelector('.message-tool-activity'));
    assert.equal(panel().querySelector('.trace-summary > .progress-item:has(.progress-record) + .progress-item > .progress-step')?.textContent,'Confronto i test.');
    const action = panel().querySelector<HTMLDetailsElement>('details.trace-tool')!;
    assert.equal(action.open,false);
    assert.equal(action.querySelector('.trace-tool-preview')?.textContent,'read_file(path="app.ts")');
    assert.equal(action.querySelector('.trace-tool-body'),null);
    await openAction(action);
    assert.equal(panel().querySelector('.trace-shell')?.textContent,'read_file(path="app.ts")');
    assert.equal(panel().querySelector('.trace-output')?.textContent,'export const answer = 42;');
    action.querySelector('summary')!.click();
    assert.equal(action.open,false);
    run.status = task.status = 'succeeded';
    answer.status = 'complete';
    answer.reasoningSummary = task.reasoningSummary;
    answer.thinkingMs = 1230;
    await app.refresh();
    assert.equal(panel().open,false);
    assert.equal(panel().hasAttribute('data-live-progress'),false);
    assert.equal(reply().querySelector('.message-body')!.previousElementSibling,panel().closest('.message-evidence'));
    assert.doesNotMatch(panel().textContent!,/1,23|token|Durata|Inizio|Contesto|Elaborazione/);
    assert.deepEqual(Array.from(panel().querySelectorAll('ol.trace-summary > li > .progress-step'), li=>li.textContent),
        ['Ho verificato app.ts.', 'Confronto i test.']);
    assert.match(reply().querySelector('.measure-details')!.textContent!,/1,23 s/);
    panel().open = true;
    api.state.runs = [];
    await app.refresh();
    assert.equal(panel().open,true);
    assert.match(panel().textContent!,/Confronto i test/);
    assert.doesNotMatch(reply().textContent!,/INTERNAL/);
});

for (const native of [false,true]) test('an open command follows live updates and collapses with the finished turn in ' + (native ? 'VS Code' : 'Web'), async t => {
    const api = new FixtureApi();
    api.native = native;
    const run = runFixture('executing');
    const task = run.tasks[0]!;
    run.mode = 'chat'; run.tasks = [task];
    task.status = 'running';
    task.actions = [{id:'action-1',title:'run_command',kind:'command',status:'running',invocation:'run_command(recipeId="test")',
        proposedCommand:{command:'npm test',cwd:'/workspace'}}];
    api.state.runs.push(run);
    const answer = api.state.conversations[0]!.messages[1]!;
    Object.assign(answer,{status:'streaming',text:'',runId:run.id});
    const {root,app,flush} = await setup(t,api);
    const reply = () => root.querySelector<HTMLElement>('[data-message-id="m2"]')!;
    const steps = () => reply().querySelector<HTMLDetailsElement>('details.model-progress')!;
    const command = () => steps().querySelector<HTMLDetailsElement>('details.trace-tool')!;
    const heading = () => command().querySelector<HTMLElement>('summary.trace-tool-header')!;
    assert.equal(steps().open,true);
    assert.equal(command().open,false);
    assert.equal(reply().querySelector('.activity-jump,.model-progress-current'),null);
    assert.doesNotMatch(steps().querySelector('summary')!.textContent!,/in corso|Comando proposto|#/);
    assert.equal(heading().querySelector('.trace-tool-title')?.textContent,'Comando proposto');
    assert.equal(heading().querySelector('.trace-tool-preview')?.textContent,'npm test');
    heading().focus();
    await openAction(command());
    assert.equal(command().querySelector('.trace-shell')?.textContent,'npm test');
    assert.equal(command().querySelector('.trace-output'),null);
    assert.doesNotMatch(command().textContent!,/exit 0/);
    task.actions[0] = {id:'action-1',title:'npm test',kind:'command',status:'succeeded',evidenceId:'receipt-1',
        terminal:{command:'npm test',cwd:'/workspace',output:'All tests passed',exitCode:0,outputTruncated:false}};
    task.actions.push({id:'action-2',title:'read_file',kind:'tool',status:'succeeded',invocation:'read_file(path="report.txt")',output:'Report'});
    task.reasoningSummary = {source:'codex',text:'Controllo il risultato.',truncated:false};
    answer.text = 'Test superati.';
    await app.refresh();
    await flush();
    assert.equal(root.ownerDocument.activeElement,heading());
    assert.equal(command().open,true);
    assert.equal(heading().querySelector('.trace-tool-title')?.textContent,'Terminale');
    assert.equal(command().querySelector('.trace-output')?.textContent,'All tests passed');
    assert.match(command().textContent!,/exit 0/);
    assert.equal(steps().querySelectorAll('details.trace-tool').length,2);
    assert.equal(steps().querySelectorAll('.trace-tool-body').length,1);
    assert.equal(reply().querySelector('.message-body')!.previousElementSibling,steps().closest('.message-evidence'));
    answer.status = 'complete';
    answer.actions = task.actions;
    answer.reasoningSummary = task.reasoningSummary;
    run.status = task.status = 'succeeded';
    await app.refresh();
    await flush();
    assert.equal(steps().hasAttribute('data-live-progress'),false);
    assert.equal(steps().open,false);
    assert.equal(command().open,false);
    assert.equal(command().querySelector('.trace-tool-body'),null);
    assert.equal(root.ownerDocument.activeElement,steps().querySelector('summary'));
    steps().querySelector('summary')!.click();
    await openAction(command());
    assert.equal(command().querySelector('.trace-output')?.textContent,'All tests passed');
    assert.equal(steps().querySelectorAll('details.trace-tool[open]').length,1);
    assert.equal(reply().querySelector('.message-body')!.previousElementSibling,steps().closest('.message-evidence'));
    answer.text += ' Fine.';
    await app.refresh();
    assert.equal(steps().open,true);
    assert.equal(command().open,true);
    assert.equal(command().querySelector('.trace-output')?.textContent,'All tests passed');
});

test('one numbered item binds each call to all public paragraphs, its own outcome and an independent output', async t => {
    const api = new FixtureApi();
    const reply = api.state.conversations[0]!.messages[1]!;
    const intro = '## Preparazione\n\nLeggo la guida.\n\nVerifico le dipendenze.';
    const text = intro + '\n\nControllo il progetto.';
    reply.reasoningSummary = {source:'provider-public',text,truncated:false};
    reply.actions = [
        {title:'read_file · old',status:'succeeded',progressOffset:9999},
        {title:'read_file · guida.md',status:'succeeded',progressOffset:intro.length,
            observation:{firstLine:2,lastLine:8,totalLines:16},output:'guida'},
        {title:'list_files',status:'succeeded',progressOffset:text.length,publicUpdate:'Cerco i moduli.',observation:{entries:0},output:''},
        {title:'new_extension_tool',status:'failed',progressOffset:text.length,output:'Errore'},
    ];
    const {root}=await setup(t,api);
    const list = root.querySelector('[data-message-id=m2] ol.trace-summary')!;
    assert.equal(list.childElementCount,4);
    const [old,read,dir,other] = Array.from(list.children);
    assert.ok(old!.querySelector('.progress-explanation'));
    assert.equal(read!.querySelector('.progress-heading')?.textContent,'Preparazione');
    assert.equal(read!.querySelector('.progress-public > p:last-child')?.textContent,'Leggo la guida. Verifico le dipendenze.');
    assert.equal(list.querySelector('.progress-outcome'),null);
    assert.equal(dir!.querySelector('.progress-public p:last-child')?.textContent,'Controllo il progetto. Cerco i moduli.');
    assert.ok(other!.querySelector('.progress-explanation')?.textContent);
    await openAction(read!.querySelector('details')!);
    assert.equal(list.querySelectorAll('.trace-tool-body').length,1);
    assert.equal(list.querySelector('.trace-output')?.textContent,'guida');
    const fact = 'details.trace-tool[open] .trace-tool-body .trace-result .progress-outcome';
    assert.equal(read!.querySelector(fact)?.textContent,'Righe 2–8 di 16');
    assert.equal(dir!.querySelector('.progress-outcome'),null);
    read!.querySelector('summary')!.click();
    await openAction(dir!.querySelector('details')!);
    assert.equal(list.querySelectorAll(fact).length,1);
    assert.equal(dir!.querySelector(fact)?.textContent,'0 voci');
    assert.equal(list.querySelector('.progress-record > .progress-outcome'),null);
});

test('a shortened file preview without more recorded text has neither a warning nor a toggle in live or historical steps', async t => {
    const api = new FixtureApi();
    const reply = api.state.conversations[0]!.messages[1]!;
    reply.status = 'streaming';
    reply.text = '';
    reply.actions = [{title:'read_file · guida.md',status:'succeeded',output:'Prima riga',outputTruncated:true}];
    const {root,app,setLanguage,flush} = await setup(t,api);
    const check = async () => {
        const panel = root.querySelector<HTMLDetailsElement>('[data-message-id=m2] details.model-progress')!;
        panel.open = true;
        const action = panel.querySelector<HTMLDetailsElement>('details.trace-tool')!;
        assert.equal(panel.querySelector('.progress-outcome'),null);
        assert.doesNotMatch(panel.textContent!,/Output parziale|Partial output/);
        await openAction(action);
        assert.doesNotMatch(panel.textContent!,/Output parziale|Partial output/);
        assert.equal(action.querySelector('.trace-output')?.textContent,'Prima riga');
        assert.equal(action.querySelector('.trace-load, .trace-tool-body .fine-print'),null);
        action.querySelector('summary')!.click();
        assert.equal(action.open,false);
        assert.equal(panel.querySelector('.trace-tool[open] .fine-print, .progress-outcome'),null);
    };
    await check();
    reply.status = 'complete';
    reply.text = 'Done.';
    setLanguage('en');
    await app.refresh();
    await flush();
    await check();
});

for (const native of [false,true]) test('only additional authorized output can be expanded in ' + (native ? 'VS Code' : 'Web'), async t => {
    const api = new FixtureApi();
    api.native = native;
    const copied:string[] = [];
    Object.assign(api,{copyText:(text:string)=>copied.push(text)});
    const run = runFixture('executing');
    const task = run.tasks[0]!;
    run.mode = 'chat'; run.tasks = [task];
    task.status = 'running';
    const file = (id:string) => ({id,title:'read_file',status:'succeeded',evidenceId:id,output:'First',outputTruncated:true});
    const terminal = {command:'npm test',cwd:'/work',output:'tail',outputTruncated:true,exitCode:0};
    task.actions = [
        file('full'), {...file('same'),title:'list_files',observation:{entries:1,partial:true}},
        {...file('short'),outputTruncated:false}, file('foreign'), file('missing'), file('limited'),
        {...file('web'),title:'search_web'}, {id:'cmd',title:'run_command',status:'succeeded',evidenceId:'cmd',terminal},
        {id:'stopped',title:'run_command',status:'failed',evidenceId:'stopped',terminal:{...terminal,interruption:'timeout'}},
        {...file('infra'),title:'infra_read_file'}, file('hidden'),file('space'),file('different'),
        {id:'wrong',title:'run_command',status:'succeeded',evidenceId:'wrong',terminal},
    ];
    api.state.runs.push(run);
    const reply = api.state.conversations[0]!.messages[1]!;
    Object.assign(reply,{status:'streaming',text:'',runId:run.id});
    const full = Promise.withResolvers<string>();
    const pending = Promise.withResolvers<string>();
    const reads:string[] = [];
    const request = api.request.bind(api);
    api.request = async function<T>(method: string, url: string, body?: unknown): Promise<T> {
        if (!url.startsWith('/api/evidence/')) return request<T>(method,url,body);
        const id = url.split('/').at(-1)!;
        reads.push(id);
        const proof = {id,runId:run.id,taskId:task.id};
        switch (id) {
            case 'full': return {...proof,output:await full.promise} as T;
            case 'pending': return {...proof,output:await pending.promise} as T;
            case 'same': return {...proof,output:'{"entries":[{"path":"First"}],"nextCursor":"PRIVATE"}'} as T;
            case 'foreign': return {...proof,taskId:'other',output:'First PRIVATE'} as T;
            case 'missing': throw new Error('PRIVATE');
            case 'limited': return {...proof,output:'First part',details:{storedOutputTruncated:true}} as T;
            case 'web': return {...proof,output:'{"sources":[{"title":"First","excerpt":"More"}],"id":"PRIVATE"}'} as T;
            case 'cmd': return {...proof,title:'run_command',output:'head\ntail',details:{execution:[{terminal,truncated:false}]}} as T;
            case 'infra': return {...proof,ok:true,output:'{"text":"First line","resource":"PRIVATE"}',details:{execution:[{infrastructure:{}}]}} as T;
            case 'hidden': return {...proof,output:'First\u001b[0m'} as T;
            case 'space': return {...proof,output:'First\n  \r\n'} as T;
            case 'different': return {...proof,output:'PRIVATE first'} as T;
            case 'wrong': return {...proof,details:{execution:[{terminal:{...terminal,command:'other',output:'PRIVATE tail'}}]}} as T;
            default: throw new Error('unexpected request');
        }
    };
    const {root,app,flush} = await setup(t,api);
    const rows = () => [...root.querySelectorAll<HTMLDetailsElement>('[data-message-id=m2] details.trace-tool')];
    const row = (id:string) => rows()[task.actions!.findIndex(action => action.id === id)]!;
    const button = (id:string) => row(id).querySelector<HTMLButtonElement>('.trace-load');
    const output = (id:string) => row(id).querySelector('.trace-output')!.textContent;
    await flush();
    assert.deepEqual(reads,[]);
    await openAction(row('full'));
    assert.deepEqual(reads,['full']);
    assert.equal(button('full'),null);
    assert.equal(output('full'),'First');
    run.phase = 'Controllo';
    await app.refresh();
    assert.deepEqual(reads,['full']);
    const visible = 'First' + 'x'.repeat(36000);
    full.resolve(visible + ' Bearer private-token');
    await flush();
    const toggle = button('full')!;
    assert.equal(toggle.textContent,'Mostra output completo');
    assert.equal(toggle.getAttribute('aria-expanded'),'false');
    assert.equal(toggle.getAttribute('aria-controls'),row('full').querySelector('.trace-tool-body')!.id);
    assert.equal(output('full'),'First');
    toggle.focus();
    toggle.click();
    assert.equal(output('full'),visible+' Bearer [redacted]');
    assert.equal(button('full'),toggle);
    assert.equal(toggle.textContent,'Nascondi output completo');
    assert.equal(toggle.getAttribute('aria-expanded'),'true');
    assert.equal(root.ownerDocument.activeElement,toggle);
    assert.doesNotMatch(row('full').textContent!,/Output parziale|private-token/);
    run.phase = 'Verifica';
    await app.refresh();
    assert.equal(button('full'),toggle);
    assert.equal(root.ownerDocument.activeElement,toggle);
    const copy = (id:string) => row(id).querySelector<HTMLButtonElement>('.trace-copy-output')!.click();
    copy('full');
    toggle.click();
    assert.equal(output('full'),'First');
    assert.equal(toggle.textContent,'Mostra output completo');
    assert.equal(toggle.getAttribute('aria-expanded'),'false');
    copy('full');
    assert.deepEqual(copied,[visible+' Bearer [redacted]','First']);
    toggle.click();
    assert.equal(output('full'),visible+' Bearer [redacted]');
    await Promise.all(rows().filter(action => !action.open).map(openAction));
    await flush();
    assert.deepEqual(reads.sort(),['cmd','different','foreign','full','hidden','infra','limited','missing','same','space','web','wrong']);
    for (const id of ['same','short','foreign','missing','stopped','hidden','wrong','space','different']) assert.equal(button(id),null,id);
    for (const id of ['limited','web','cmd','infra']) button(id)!.click();
    assert.equal(output('limited'),'First part');
    assert.equal(output('web'),'First\nMore');
    assert.equal(output('cmd'),'head\ntail');
    assert.equal(output('infra'),'First line');
    copy('cmd');
    for (const id of ['full','limited','web','cmd','infra']) {
        assert.equal(row(id).querySelectorAll('.trace-load').length,1);
        assert.equal(button(id)!.getAttribute('aria-expanded'),'true');
        button(id)!.click();
        assert.equal(button(id)!.getAttribute('aria-expanded'),'false');
        assert.equal(output(id),id==='cmd'?'tail':'First');
    }
    copy('cmd');
    assert.deepEqual(copied.slice(-2),['head\ntail','tail']);
    assert.equal(new Set([...root.querySelectorAll('.trace-load')].map(b=>b.getAttribute('aria-controls'))).size,5);
    assert.doesNotMatch(root.querySelector('[data-message-id=m2]')!.textContent!,/Output parziale|Partial output|PRIVATE|private-token/);
    toggle.click();
    task.actions.push(file('pending'));
    await app.refresh();
    assert.equal(output('full'),visible+' Bearer [redacted]');
    const late = row('pending');
    await openAction(late);
    assert.equal(reads.at(-1),'pending');
    run.status = 'failed';
    run.errorCode = 'WORKSPACE_READ_REVOKED';
    await app.refresh();
    assert.equal(rows().length,0);
    pending.resolve('First PRIVATE');
    await flush();
    assert.equal(late.querySelector('.trace-load'),null);
    assert.equal(rows().length,0);
    assert.doesNotMatch(root.textContent!,/First|PRIVATE|private-token/);
});

test('a provider with only a reasoning signal retains measured activity without inventing a summary', async t => {
    const api = new FixtureApi();
    const answer = api.state.conversations[0]!.messages[1]!;
    Object.assign(answer,{status:'streaming',text:'',reasoningStartedAt:now,thinking:'private',thinkingMs:311,
        reasoningSummary:{source:'private',text:'hidden',truncated:false}});
    const {app,root} = await setup(t,api);
    const reply = () => root.querySelector<HTMLElement>('[data-message-id="m2"]')!;
    assert.match(reply().querySelector('.model-progress [role="status"]')!.textContent!,/Ragionamento in corso/);
    assert.equal(reply().querySelector('.model-progress summary'),null);
    answer.status = 'cancelled';
    await app.refresh();
    assert.equal(reply().querySelector('.model-progress'),null);
    assert.doesNotMatch(reply().textContent!,/in corso|Sintesi|private|hidden/);
    assert.equal(root.querySelector('.trace-summary, [data-live-progress]'),null);
});

test('observed steps use outcomes and safe labels across local, native and archived turns', async t => {
    const api = new FixtureApi();
    const answer = api.state.conversations[0]!.messages[1]!;
    answer.actions = [
        {title:'yed1z_read_file · src/app.ts',kind:'tool',status:'completed',output:'const result = true;'},
        {title:'bash',kind:'command',status:'failed',terminal:{command:'bash verify.sh --token secret123',
            output:'\u001b[31merror\u001b[0m\nBearer secret456',outputTruncated:true,cwd:'/workspace',exitCode:1}},
        {title:'write_file · src/index.ts',kind:'tool',status:'denied'},
        {title:'search_files · config',status:'running'},
        {title:'RAW STATUS',kind:'status'},
    ];
    const {root} = await setup(t,api);
    const panel = root.querySelector<HTMLDetailsElement>('[data-message-id="m2"] .model-progress')!;
    assert.equal(panel.open,false);
    assert.deepEqual(Array.from(panel.querySelectorAll('.progress-record .pill'),s=>s.textContent),
        ['Completato','Tentativo fallito','Rifiutato','Esito incerto']);
    const descriptions = Array.from(panel.querySelectorAll('.progress-explanation'),row=>row.textContent!);
    assert.equal(descriptions.length,4);
    assert.match(descriptions[0],/Leggo «app\.ts»/);
    assert.match(descriptions[2],/richiesta di scrivere «index\.ts» è stata rifiutata/);
    assert.match(descriptions[3],/obiettivo era cercare «config»/);
    panel.querySelector('summary')!.click();
    const actions = panel.querySelectorAll<HTMLDetailsElement>('details.trace-tool');
    assert.equal(actions.length,4);
    assert.equal(panel.querySelector('.trace-tool[open], .trace-tool-body'),null);
    assert.equal(actions[1]!.querySelector('.trace-tool-preview')?.textContent,'bash verify.sh --token [redacted]');
    assert.doesNotMatch(panel.textContent!,/RAW|In corso|secret123|secret456/);
    await Promise.all([openAction(actions[1]!),openAction(actions[2]!)]);
    assert.equal(panel.querySelector('.trace-command .trace-shell')?.textContent,'bash verify.sh --token [redacted]');
    assert.equal(panel.querySelector('.trace-command .trace-output')?.textContent,'error\nBearer [redacted]');
    assert.equal(panel.querySelector('.trace-command-meta')?.textContent,'/workspace · exit 1');
    assert.doesNotMatch(panel.textContent!,/Output parziale/);
    assert.equal(actions[1]!.querySelector('.trace-load, .trace-command .fine-print'),null);
    assert.equal(actions[1]!.querySelectorAll('.progress-outcome').length,1);
    assert.equal(actions[2]!.textContent!.match(/Operazione non eseguita/g)?.length,1);
    assert.doesNotMatch(panel.textContent!,/RAW|In corso|secret123|secret456/);
});

for (const native of [false,true]) test('every tool gets a localized explanation without model commentary in ' + (native ? 'VS Code' : 'Web'), async t => {
    const api = new FixtureApi();
    api.native = native;
    const reply = api.state.conversations[0]!.messages[1]!;
    const file = 'docs/guida, startLine=99, "test".md';
    const read = (startLine:number) => ({title:'read_file',kind:'tool' as const,status:'succeeded',progressOffset:0,
        invocation:workspaceInvocation('read_file',{path:file,startLine,endLine:startLine+9})});
    Object.assign(reply, {status:'streaming', text:'', thinking:'PRIVATE',reasoningSummary:{source:'private',text:'PRIVATE'},
        actions:[read(1),read(11),
            {title:'run_command',kind:'command',status:'awaiting_approval',proposedCommand:{command:'npm test',cwd:'/work'}},
            {title:'run_command',kind:'command',status:'running',proposedCommand:{command:'"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command Write-Host RAW_SCRIPT'}},
            {title:'write_file',kind:'tool',status:'dispatched',invocation:workspaceInvocation('write_file',{path:'src/main.ts',content:'PRIVATE'})},
            {title:'search_files',status:'running',invocation:workspaceInvocation('search_files',{query:'init',directory:'src'})},
            {title:'open_web_source',status:'running',invocation:workspaceInvocation('open_web_source',{url:'https://example.org/doc?q=RAW_QUERY'})},
            {title:'custom',kind:'tool',status:'running',output:'PRIVATE',detail:'PRIVATE'},
        ]});
    const {root,app,setLanguage,flush}=await setup(t,api);
    const panel=()=>root.querySelector<HTMLDetailsElement>('[data-message-id=m2] details.model-progress')!;
    const groups = () => root.querySelectorAll<HTMLDetailsElement>('[data-message-id=m2] details.model-progress');
    const descriptions=()=>Array.from(groups()).flatMap(group=>Array.from(group.querySelectorAll('.progress-step.progress-explanation'),row=>row.textContent!));
    assert.equal(groups().length,1);
    assert.equal(panel().open,true);
    assert.equal(panel().querySelectorAll('.progress-explanation + .progress-record').length,8);
    assert.deepEqual(Array.from(panel().querySelectorAll<HTMLElement>('[data-executing]'),n=>n.dataset.step),['4','5','6','7','8']);
    assert.doesNotMatch(panel().querySelector('summary')!.textContent!,/in corso|in attesa|#/);
    assert.ok(panel().querySelector('summary .model-progress-state[data-active-step][aria-label]'));
    const steps=descriptions();
    assert.match(steps[0],/Leggo le righe 1–10 di «guida, startLine=99, "test".md»/);
    assert.match(steps[1],/11–20/);
    assert.match(steps[2],/Attendo conferma per avviare i test/);
    assert.match(steps[3],/Mi preparo a eseguire «Write-Host»/);
    assert.match(steps[4],/scrivere «main\.ts»/);
    assert.match(steps[5],/Cerco «init» nel codice di «src»/);
    assert.match(steps[6],/example\.org/);
    assert.doesNotMatch(steps.join(' '),/RAW_|PRIVATE|read_file\(|run_command/);
    assert.doesNotMatch(panel().textContent!,/PRIVATE/);
    assert.equal(panel().querySelector('.trace-tool-body'),null);
    setLanguage('en'); await flush();
    assert.match(descriptions()[0],/read lines 1–10/);
    assert.match(descriptions()[2],/approval to run the project tests/);
    reply.status='complete';
    reply.text='Final answer';
    await app.refresh();
    assert.equal(panel().open,false);
    assert.equal(descriptions().length,8);
    assert.match(descriptions()[3],/goal was to/);
    assert.equal(root.querySelector('[data-message-id=m2] .message-body')!.textContent,'Final answer');
    assert.equal(api.calls.some(call=>call.path.startsWith('/api/evidence/')),false);
});

test('one public update never suppresses descriptions for subsequent, truncated or unpositioned actions', async t=>{
    const api = new FixtureApi();
    const reply = api.state.conversations[0]!.messages[1]!;
    const text='Cerco le configurazioni 🔎.';
    reply.reasoningSummary={text,source:'openai-responses',truncated:true};
    reply.actions=[text.length,text.length,999,undefined].map((progressOffset,index)=>({
        title:'find_files · config'+index,progressOffset,status:'succeeded'
    }));
    const {root}=await setup(t,api);
    const list=root.querySelector('[data-message-id=m2] .trace-summary')!;
    assert.equal(list.querySelectorAll('.progress-step + .progress-record').length,4);
    assert.equal(list.querySelectorAll('.progress-explanation').length,3);
    assert.equal(list.firstElementChild!.querySelector('.progress-step')!.textContent,text);
    for (const [index,step] of list.querySelectorAll('.progress-explanation').entries())
        assert.ok(step.textContent!.includes('config'+(index+1)));
    assert.equal(list.textContent!.split(text).length,2);
});

test('long structured explanations stay grouped by call with no repeated public summary paragraph',async t=>{
    const api=new FixtureApi();
    const reply=api.state.conversations[0]!.messages[1]!;
    const text='Controllo il file principale.';
    const extra='Confronto i moduli con la guida per individuare il punto di ingresso. '.repeat(4).trim();
    reply.reasoningSummary={source:'provider-public',text,truncated:false};
    reply.actions=[{title:'read_file',status:'succeeded',progressOffset:text.length,publicUpdate:text+'\r\n\r\n'+extra}];
    const {root}=await setup(t,api);
    const steps=root.querySelectorAll('[data-message-id=m2] .progress-step');
    assert.equal(steps.length,1);
    assert.deepEqual(Array.from(steps[0].querySelectorAll('p'),p=>p.textContent),[text+' '+extra]);
});

test('structured public notes are displayed once, with a specific description for repeated and unsafe notes',async t=>{
    const api=new FixtureApi();
    const reply=api.state.conversations[0]!.messages[1]!;
    const note='Verifico il punto di ingresso per collegare il menu.';
    reply.actions=[note,note,'<think>PRIVATE</think>','Bearer PRIVATE'].map((publicUpdate,i)=>({
        title:'read_file · file'+i+'.ts',status:'succeeded',publicUpdate
    }));
    const {root}=await setup(t,api);
    const steps=Array.from(root.querySelectorAll('[data-message-id=m2] .progress-step'),s=>s.textContent);
    assert.deepEqual(steps,[note,'Leggo «file1.ts».','Leggo «file2.ts».','Leggo «file3.ts».']);
    assert.doesNotMatch(root.textContent!,/PRIVATE/);
});

test('action descriptions treat selectors as bounded literal text and ignore missing or private arguments', async t=>{
    const api = new FixtureApi();
    const reply = api.state.conversations[0]!.messages[1]!;
    reply.actions=[
        {title:'read_file',invocation:workspaceInvocation('read_file',{path:'<img onerror=alert(1)> **test**.ts'})},
        {title:'find_files',invocation:workspaceInvocation('find_files',{query:'Bearer SECRET_VALUE',directory:'docs'})},
        {title:'search_web',invocation:workspaceInvocation('search_web',{query:'a'.repeat(1500)})},
        {title:'Cartella',kind:'command',invocation:workspaceInvocation('browse-directory',{path:'.'})},
        {title:'Spazio',kind:'command',invocation:workspaceInvocation('inspect-terminal',{inspection:'disk-space'})},
        {title:'Trash',kind:'file',invocation:workspaceInvocation('trash-workbench-entry',{path:'temp.txt'})},
    ];
    const {root}=await setup(t,api);
    const list=root.querySelector('[data-message-id=m2] .trace-summary')!;
    assert.equal(list.querySelector('img,script,.progress-explanation strong'),null);
    const labels=Array.from(list.querySelectorAll('.progress-explanation'),s=>s.textContent!);
    assert.equal(labels.length,6);
    assert.match(labels[0],/<img onerror=alert\(1\)> \*\*test\*\*\.ts/);
    assert.doesNotMatch(labels.join(' '),/SECRET_VALUE|a{100}/);
    assert.match(labels[3],/cartella di lavoro/);
    assert.match(labels[4],/spazio libero/);
    assert.match(labels[5],/temp.txt.*cestino/);
});

test('legacy paths display without runner metadata, preserve empty output and hide revoked actions', async t => {
    const api = new FixtureApi();
    const run = runFixture('succeeded');
    run.mode = 'chat';
    const task = run.tasks[0]!;
    run.tasks = [task];
    task.actions = [
        {title:'find_files · defi',evidenceId:'found',kind:'tool',status:'succeeded',observation:{matches:1,partial:true}},
        {title:'list_files · src',kind:'tool',status:'succeeded',output:''},
    ];
    task.reasoningSummary = {source:'codex',text:'Cerco i file.',truncated:false};
    api.state.runs.push(run);
    api.state.conversations[0]!.messages[1]!.runId=run.id;
    const original = api.request.bind(api);
    api.request = async function<T>(method: string, url: string, body?: unknown): Promise<T> {
        if (url === '/api/evidence/found') return {id:'found',runId:run.id,taskId:task.id,title:'find_files',
            output:JSON.stringify({kind:'find_files',query:'defi',directory:'src',entries:[{path:'src/defi',kind:'directory'}],
                nextCursor:'internal123',serverId:'node12'})} as T;
        return original<T>(method,url,body);
    };
    const {root,app,flush} = await setup(t,api);
    const panel = root.querySelector<HTMLDetailsElement>('.model-progress')!;
    panel.open = true;
    await flush();
    const actions = panel.querySelectorAll<HTMLDetailsElement>('details.trace-tool');
    assert.equal(actions.length,2);
    assert.equal(panel.querySelector('.trace-tool-body'),null);
    const preview = actions[0]!.querySelector('.trace-tool-preview')!;
    assert.equal(preview.textContent,'find_files(query="defi", …)');
    await Promise.all([openAction(actions[0]!),openAction(actions[1]!)]);
    await flush();
    assert.equal(preview.textContent,'find_files(query="defi", directory="src", …)');
    assert.equal(actions[0]!.querySelector('.trace-shell')?.textContent,preview.textContent);
    assert.equal(actions[0]!.querySelector('.trace-command-label')?.textContent,'Chiamata parziale');
    assert.equal(panel.querySelector('.trace-output')?.textContent,'src/defi/');
    assert.equal(actions[0]!.querySelectorAll('.trace-result').length,1);
    assert.equal(actions[0]!.querySelector('.trace-result .progress-outcome')?.textContent,'1 corrispondenza · parziale');
    assert.match(panel.textContent!,/Nessun output/);
    assert.doesNotMatch(panel.textContent!,/internal123|node12/);
    run.status = 'failed';
    run.errorCode = 'WORKSPACE_READ_REVOKED';
    await app.refresh();
    assert.equal(root.querySelector('.model-progress'),null);
    assert.doesNotMatch(root.textContent!,/Cerco i file|src\/defi/);
});

test('public steps preserve headings, list nesting and code without parsing literal HTML', async t => {
    const api = new FixtureApi();
    const answer = api.state.conversations[0]!.messages[1]!;
    answer.reasoningSummary = {source:'openai-responses',truncated:true,
        text:'## Controlli\n\nControllo <script>1</script>.\n\n- Leggo le note\n  - Sezione 2\n- Verifico\n\n---\n\n```txt\nA\n\nB\n```'};
    const {root} = await setup(t,api);
    const panel = root.querySelector('.model-progress')!;
    const steps = panel.querySelectorAll('.progress-step');
    assert.equal(steps.length,4);
    assert.equal(steps[0].querySelector('.progress-heading')?.textContent,'Controlli');
    assert.equal(steps[1].querySelector('ul li')?.textContent,'Sezione 2');
    assert.equal(steps[3].querySelector('p')?.textContent,'Il modello ha condiviso questo estratto.');
    assert.equal(steps[3].querySelector('code')?.textContent,'A\n\nB');
    assert.equal(panel.querySelector('hr,script'),null);
    assert.match(panel.textContent!,/Estratto registrato/);
});

test('a resumed chat follows the new task without overwriting earlier steps', async t => {
    const api = new FixtureApi();
    const run = runFixture('executing');
    run.mode = 'chat';
    const original = run.tasks[0]!;
    const summary = (text:string) => ({source:'codex' as const,text,truncated:false});
    run.tasks = [{...original,reasoningSummary:summary('First attempt')},
        {...original,id:'resumed',status:'running',reasoningSummary:summary('Current attempt')}];
    api.state.runs.push(run);
    const messages = api.state.conversations[0]!.messages;
    Object.assign(messages[1]!,{runId:run.id,status:'cancelled',reasoningSummary:summary('Saved progress')});
    messages.push({...messages[1]!,id:'again',status:'streaming',text:'',reasoningSummary:undefined});
    const {root} = await setup(t,api);
    assert.equal(root.querySelector('[data-message-id="m2"] .progress-step')?.textContent,'Saved progress');
    assert.equal(root.querySelector('[data-message-id="again"] [data-live-progress] .progress-step')?.textContent,'Current attempt');
});

for (const native of [false,true]) test('inspection diagnostics appear once and recovery keeps the model in '+(native?'VS Code':'Web'),async t=>{
    const api=new FixtureApi();
    api.native=native;
    const run=runFixture('failed');
    const diagnostic='Consultazione non riuscita. Documento non disponibile.';
    Object.assign(run,{mode:'chat',error:diagnostic,errorCode:'WORKSPACE_NOT_INSPECTED'});
    api.state.runs.push(run);
    const [request,reply]=api.state.conversations[0]!.messages;
    Object.assign(request!,{runId:run.id,text:'Controlla il file.'});
    Object.assign(reply!,{runId:run.id,status:'error',text:diagnostic});
    const {app,root}=await setup(t,api);
    const article=()=>root.querySelector<HTMLElement>('[data-message-id="m2"]')!;
    assert.equal(article().textContent!.split(diagnostic).length,2);
    assert.equal(article().querySelector('.message-body,.chat-message-copy'),null);
    const recover=article().querySelector<HTMLButtonElement>('.chat-failure-actions button')!;
    assert.equal(recover.textContent?.trim(),'Recupera domanda');
    recover.click();
    assert.equal(root.querySelector<HTMLTextAreaElement>('#message-input')!.value,request!.text);
    assert.equal(root.querySelector('dialog'),null);
    run.errorCode='WEB_SOURCE_NOT_OBSERVED';
    reply!.text='Questa parte era già disponibile.';
    await app.refresh();
    assert.match(article().querySelector('.chat-failure')!.textContent!,/Ricerca web non riuscita/);
    assert.equal(article().querySelector('.message-body')!.textContent,reply!.text);
});

for(const native of [true,false]) test('visible tool events preempt pending refreshes without guessing a step from event text '+native,async t=>{
    const api=new FixtureApi();
    api.native=native;
    const run=runFixture('executing'), task=run.tasks[0]!;
    run.mode='chat'; run.tasks=[task];
    Object.assign(run,{spec:{editorWorkspace:{path:'/work'}}});
    Object.assign(task,{status:'running',startedAt:now,output:undefined});
    api.state.runs.push(run);
    Object.assign(api.state.conversations[0]!.messages[1]!,{status:'streaming',text:'',runId:run.id});
    const {root,flush}=await setup(t,api);
    const activity=()=>root.querySelector('[data-message-id=m2] .message-activity-panel')!;
    const snapshots=()=>api.calls.filter(call=>call.path.startsWith('/api/bootstrap')).length;
    const before=snapshots();
    api.emit({type:'state.changed'});
    api.emit({type:'tool.started',runId:'other',text:'UNVERIFIED'});
    await flush();
    assert.equal(snapshots(),before);
    task.actions=[{id:'one',kind:'tool',title:'read_file',status:'running'}];
    for (const type of ['tool.started','operation.updated','task.status']) {
        api.emit({type,runId:run.id,taskId:task.id,data:{name:'UNVERIFIED'}});
    }
    await flush();
    assert.equal(snapshots(),before+1);
    assert.equal(activity().querySelector('[data-executing] .trace-tool-title')!.textContent,'Lettura file');
    assert.equal(activity().querySelector('.model-progress-state[data-active-step]')!.textContent,'');
    assert.doesNotMatch(activity().textContent!,/UNVERIFIED|Tieni aperto VS Code/);
    task.actions[0]!.status='succeeded';
    api.emit({type:'evidence.created',runId:run.id,taskId:task.id});
    await flush();
    assert.equal(activity().querySelector('.model-progress-current, [data-executing]'),null);
    assert.match(activity().querySelector('.model-progress-state')!.textContent!,/Elaborazione del modello/);
    assert.equal(activity().querySelector('.model-progress-last'),null);
    assert.equal(activity().querySelector('.trace-tool-header .pill')!.textContent,'Completato');
    task.actions.push({id:'two',kind:'command',title:'run_command',status:'awaiting_approval'});
    api.emit({type:'approval.created',runId:run.id,taskId:task.id});
    await flush();
    assert.equal(activity().querySelector('.model-progress-state[data-waiting]')!.textContent,'Da approvare');
    assert.equal(activity().querySelector('[data-executing]'),null);
});

for(const native of [true,false]) test('one chronological disclosure highlights the real executing step after later failures '+native,async t=>{
    const api=new FixtureApi();
    api.native=native;
    const run=runFixture('executing');
    run.mode='chat'; run.tasks=[run.tasks[0]!];
    const task=run.tasks[0];
    task.status='running';
    task.actions=Array.from({length:69},(_,index)=>({id:'step'+index,kind:'tool',title:'inspect_file',status:index>=63?'failed':'succeeded'}));
    task.actions[62]={id:'download',title:'download_file',kind:'tool',status:'running',output:'42%'};
    api.state.runs.push(run);
    Object.assign(api.state.conversations[0]!.messages[1]!,{status:'streaming',text:'',runId:run.id});
    const {root,app,flush}=await setup(t,api);
    const groups=()=>root.querySelectorAll<HTMLDetailsElement>('[data-message-id=m2] details.model-progress');
    assert.deepEqual(Array.from(groups(),g=>g.querySelector('.progress-count')?.textContent),['69']);
    assert.equal(groups()[0].querySelector('[data-executing]')?.getAttribute('data-step'),'63');
    assert.equal(groups()[0].querySelector('[data-step="69"]')?.hasAttribute('data-executing'),false);
    assert.equal(groups()[0].querySelector('summary .model-progress-state[data-active-step]')?.textContent,'');
    assert.equal(root.querySelector('.activity-jump,.model-progress-current'),null);
    groups()[0].open=false;
    task.actions[62].output='43%'; await app.refresh();
    assert.deepEqual(Array.from(groups(),g=>g.open),[false]);
    assert.equal(groups()[0].querySelector('summary .model-progress-state[data-active-step]')?.textContent,'');
    assert.equal(root.querySelector('.activity-jump,.model-progress-current'),null);
    root.querySelector<HTMLButtonElement>('.activity-failures')!.click();
    assert.equal(groups()[0].querySelector<HTMLElement>('[data-executing]')?.hidden,true);
    await flush();
    root.querySelector<HTMLButtonElement>('.activity-failures')!.click();
    assert.equal(groups()[0].open,true);
    assert.equal(groups()[0].querySelector<HTMLElement>('[data-executing]')?.hidden,false);
    const card=groups()[0].querySelector<HTMLDetailsElement>('[data-step="63"] details.trace-tool')!;
    assert.equal(card.querySelector('.trace-tool-title')!.textContent,'Download nel progetto');
    card.open=true;card.querySelector('summary')!.focus();
    task.actions[62].status='succeeded'; await app.refresh();
    assert.equal(groups().length,1);
    assert.equal(groups()[0].querySelectorAll('[data-executing]').length,0);
    assert.equal(groups()[0].querySelector('.model-progress-current'),null);
    assert.equal(groups()[0].querySelector('[data-step="69"] .pill')!.textContent,'Tentativo fallito');
    assert.equal(root.querySelector('.activity-jump'),null);
    assert.ok(groups()[0].querySelector('[data-step="63"] .trace-tool[open]'));
    assert.equal(groups()[0].querySelectorAll('.progress-item').length,69);
});

for (const native of [true,false]) test('model handover, queue and retries keep their place through refresh and resume '+native,async t=>{
    const api = new FixtureApi();
    api.native = native;
    const run = runFixture('executing'), task = run.tasks[0]!;
    run.mode='chat'; run.tasks=[task]; task.status='running';
    task.timeline = [
        {id:'select',at:now,kind:'selection',afterActions:0,model:'On-device',state:'completed'},
        {id:'wait',at:now,kind:'queue',afterActions:2,model:'On-device',reason:'Modello occupato',state:'waiting'},
    ];
    task.actions = [{title:'status',kind:'status'}, {id:'first',kind:'tool',title:'read_file',status:'failed',evidenceId:'a'}];
    api.state.runs.push(run);
    const reply = api.state.conversations[0]!.messages[1]!;
    Object.assign(reply,{status:'streaming',text:'',runId:run.id});
    const {root,app,setLanguage,flush}=await setup(t,api);
    const panel = ()=>root.querySelector<HTMLDetailsElement>('[data-message-id=m2] details.model-progress')!;
    const step = (index:number)=>panel().querySelector<HTMLLIElement>('[data-step="'+index+'"]')!;
    const pills = ()=>Array.from(panel().querySelectorAll('summary > .pill'),pill=>pill.textContent);
    assert.deepEqual(pills(),['Completato','Tentativo fallito','In attesa']);
    assert.equal(panel().querySelector('[data-executing]'),null);
    assert.ok(panel().querySelector('.model-progress-state[data-waiting]'));
    api.emit({type:'route.queued',runId:run.id,taskId:task.id,data:{positionKnown:false,waitingForPrevious:true,waitedMs:30125}});
    assert.match(panel().querySelector('button.turn-collapse .model-progress-state')!.textContent!,/Attendo la fine della richiesta precedente 30 s$/);
    step(3).querySelector('summary')!.click();
    task.timeline[1]!.state='completed';
    task.timeline[1]!.durationMs=1200;
    task.timeline.push(
        {id:'switch',at:now,kind:'switch',afterActions:2,previous:'On-device',model:'Backup',state:'completed',reason:'Capacità disponibile'},
        {id:'retry',at:now,kind:'recover',afterActions:2,actionId:'first',state:'retrying',reason:'Risposta incompleta'},
    );
    task.actions.push({id:'second',kind:'tool',title:'read_file',status:'running'});
    await app.refresh();
    api.emit({type:'inference.progress',runId:run.id,taskId:task.id,data:{phase:'generating',elapsedMs:5234}});
    assert.equal(panel().querySelector('[data-sample]'),null);
    assert.match(step(3).querySelector('.trace-event[open]')!.textContent!,/1,2 s.*Modello occupato/);
    assert.match(step(4).textContent!,/On-device → Backup/);
    assert.deepEqual(pills(),['Completato','Fallito, ma ritento','Completato','Completato','Nuovo tentativo','In corso']);
    step(2).querySelector<HTMLButtonElement>('.attempt-reference')!.click();
    assert.match(step(5).querySelector('.trace-event[open]')!.textContent!,/Risposta incompleta/);
    assert.equal(panel().querySelector('[data-executing]'),step(6));
    task.timeline[3]!.state='recovered';
    task.timeline[3]!.recoveredBy='second';
    Object.assign(task.actions[2]!,{status:'succeeded',evidenceId:'b'});
    task.timeline.push({id:'resume',at:now,kind:'resume',afterActions:3,model:'Backup',state:'completed'});
    run.status = task.status = 'succeeded';
    Object.assign(reply,{status:'complete',text:'Fatto.'});
    await app.refresh();
    assert.equal(panel().open,false);
    assert.equal(pills()[1],'Recuperato');
    assert.match(step(2).textContent!,/Recuperato al passaggio 6/);
    setLanguage('en'); await flush();
    assert.match(step(7).textContent!,/Turn resumed/);
    assert.equal(pills()[1],'Recovered');
    run.errorCode='WORKSPACE_READ_REVOKED';
    await app.refresh();
    assert.equal(root.querySelector('.trace-event'),null);
});

test('runner measurements keep hash work, transfers and stale rates distinct',async()=>{
    const {transferSample}=await import('../web/chat/work-status.ts');
    const measuredAt='2026-03-01T10:00:00Z',now=Date.parse(measuredAt);
    const a={title:'download_file · /models/part',status:'running',measuredAt,
        output:'Download part · 42.0 MiB / 100.0 MiB · 42.0% · 2.00 MiB/s'};
    assert.match(transferSample(a,false,now)!,/≈ 29 s$/u);
    assert.doesNotMatch(transferSample(a,false,now+60000)!,/MiB\/s|≈/u);
    assert.match(transferSample(a,false,now+60000)!,/60 s fa/u);
    assert.equal(transferSample({...a,status:'failed'}),undefined);
    assert.equal(transferSample({...a,output:'Download part · 1048576 / 2097152 byte confermati · 0.50 MiB/s'},true,now),
        '1.0 MiB / 2.0 MiB · 50.0% · 0.50 MiB/s · ≈ 2 s');
    assert.equal(transferSample({...a,title:'read_file'}),undefined);
    assert.equal(transferSample({...a,title:'inspect_file · /models/part',output:'SHA-256 · 1048576 / 2097152 byte'},true,now),
        'SHA-256 · 1.0 MiB / 2.0 MiB');
});

for (const native of [false,true]) test('steps keep an informative footer through execution, silence and interruption in '+(native?'VS Code':'Web'), async t=>{
    const api=new FixtureApi();
    api.native=native;
    const run=runFixture('executing'), task=run.tasks[0]!;
    run.mode='chat'; run.tasks=[task]; task.status='running';
    const action={id:'work',kind:'tool' as const,title:'read_file',status:'running'};
    task.actions=[action];
    api.state.runs.push(run);
    const reply=api.state.conversations[0]!.messages[1]!;
    Object.assign(reply,{status:'streaming',text:'',runId:run.id});
    const {root,app}=await setup(t,api);
    const panel=()=>root.querySelector<HTMLDetailsElement>('[data-message-id=m2] details.model-progress')!;
    const footer=()=>panel().querySelector<HTMLButtonElement>(':scope > button.turn-collapse:last-child')!;
    const phase=(text:string)=>{
        assert.deepEqual(Array.from(footer().querySelectorAll('.model-progress-label'),el=>el.textContent),[text]);
        assert.equal(footer().getAttribute('aria-description'),text);
        assert.equal(footer().lastElementChild?.matches('.collapse-label'),true);
        assert.equal(footer().lastElementChild?.textContent,'Comprimi');
    };
    const event={type:'inference.progress',runId:run.id,taskId:task.id,data:{phase:'generating',elapsedMs:5000,outputTokens:42}};
    phase('In corso · Lettura file');
    action.status='awaiting_approval';
    await app.refresh();
    api.emit(event);
    phase('Da approvare');
    action.status='succeeded';
    await app.refresh();
    phase('Elaborazione del modello');
    assert.equal(panel().querySelector('[data-sample]'),null);
    t.mock.timers.enable({apis:['setTimeout']});
    api.emit(event);
    phase('Generazione in corso');
    assert.match(footer().textContent!,/42 token/);
    t.mock.timers.tick(15000);
    phase('Elaborazione del modello');
    assert.doesNotMatch(footer().textContent!,/42 token/);
    t.mock.timers.reset();
    run.status='interrupted';
    reply.status='error';
    await app.refresh();
    await openAction(panel());
    phase('Turno interrotto');
    run.status=task.status='succeeded';
    reply.status='complete';
    task.actions=[{...action,evidenceId:'ok'}];
    await app.refresh();
    phase('Completato');
});

for (const native of [false,true]) test('measured model activity stays in one disclosure across silent rounds in '+(native?'VS Code':'Web'), async t=>{
    const api=new FixtureApi();
    api.native=native;
    const run=runFixture('executing'), task=run.tasks[0]!;
    run.mode='chat'; run.tasks=[task]; task.status='running';
    task.actions=Array.from({length:10},(_,i)=>({id:'step'+i,kind:'tool',title:'read_file',status:'succeeded'}));
    api.state.runs.push(run);
    const reply=api.state.conversations[0]!.messages[1]!;
    Object.assign(reply,{status:'streaming',text:'',runId:run.id});
    const {root,app,setLanguage}=await setup(t,api);
    const group=()=>root.querySelector<HTMLDetailsElement>('[data-message-id=m2] details.model-progress')!;
    const event={type:'inference.progress',runId:run.id,taskId:task.id,
        data:{phase:'generating',elapsedMs:615000,outputTokens:32000,maxOutputTokens:65536,reasoning:'INTERNAL'}};
    const original=group();
    original.open=false;
    const heading=original.querySelector('summary')!;
    heading.focus();
    api.emit({...event,runId:'other'});
    api.emit({...event,taskId:'other'});
    api.emit({...event,id:21});
    api.emit({...event,data:{phase:'INTERNAL',elapsedMs:123}});
    assert.equal(group().querySelector('[data-sample]'),null);
    api.emit(event);
    assert.equal(group(),original);
    assert.equal(group().open,false);
    assert.equal(root.ownerDocument.activeElement,heading);
    assert.equal(group().querySelectorAll('li.progress-item').length,10);
    assert.equal(group().querySelectorAll('[data-sample]').length,1);
    const sample=group().querySelector('summary [data-sample]')!;
    assert.equal(sample.querySelector('.model-progress-label')?.textContent,'Generazione in corso');
    assert.equal(sample.querySelector('.model-progress-reading')?.textContent,'10 min 15 s · 32.000 / 65.536 token');
    assert.doesNotMatch(root.textContent!,/INTERNAL/);
    original.open=true;
    await new Promise(resolve=>setTimeout(resolve,10));
    const footer=original.querySelector<HTMLButtonElement>(':scope > button.turn-collapse')!;
    assert.equal(footer.querySelector('[data-sample]'),sample);
    assert.equal(original.querySelector('summary [data-sample]'),null);
    assert.match(footer.textContent!,/Generazione in corso.*32.000.*Comprimi/);
    assert.doesNotMatch(footer.getAttribute('aria-label')!,/32.000/);
    footer.focus();
    api.emit({...event,data:{...event.data,outputTokens:33000}});
    assert.equal(root.ownerDocument.activeElement,footer);
    assert.match(footer.textContent!,/33.000/);
    footer.click();
    await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(original.open,false);
    assert.equal(heading.querySelector('[data-sample]'),sample);
    assert.equal(root.ownerDocument.activeElement,heading);
    api.emit(event);
    setLanguage('en');
    await app.refresh();
    assert.match(group().querySelector('[data-sample]')!.textContent!,/Generating.*32,000 \/ 65,536 tokens/);
    api.emit({...event,data:{phase:'waiting',elapsedMs:5010,outputTokens:'INTERNAL',maxOutputTokens:65000}});
    assert.match(group().querySelector('[data-sample]')!.textContent!,/Waiting for model output.*5 s/);
    assert.doesNotMatch(group().textContent!,/INTERNAL|65,000|32,000/);
    api.emit({...event,type:'inference.completed'});
    assert.equal(group().querySelector('[data-sample]'),null);
    api.emit({...event,type:'route.queued',data:{positionKnown:false,position:0,waitingForPrevious:true,waitedMs:30125}});
    assert.match(group().querySelector('[data-sample]')!.textContent!,/Waiting for the previous request to finish.*30 s/);
    api.emit({...event,type:'route.queued',data:{position:2,waitedMs:40125}});
    assert.match(group().querySelector('[data-sample]')!.textContent!,/Queue position 2.*40 s/);
    api.emit({type:'state.changed',data:{replayTruncated:true}});
    assert.equal(group().querySelector('[data-sample]'),null);
    api.emit({...event,type:'route.queued',data:{position:1,waitedMs:42125}});
    api.emit({...event,type:'route.selected'});
    assert.equal(group().querySelector('[data-sample]'),null);
    // A snapshot can skip the prior generation's completion event. Old
    // telemetry must not reappear after a tool finishes on the same task.
    api.emit(event);
    task.actions.at(-1)!.status='running';
    await app.refresh();
    assert.ok(group().querySelector('[data-active-step]'));
    assert.equal(group().querySelector('[data-sample]'),null);
    api.emit(event);
    task.actions.at(-1)!.status='succeeded';
    await app.refresh();
    assert.equal(group().querySelector('[data-active-step]'),null);
    assert.equal(group().querySelector('[data-sample]'),null);

    t.mock.timers.enable({apis:['setTimeout']});
    api.emit(event);
    t.mock.timers.tick(10000);
    api.emit(event);
    t.mock.timers.tick(5000);
    assert.ok(group().querySelector('[data-sample]'));
    t.mock.timers.tick(10000);
    assert.equal(group().querySelector('[data-sample]'),null);
    t.mock.timers.reset();
    api.emit(event);
    api.connectionListener?.(false);
    assert.equal(group().querySelector('[data-sample]'),null);
    run.status=task.status='succeeded';
    Object.assign(reply,{status:'complete',text:'Done',actions:task.actions});
    await app.refresh();
    api.emit(event);
    assert.equal(group().querySelector('[data-sample]'),null);
});

for (const native of [false,true]) test('a terminal timeout describes a confirmed process stop only when recorded in '+(native?'VS Code':'Web'),async t=>{
    const api=new FixtureApi();
    api.native=native;
    const reply=api.state.conversations[0]!.messages[1]!;
    const timeout={command:'pnpm run test',interruption:'timeout' as const,outputTruncated:false};
    reply.actions=[
        {title:'run_command',kind:'command',status:'failed',terminal:{...timeout,...(native?{nativeStopConfirmed:true}:{sandboxStopConfirmed:true})}},
        {title:'run_command',kind:'command',status:'uncertain',terminal:timeout},
    ];
    const {root,setLanguage,flush}=await setup(t,api);
    const steps=()=>root.querySelectorAll('[data-message-id=m2] .progress-item');
    const intro=(index:number)=>steps()[index]!.querySelector('.progress-step')!.textContent!;
    assert.equal(steps()[0]!.querySelector('.pill')?.textContent,'Tempo scaduto');
    assert.equal(steps()[1]!.querySelector('.pill')?.textContent,'Esito incerto');
    assert.match(intro(0),/test.*scaduto.*confermato l’arresto del processo/);
    assert.doesNotMatch(intro(1),/confermato|terminato/);
    await openAction(steps()[0]!.querySelector('details.trace-tool')!);
    assert.match(steps()[0]!.textContent!,/Tempo scaduto.*Processo terminato/);
    setLanguage('en'); await flush();
    assert.equal(steps()[0]!.querySelector('.pill')?.textContent,'Timed out');
    assert.match(intro(0),/tests.*timed out.*process stopped/);
    assert.doesNotMatch(intro(1),/confirmed|process stopped/);
});
