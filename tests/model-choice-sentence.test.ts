import assert from 'node:assert/strict';
import test from 'node:test';
import { FixtureApi, now, runFixture, setup } from './fixtures/control-room.ts';

for (const native of [false,true]) test('initial model choice explains selection in the existing step in '+(native?'VS Code':'Web'),async t=>{
    const api = new FixtureApi();
    api.native = native;
    const run = runFixture('executing'), task = run.tasks[0]!;
    run.mode = 'chat';
    run.tasks = [task];
    task.status = 'running';
    task.timeline = [
        {id:'choice',at:now,afterActions:0,kind:'selection',state:'completed',model:'Atlas',reason:'Modello scelto per la conversazione.'},
        {id:'wait',at:now,afterActions:0,kind:'queue',state:'waiting',model:'Atlas'},
    ];
    const choice = task.timeline[0]!;
    api.state.runs.push(run);
    Object.assign(api.state.conversations[0]!.messages[1]!,{status:'streaming',text:'',runId:run.id});
    const {root,app,setLanguage,flush} = await setup(t,api);
    const steps = () => root.querySelector<HTMLOListElement>('[data-message-id=m2] ol.trace-summary')!;
    const intro = () => steps().querySelector<HTMLElement>('[data-step="1"] > .progress-step.progress-explanation')!;
    const details = () => steps().querySelector<HTMLDetailsElement>('[data-step="1"] > details.trace-event')!;
    assert.equal(steps().childElementCount,2);
    assert.equal(steps().querySelectorAll('.progress-explanation').length,1);
    assert.equal(intro().nextElementSibling,details());
    assert.equal(intro().getAttribute('aria-label'),'Descrizione dell’azione di YED1Z');
    assert.equal(intro().textContent,'«Atlas» è il modello scelto per questa chat.');
    assert.equal(details().open,false);
    assert.equal(details().querySelector('.pill')?.textContent,'Completato');
    assert.equal(steps().querySelector('[data-step="2"] .pill')?.textContent,'In attesa');
    assert.equal(steps().querySelector('[data-executing]'),null);
    details().querySelector('summary')!.click();
    choice.reason = 'Sviluppo · locale per preservare la quota cloud · supporto immagini · in coda';
    await app.refresh();
    assert.equal(details().open,true);
    assert.ok(details().querySelector('dl')!.textContent!.includes(choice.reason));
    assert.equal(intro().textContent,'YED1Z ha selezionato automaticamente «Atlas» per questa attività di sviluppo.');
    setLanguage('en'); await flush();
    assert.equal(intro().textContent,'YED1Z automatically selected “Atlas” for this coding task.');
    assert.equal(intro().getAttribute('aria-label'),'Action described by YED1Z');
    choice.reason = 'Modello scelto per la conversazione.';
    await app.refresh();
    assert.equal(intro().textContent,'“Atlas” is the model selected for this chat.');
    choice.reason = 'Sviluppo · UNRECOGNIZED_REASON';
    choice.model = 'Atlas <img> token=private-value';
    await app.refresh();
    assert.equal(intro().textContent,'“Atlas <img> token=[redacted]” is the initial choice for this request.');
    assert.equal(intro().querySelector('img'),null);
    delete choice.model;
    delete choice.reason;
    await app.refresh();
    assert.equal(intro().textContent,'The model name is unavailable.');
});
