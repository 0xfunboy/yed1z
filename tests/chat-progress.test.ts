import assert from 'node:assert/strict';
import test from 'node:test';
import { FixtureApi, now, runFixture, setup } from './fixtures/control-room.ts';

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
    task.actions = [{title:'read_file',status:'succeeded'}];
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
    assert.equal(panel().parentElement,reply().querySelector('.message-tool-activity')?.parentElement);
    run.status = task.status = 'succeeded';
    answer.status = 'complete';
    answer.reasoningSummary = task.reasoningSummary;
    answer.thinkingMs = 1230;
    await app.refresh();
    assert.equal(panel().open,false);
    assert.equal(panel().hasAttribute('data-live-progress'),false);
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
        {title:'yed1z_read_file · src/app.ts',kind:'tool',status:'completed',detail:'RAW OUTPUT'},
        {title:'RAW COMMAND',kind:'command',status:'failed',terminal:{command:'RAW COMMAND',output:'RAW OUTPUT',outputTruncated:false}},
        {title:'write_file · src/index.ts',kind:'tool',status:'denied'},
        {title:'search_files · RAW QUERY',status:'running'},
        {title:'RAW STATUS',kind:'status'},
    ];
    const {root} = await setup(t,api);
    const panel = root.querySelector<HTMLDetailsElement>('[data-message-id="m2"] .model-progress')!;
    assert.equal(panel.open,false);
    assert.deepEqual(Array.from(panel.querySelectorAll('.progress-step'),s=>s.textContent),[
        'Lettura file src/app.ts OK','Comando nel terminale Errore','Scrittura file src/index.ts Accesso negato','Ricerca nel codice Esito incerto',
    ]);
    assert.doesNotMatch(panel.textContent!,/RAW|In corso/);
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
