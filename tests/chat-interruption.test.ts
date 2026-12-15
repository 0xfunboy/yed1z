import assert from 'node:assert/strict';
import test from 'node:test';
import { FixtureApi, now, runFixture, setup } from './fixtures/control-room.ts';

for (const native of [false, true]) test('interrupted chat requires explicit reconciliation and closure without replay in ' + (native ? 'VS Code' : 'Web'), async t => {
    const api = new FixtureApi();
    api.native = native;
    api.state.followupQueues = {c1:{items:[]}};
    const run = runFixture();
    run.mode = 'chat';
    api.state.runs.push(run);
    const answer = api.state.conversations[0]!.messages[1]!;
    Object.assign(answer, {runId:run.id, text:'', status:'streaming'});
    const {app, dom, root, flush, buttonText} = await setup(t, api);
    const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
    const stop = root.querySelector<HTMLButtonElement>('#stop')!;
    const send = root.querySelector<HTMLButtonElement>('#send')!;
    const queue = root.querySelector<HTMLElement>('#followup-queue')!;
    const next = root.querySelector<HTMLElement>('#composer-next')!;
    const draft = 'Come procediamo?';
    input.value = draft;
    input.dispatchEvent(new dom.window.Event('input', {bubbles:true}));
    assert.equal(stop.hidden, false);
    assert.match(queue.textContent!, /prossimo messaggio.*coda/);
    assert.equal(send.disabled, false);

    answer.status = 'error';
    run.status = 'interrupted';
    run.errorCode = 'EXECUTION_UNCERTAIN';
    run.error = 'Esito del comando incerto';
    run.operations = ['op1', 'op2'].map(id => ({
        id, taskId:'t2', kind:'command', label:'Controllo ' + id, digest:id, state:'uncertain', startedAt:now
    }));
    run.spec = {capturedAt:now, targetId:'coordinator', resource:{machineId:'machine',path:'C:\\work\\project'},
        routes:{primary:'qwen',reviewer:'remote'},verifyRecipeIds:[]};
    run.tasks[1]!.actions = run.operations.map(({id}) => ({
        id, kind:'command', title:'run_command', status:'uncertain',
        terminal:{command:'Get-Item ' + id, cwd:'C:\\work\\project', output:'partial', outputTruncated:true}
    }));
    answer.actions = run.tasks[1]!.actions;
    await app.refresh();
    assert.equal(stop.hidden, true);
    assert.equal(queue.hidden, true);
    assert.doesNotMatch(send.title, /accoda/i);
    assert.equal(send.disabled, true);
    assert.equal(next.hidden, false);
    assert.equal(root.querySelector('.chat-turn-resume, .chat-turn-close'),null);
    assert.match(root.querySelector('.message-operation-summary')!.textContent!, /Esito incerto.*Turno interrotto/);
    root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit', {cancelable:true}));
    stop.click();
    await flush();
    assert.ok(!api.calls.some(call => call.path.endsWith('/messages') || call.path.endsWith('/cancel')));

    api.fault = (method, path, body) => {
        if (method === 'POST' && path === '/api/runs/r1/reconcile') {
            run.operations!.find(item => item.id === body.operationId)!.state = 'reconciled';
            delete run.error;
        }
        if (method === 'POST' && path === '/api/runs/r1/cancel') run.status = 'cancelled';
        return undefined;
    };
    for (const id of ['op1', 'op2']) {
        buttonText('Verifica esito', next).click();
        const dialog = root.querySelector<HTMLDialogElement>('dialog[open]')!;
        assert.match(dialog.textContent!, new RegExp('Controllo ' + id));
        assert.ok(dialog.textContent!.includes('C:\\work\\project'));
        assert.equal(dialog.querySelector('.trace-tool-preview')!.textContent, 'Get-Item ' + id);
        const confirm = buttonText('Registra esito', dialog);
        confirm.click();
        assert.equal(api.calls.some(call => call.body?.operationId === id), false);
        dialog.querySelector('select')!.value = 'not_applied';
        dialog.querySelector('textarea')!.value = 'Verifica sul PC completata';
        dialog.querySelector<HTMLInputElement>('input[type=checkbox]')!.checked = true;
        confirm.click();
        await flush();
        assert.deepEqual(api.calls.find(call => call.body?.operationId === id)?.body,
            {operationId:id, outcome:'not_applied', note:'Verifica sul PC completata', executorStopped:true});
        assert.equal(send.disabled, true);
    }
    const summary = root.querySelector('.message-operation-summary')!;
    assert.match(summary.textContent!, /Esito verificato/);
    assert.doesNotMatch(summary.textContent!, /Esito incerto|senza ricevuta/);
    assert.equal(answer.actions[0]!.status, 'uncertain');
    buttonText('Chiudi turno', next).click();
    await flush();
    assert.equal(run.status, 'cancelled');
    assert.equal(next.hidden, true);
    assert.equal(stop.hidden, true);
    assert.equal(queue.hidden, true);
    assert.equal(send.disabled, false);
    assert.equal(input.value, draft);
    assert.ok(!api.calls.some(call => call.path.endsWith('/messages') || call.path.endsWith('/resume')));
});

function stoppedFixture(native: boolean, status: 'failed'|'paused'|'interrupted') {
    const api = new FixtureApi();
    api.native = native;
    const run = runFixture(status);
    run.mode = 'chat';
    run.permissions = {write:true,commands:true,deploy:false};
    run.errorCode = 'INFERENCE_INTERRUPTED';
    run.error = 'Limite di 128 iterazioni tool raggiunto. Controlla i passaggi.';
    const thread = api.state.conversations[0]!, [request, answer] = thread.messages;
    run.sourceMessageId = request!.id;
    run.spec = {capturedAt:now, targetId:'coordinator', resource:{machineId:'machine',path:'/workspace'},
        routes:{primary:'qwen',reviewer:'remote'},verifyRecipeIds:[]};
    if (native) run.spec.editorWorkspace = {sessionId:'old',machineIdentity:'machine',path:'/workspace',directoryIdentity:'dir'};
    run.tasks = [{...run.tasks[0]!,role:'primary',status:'failed',actions:[
        {id:'a',kind:'tool',title:'read_file',status:'succeeded',invocation:'read_file(path="a.ts")'}
    ]}];
    api.state.runs.push(run);
    request!.runId = run.id;
    Object.assign(answer!, {runId:run.id,text:'Analisi parziale del file.',status:'error',source:'model',actions:run.tasks[0]!.actions});
    return {api,run,thread,answer:answer!};
}

for (const native of [false,true]) test('explicit resume continues one reply, keeps actions and draft in '+(native?'VS Code':'Web'), async t=>{
    const {api,run,answer} = stoppedFixture(native, native ? 'interrupted' : 'paused');
    const {root,app,dom,flush} = await setup(t,api);
    const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
    input.value = 'Bozza separata';
    input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
    const resume = root.querySelector<HTMLButtonElement>('#composer-next .chat-turn-resume')!;
    const close = root.querySelector<HTMLButtonElement>('#composer-next .chat-turn-close')!;
    assert.ok(resume && close);
    assert.equal(root.querySelectorAll('.chat-turn-resume').length,1);
    assert.equal(api.calls.some(c=>c.path.endsWith('/resume')),false);
    api.fault = (method,path)=>{
        if (method === 'POST' && path === '/api/runs/r1/resume') {
            run.status = 'executing';
            delete run.error; delete run.errorCode;
            answer.interruptions = [{at:now,afterActions:1,text:answer.text}];
            answer.status = 'streaming';
            answer.text = 'Seconda parte';
            run.tasks[0]!.status = 'running';
            run.tasks[0]!.actions!.push({id:'b',kind:'tool',title:'read_file',status:'succeeded',invocation:'read_file(path="b.ts")'});
        }
        return undefined;
    };
    resume.click(); resume.click(); close.click();
    await flush();
    const posts = api.calls.filter(c=>c.method==='POST' && /\/(resume|cancel|messages)$/.test(c.path));
    assert.equal(posts.length,1);
    assert.equal(posts[0]!.path,'/api/runs/r1/resume');
    assert.deepEqual(posts[0]!.body,{expectedUpdatedAt:now,permissions:{write:false,commands:false},
        ...(native ? {editorScope:null,editorProjectId:'p1',editorConversationId:'c1'} : {})});
    assert.equal(root.querySelector('.chat-turn-resume,.chat-turn-close,.chat-failure'),null);
    assert.equal(root.querySelectorAll('.message.assistant.pending[data-message-id=m2]').length,1);
    assert.equal(root.querySelectorAll('details.trace-tool').length,2);
    const fragment = root.querySelector<HTMLDetailsElement>('.partial-answer')!;
    assert.equal(fragment.open,false);
    assert.match(fragment.textContent!,/Risposta parziale dopo 1 azione.*Analisi parziale del file/);
    run.status = 'succeeded';
    run.tasks[0]!.status = 'succeeded';
    answer.status = 'complete';
    answer.text = 'Risposta finale';
    await app.refresh();
    assert.equal(root.querySelectorAll('.message.assistant').length,1);
    assert.equal(root.querySelectorAll('details.trace-tool').length,2);
    assert.equal(root.querySelector('.message.assistant .message-content')!.textContent,'Risposta finale');
    assert.equal(input.value,'Bozza separata');
});

test('a settled limit only offers inline resume on the latest reply and refreshes after a conflict', async t=>{
    const {api,run,thread} = stoppedFixture(false,'failed');
    run.budget.callsUsed = run.budget.maxModelCalls;
    const {root,app,flush} = await setup(t,api);
    const notice = root.querySelector('.chat-failure')!;
    assert.match(notice.textContent!,/128 iterazioni tool/);
    assert.match(notice.textContent!,/nuovo budget/);
    assert.equal(root.querySelector('#composer-next .chat-turn-resume,.chat-turn-close'),null);
    api.fault = (method,path)=>{
        if (method === 'POST' && path.endsWith('/resume')) {
            run.updatedAt = '2026-12-01T10:00:00.000Z';
            return new Error('Turno aggiornato in un’altra finestra');
        }
        return undefined;
    };
    notice.querySelector<HTMLButtonElement>('.chat-turn-resume')!.click();
    await flush();
    assert.match(root.textContent!,/Turno aggiornato in un’altra finestra/);
    assert.equal(root.querySelector<HTMLButtonElement>('.chat-turn-resume')!.disabled,false);
    thread.messages.push({id:'m3',role:'user',text:'Nuova richiesta',createdAt:now});
    await app.refresh();
    assert.equal(root.querySelector('.chat-turn-resume'),null);
    assert.equal(api.calls.filter(c=>c.path.endsWith('/resume')).length,1);
});

test('a queued turn interrupted before its first reply can resume without manufacturing a reply', async t=>{
    const {api,run,thread} = stoppedFixture(false,'interrupted');
    thread.messages.pop();
    run.tasks = [];
    const {root,app} = await setup(t,api);
    assert.ok(root.querySelector('#composer-next .chat-turn-resume'));
    assert.equal(root.querySelector('.message.assistant'),null);
    run.spec!.editorWorkspace = {sessionId:'old',machineIdentity:'machine',path:'/workspace',directoryIdentity:'dir'};
    await app.refresh();
    assert.equal(root.querySelector('.chat-turn-resume'),null);
    assert.match(root.querySelector('#composer-next')!.textContent!,/cartella originale in VS Code/);
    assert.ok(root.querySelector('#composer-next .chat-turn-close'));
});

for (const previous of [false,true]) test('automatic editor resume respects the original command permission ' + previous, async t=>{
    const {api,run} = stoppedFixture(true,'interrupted');
    run.permissions.commands = previous;
    api.state.workbenchFeatures = {workspaceGit:false,catalogRefresh:false,editorWorkspace:true,editorSessions:true};
    const project = api.state.projects[0]!;
    delete project.targetId; delete project.workspace;
    project.editorFolder = {path:'/workspace',host:'Desktop'};
    Object.assign(api,{onHost(listener:(host:unknown)=>void) {
        listener({endpoint:'https://yed1z.ai',host:'Desktop',trusted:true,localFolderPicker:true,
            folders:[{name:'project',path:'/workspace',scheme:'file'}]});
        return ()=>{};
    }});
    const {root,dom,flush,buttonText} = await setup(t,api,undefined,'#view=control&project=p1&conversation=c1');
    const approval = root.querySelector<HTMLSelectElement>('#approval-mode')!;
    approval.value = 'automatic';
    approval.dispatchEvent(new dom.window.Event('change'));
    buttonText('Attiva',root.querySelector('dialog.automatic-approval-dialog[open]')!).click();
    root.querySelector<HTMLButtonElement>('.chat-turn-resume')!.click();
    await flush();
    const body = api.calls.find(c=>c.path.endsWith('/resume'))!.body;
    assert.deepEqual(body.permissions,{write:true,commands:previous});
    assert.equal(body.editorScope,null);
    assert.deepEqual(body.editorAutomatic, previous ? {path:'/workspace'} : undefined);
});

test('existing follow-ups remain editable and paused until the interrupted chat is closed', async t => {
    const api = new FixtureApi();
    const run = runFixture('interrupted');
    run.mode = 'chat';
    api.state.runs.push(run);
    api.state.followupQueues = {c1:{items:[{id:'q1',revision:1,text:'Bozza in attesa'}], paused:'Turno interrotto'}};
    const {root,app,buttonText} = await setup(t, api);
    const panel = root.querySelector<HTMLElement>('#followup-queue')!;
    assert.match(panel.textContent!, /Bozza in attesa/);
    assert.doesNotMatch(panel.textContent!, /Riprendi coda/);
    assert.ok(buttonText('Modifica', panel));
    assert.ok(buttonText('Rimuovi', panel));
    run.status = 'cancelled';
    await app.refresh();
    assert.ok(buttonText('Riprendi coda', panel));
    assert.ok(!api.calls.some(call => call.path.endsWith('/resume')));
});

test('a failed command with a final result leaves the composer ready for a new direct message', async t => {
    const api = new FixtureApi();
    const run = runFixture('failed');
    run.mode = 'chat';
    run.operations = [{id:'op',taskId:'t1',state:'failed',kind:'command',label:'Controllo',digest:'op',startedAt:now}];
    api.state.runs.push(run);
    api.state.followupQueues = {c1:{items:[]}};
    const {dom,root,flush} = await setup(t, api);
    const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
    input.value = 'Spiega il risultato.';
    input.dispatchEvent(new dom.window.Event('input', {bubbles:true}));
    for (const id of ['stop', 'composer-next', 'followup-queue']) assert.equal(root.querySelector<HTMLElement>('#' + id)!.hidden, true);
    root.querySelector<HTMLButtonElement>('#send')!.click();
    await flush();
    const sent = api.calls.filter(call => call.path.endsWith('/messages'));
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.body.queue, undefined);
});
