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
