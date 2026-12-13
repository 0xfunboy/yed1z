import assert from 'node:assert/strict';
import test from 'node:test';
import { FixtureApi, now, runFixture, setup } from './fixtures/control-room.ts';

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
    await app.refresh();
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
    assert.match(panel().textContent!,/Confronto i test/);
    assert.equal(reply().querySelector('.message-body')?.textContent,answer.text);
    assert.equal(reply().querySelectorAll('.message-activity-panel').length,1);
    assert.equal(panel(),reply().querySelector('.message-tool-activity'));
    assert.equal(panel().querySelector('.trace-summary > .progress-step + .progress-record + .progress-step')?.textContent,'Confronto i test.');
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
    assert.deepEqual(Array.from(panel().querySelectorAll('ol.trace-summary > li.progress-step'), li=>li.textContent),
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
    assert.deepEqual(Array.from(panel.querySelectorAll('.progress-step .pill'),s=>s.textContent),
        ['Completato','Errore','Rifiutato','Esito incerto']);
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
    assert.match(panel.textContent!,/Output parziale/);
    assert.match(panel.textContent!,/Operazione non eseguita/);
    assert.doesNotMatch(panel.textContent!,/RAW|In corso|secret123|secret456/);
});

test('legacy paths display without runner metadata, preserve empty output and hide revoked actions', async t => {
    const api = new FixtureApi();
    const run = runFixture('succeeded');
    run.mode = 'chat';
    const task = run.tasks[0]!;
    run.tasks = [task];
    task.actions = [
        {title:'find_files · defi',evidenceId:'found',kind:'tool',status:'succeeded'},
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
    assert.equal(steps[0].querySelector('h3')?.textContent,'Controlli');
    assert.equal(steps[1].querySelector('ul li')?.textContent,'Sezione 2');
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
