import assert from 'node:assert/strict';
import test from 'node:test';
import { FixtureApi, now, runFixture, setup } from './fixtures/control-room.ts';

test('the total includes standalone updates and turn events without counting attached prose twice', async t => {
    const api = new FixtureApi();
    const run = runFixture('executing'), task = run.tasks[0]!;
    run.mode = 'chat';
    run.tasks = [task];
    task.status = 'running';
    task.startedAt = now;
    api.state.runs.push(run);
    const answer = api.state.conversations[0]!.messages[1]!;
    Object.assign(answer,{status:'streaming',text:'',runId:run.id});
    const {app,root,setLanguage,flush} = await setup(t,api);
    const panel = () => root.querySelector<HTMLElement>('[data-message-id=m2] .model-progress')!;
    const title = () => panel().querySelector('.model-progress-title')!;
    const description = () => panel().querySelector('summary')?.getAttribute('aria-description');
    assert.equal(title().textContent,'Passaggi');
    assert.equal(panel().querySelector('summary'),null);

    task.timeline = [
        {id:'selection',kind:'selection',at:now,afterActions:0,state:'completed',model:'Atlas'},
        {id:'invalid',kind:'queue',at:now,afterActions:-1,state:'completed'},
    ];
    await app.refresh();
    assert.equal(title().textContent,'Passaggi | 1 | 1 aggiornamento');
    assert.equal(description(),'1 evento del turno');

    const intro = 'Controllo il file.\n\nLeggo i valori.';
    task.reasoningSummary = {source:'codex',text:intro+'\n\nPreparo il confronto.',truncated:false};
    task.actions = [
        {kind:'status',title:'status'},
        {kind:'tool',title:'read_file',status:'succeeded',evidenceId:'receipt',progressOffset:intro.length},
        {kind:'tool',title:'inspect_file',status:'failed',evidenceId:'failure',publicUpdate:'Controllo la cartella.'},
    ];
    run.operations = [
        {id:'linked',taskId:task.id,label:'Read',kind:'command',state:'succeeded',evidenceId:'receipt',startedAt:now,digest:'abc'},
        {id:'extra',taskId:task.id,label:'Verify',kind:'verify',state:'succeeded',evidenceId:'proof',startedAt:now,digest:'def'},
    ];
    run.status = task.status = 'succeeded';
    Object.assign(answer,{status:'complete',text:'Fatto.'});
    await app.refresh();
    assert.equal(title().textContent,'Passaggi | 5 | 3 azioni | 2 aggiornamenti');
    assert.equal(panel().querySelectorAll('li.progress-item').length,5);
    assert.equal(panel().querySelectorAll('.progress-record').length,3);
    assert.equal(title().querySelectorAll('.section-separator[aria-hidden=true]').length,3);
    assert.equal(description(),'1 nota del modello, 1 evento del turno');
    assert.equal(title().querySelector<HTMLElement>('.progress-count[title]')?.title,description());
    assert.match(panel().querySelector('.turn-collapse')!.textContent!,/Controlla il riepilogo delle attività/);

    setLanguage('en');
    await flush();
    assert.equal(title().textContent,'Steps | 5 | 3 actions | 2 updates');
    assert.equal(description(),'1 model note, 1 turn event');
    assert.match(panel().querySelector('.turn-collapse')!.textContent!,/Review the activity summary/);
});

test('mission headings retain their labels and count only the rows of each task', async t => {
    const api = new FixtureApi();
    api.native = true;
    const run = runFixture('executing');
    const chat = api.state.conversations[0]!;
    chat.messages = [chat.messages[0]!];
    chat.messages[0]!.runId = run.id;
    run.tasks[0]!.actions = [{title:'read_file',status:'succeeded',evidenceId:'ok'}];
    run.tasks[1]!.reasoningSummary = {source:'codex',text:'- First\n- Second',truncated:false};
    api.state.runs.push(run);
    const {root,setLanguage,flush} = await setup(t,api);
    setLanguage('en');
    await flush();
    const headings = [...root.querySelectorAll('.mission-turn-activity .model-progress-title')];
    assert.deepEqual(headings.map(title=>title.textContent),[
        'Steps | Analizza i requisiti | 1 | 1 action',
        'Steps | Implementa il backend | 2 | 2 updates',
    ]);
    assert.equal(headings[0]!.closest('summary')!.hasAttribute('aria-description'),false);
    assert.equal(headings[1]!.closest('summary')!.getAttribute('aria-description'),'2 model notes');
});
