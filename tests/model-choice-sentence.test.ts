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
    assert.equal(steps().querySelectorAll('.progress-explanation + .trace-event').length,2);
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

for (const native of [false,true]) test('every coordinator event and receipt index has its own localized description in '+(native?'VS Code':'Web'),async t=>{
    const api = new FixtureApi();
    api.native = native;
    const run = runFixture('executing'), task = run.tasks[0]!;
    run.mode = 'chat'; run.tasks = [task];
    task.status = 'running';
    task.actions = [{title:'Indice ricevute del turno',kind:'tool',status:'succeeded'}];
    const kinds = ['queue','selection','delegate','switch','resume','compact','activate','checkpoint','recover','verify'];
    task.timeline = kinds.map((kind,i)=>({
        id:'event'+i,kind,at:now,afterActions:1,model:'Atlas',state:kind==='verify'?'failed':'completed',
        title:kind==='recover'?'Revisione del piano':kind==='verify'?'Controllo delle ricevute':undefined,
        reason:'ORIGINAL_REASON'
    }));
    api.state.runs.push(run);
    const reply = api.state.conversations[0]!.messages[1]!;
    Object.assign(reply,{status:'streaming',text:'',runId:run.id});
    const {root,app,setLanguage,flush}=await setup(t,api);
    function sentences() {
        const list = root.querySelector<HTMLOListElement>('[data-message-id=m2] ol.trace-summary')!;
        assert.equal(list.childElementCount,kinds.length+1);
        assert.equal(list.querySelectorAll(':scope > li > .progress-step + .trace-event').length,kinds.length);
        return Array.from(list.children,row=>{
            const intro = row.querySelector(':scope > .progress-step')!;
            assert.equal(intro,row.firstElementChild);
            assert.match(intro.textContent!,/\w+ .+\.$/);
            assert.doesNotMatch(intro.textContent!,/ORIGINAL_REASON/);
            return intro.textContent!;
        });
    }
    const it = sentences();
    assert.match(it[0],/risultato registrato nel turno/);
    assert.match(it[2],/Atlas/);
    assert.match(it.at(-2)!,/altra strada/);
    assert.match(it.at(-1)!,/risultati dichiarati/);
    run.status = task.status = 'succeeded';
    Object.assign(reply,{status:'complete',text:'Pronto.'});
    await app.refresh();
    assert.deepEqual(sentences(),it);
    setLanguage('en'); await flush();
    const en = sentences();
    for(const [index,text] of en.entries()) assert.notEqual(text,it[index]);
    assert.match(en[0],/recorded result/);
    assert.match(en.at(-2)!,/different approach/);
    assert.match(en.at(-1)!,/reported results/);
});
