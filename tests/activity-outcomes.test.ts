import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChatMessage, ChatMessageAction, Evidence } from '../src/contracts.ts';
import { operationSummary } from '../web/chat/operation-summary.ts';
import { FixtureApi, now, runFixture, setup } from './fixtures/control-room.ts';

const message: ChatMessage = {id:'m2', role:'assistant', runId:'r1', status:'complete', createdAt:now, text:'Done.'};

test('a completed turn separates verified successes and failed attempts from its status', () => {
    const actions: ChatMessageAction[] = Array.from({length:881},(_,i) => ({
        title:'read_file', kind:'tool', status:i < 859 ? 'succeeded' : 'failed', evidenceId:'proof-' + i
    }));
    for (const en of [false,true]) {
        const summary = operationSummary({...message,actions},undefined,[],en,actions);
        assert.equal(summary.text,en ? 'Turn completed' : 'Turno completato');
        assert.equal(summary.successLabel,en ? '859 successful actions' : '859 azioni riuscite');
        assert.equal(summary.attempts.size,22);
        assert.equal(summary.recovered,0);
        assert.equal(summary.tone,'warning');
    }
});

test('missing receipts, rejected calls, interrupted commands and uncertain outcomes cannot earn a success badge', () => {
    const run = runFixture('succeeded');
    run.operations = [{id:'unknown',taskId:'t1',kind:'command',label:'command',state:'uncertain',startedAt:now,
        digest:'a'.repeat(64),evidenceId:'unknown-proof'}];
    const actions: ChatMessageAction[] = [
        {title:'run_command',id:'unknown',status:'succeeded',evidenceId:'unknown-proof'},
        {title:'read_file',status:'succeeded'},
        {title:'read_file',status:'succeeded',evidenceId:'rejected'},
        {title:'run_command',status:'completed',evidenceId:'partial',
            terminal:{command:'check',outputTruncated:false,exitCode:0,interruption:'timeout'}},
    ];
    const evidence: Evidence[] = [{id:'rejected',runId:run.id,taskId:'t1',kind:'tool',title:'read_file',ok:false,
        output:'',createdAt:now,details:{actionRejected:true}}];
    const summary = operationSummary(message,run,evidence,false,actions);
    assert.equal(summary.successLabel,undefined);
    assert.equal(summary.text,'Esito incerto | Chiamata rifiutata | Attività senza ricevuta');
    assert.equal(summary.attempts.size,1);
    assert.equal(summary.state,'uncertain');
});

for (const native of [false,true]) test('filtering jumps to the steps and preserves the local reset across refresh in ' +
    (native ? 'VS Code' : 'Web'), async t => {
    const api = new FixtureApi(), run = runFixture('succeeded');
    api.native = native;
    run.mode = 'chat';
    run.tasks = [run.tasks[0]!];
    run.tasks[0]!.actions = [
        {title:'read_file',status:'succeeded',kind:'tool',evidenceId:'one'},
        {title:'read_file',status:'failed',kind:'tool',evidenceId:'two'}
    ];
    api.state.runs.push(run);
    const answer = api.state.conversations[0]!.messages[1]!;
    Object.assign(answer,message);
    const {root,app,setLanguage,flush} = await setup(t,api);
    if (native) setLanguage('en');
    const reply = () => root.querySelector<HTMLElement>('[data-message-id=m2]')!;
    const panel = () => reply().querySelector<HTMLDetailsElement>('details.model-progress')!;
    const heading = () => panel().querySelector<HTMLElement>(':scope > summary')!;
    const activity = () => reply().querySelector<HTMLElement>('.message-operation-summary')!;
    const filter = () => activity().querySelector<HTMLButtonElement>('.activity-failures')!;
    const reset = () => panel().querySelector<HTMLButtonElement>('.activity-show-all');
    assert.equal(activity().querySelector('.operation-summary-status')?.textContent,native ? 'Turn completed' : 'Turno completato');
    assert.equal(activity().querySelector('.activity-successes')?.textContent,native ? '1 successful action' : '1 azione riuscita');
    assert.ok(activity().querySelector('.activity-successes svg'));
    assert.ok(filter().querySelector('svg'));
    assert.equal(filter().getAttribute('aria-label'),native ? '1 failed attempt' : '1 tentativo fallito');
    assert.equal(reset(),null);
    const jumps: HTMLElement[] = [];
    const elements = root.ownerDocument.defaultView!.HTMLElement.prototype;
    elements.scrollIntoView = function() { jumps.push(this); };
    filter().click();
    await flush();
    assert.equal(panel().open,true);
    assert.equal(root.ownerDocument.activeElement,heading());
    assert.equal(jumps.at(-1),heading());
    assert.equal(panel().querySelectorAll('li.progress-item:not([hidden])').length,1);
    assert.equal(reset()?.textContent,native ? 'Show all steps' : 'Mostra tutti i passaggi');
    reset()!.focus();
    const previous = jumps.length;
    answer.text = 'Done and reviewed.';
    await app.refresh();
    assert.equal(jumps.length,previous);
    assert.equal(root.ownerDocument.activeElement,reset());
    assert.equal(panel().querySelectorAll('li.progress-item:not([hidden])').length,1);
    reset()!.click();
    assert.equal(filter().getAttribute('aria-pressed'),'false');
    assert.equal(root.ownerDocument.activeElement,heading());
    assert.equal(reset(),null);
    assert.equal(panel().querySelectorAll('li.progress-item:not([hidden])').length,2);
});
