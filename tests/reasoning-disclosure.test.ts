import assert from 'node:assert/strict';
import test from 'node:test';
import { FixtureApi, now, runFixture, setup } from './fixtures/control-room.ts';

async function expand(card: HTMLDetailsElement) {
    const event = new Promise<void>(resolve => card.addEventListener('toggle',()=>resolve(),{once:true}));
    card.querySelector('summary')!.click();
    await event;
    assert(card.open);
}

for (const native of [false,true]) test('reasoning index follows public steps across updates, language, final answer and revocation in '+(native?'VS Code':'Web'),async t=>{
    const api=new FixtureApi();
    api.native=native;
    const run=runFixture('executing'), task=run.tasks[0]!;
    run.mode='chat';
    run.tasks=[task];
    task.status='running';
    task.timeline=[{id:'choice',at:now,afterActions:0,kind:'selection',state:'completed',model:'Atlas'}];
    api.state.runs.push(run);
    const message = api.state.conversations[0]!.messages[1]!;
    Object.assign(message,{status:'streaming',text:'',runId:run.id,thinking:'INTERNAL'});
    const {app,root,dom,setLanguage,flush}=await setup(t,api);
    const reply=()=>root.querySelector('[data-message-id=m2]')!;
    const index=()=>reply().querySelector<HTMLDetailsElement>('.trace-reasoning')!;
    const notes=()=>Array.from(index().querySelectorAll<HTMLButtonElement>('.reasoning-note'));
    assert.equal(index(),null);
    task.reasoningStartedAt=now;
    Object.assign(task,{reasoningSummary:{source:'private',text:'INTERNAL'},reasoning_content:'INTERNAL'});
    await app.refresh();
    assert.equal(index().open,false);
    await expand(index());
    assert.match(index().textContent!,/Attività rilevata.*senza fornire una sintesi pubblica/);
    assert.doesNotMatch(reply().textContent!,/INTERNAL/);
    task.reasoningSummary={source:'codex',text:'Controllo **il progetto**.',truncated:false};
    task.actions=[{kind:'tool',title:'read_file',status:'succeeded',publicUpdate:'Controllo il progetto.',
        progressOffset:task.reasoningSummary.text.length,output:'TOOL-ONLY'}];
    await app.refresh();
    assert.equal(index().open,true);
    assert.match(index().textContent!,/Sintesi del modello/);
    assert.equal(notes().length,1);
    assert.equal(notes()[0]!.textContent,'#2Controllo il progetto.');
    assert.doesNotMatch(index().textContent!,/TOOL-ONLY|Atlas|INTERNAL/);
    task.reasoningSummary.text+='\n\nVerifico il test.\n\nCorreggo la chiamata.\n\nControllo il risultato.';
    await app.refresh();
    assert.deepEqual(notes().map(n=>n.dataset.note),['3','4','5']);
    index().querySelector<HTMLButtonElement>('.reasoning-expand')!.click();
    assert.deepEqual(notes().map(n=>n.dataset.note),['2','3','4','5']);
    notes()[1]!.focus();
    task.reasoningSummary.text+='\n\nUltima verifica.';
    await app.refresh();
    assert.equal(notes().length,5);
    assert.equal(dom.window.document.activeElement,notes()[1]);
    notes()[1]!.click();
    assert.equal(dom.window.document.activeElement,reply().querySelector('[data-step="3"]'));
    setLanguage('en'); await flush();
    assert.match(index().textContent!,/Reasoning.*Model summary/);
    assert.equal(reply().querySelectorAll('ol.trace-summary > li').length,6);
    run.status=task.status='succeeded';
    Object.assign(message,{status:'complete',text:'Final answer',reasoningSummary:task.reasoningSummary,thinkingMs:1250});
    await app.refresh();
    assert(!index().open);
    assert.equal(reply().querySelector('.message-content')?.textContent,'Final answer');
    await expand(index());
    assert.match(index().textContent!,/1\.25 s/);
    assert.doesNotMatch(index().textContent!,/Final answer/);
    run.errorCode='WORKSPACE_READ_REVOKED';
    await app.refresh();
    assert.equal(index(),null);
    assert.doesNotMatch(reply().textContent!,/Ultima verifica|TOOL-ONLY|INTERNAL/);
});

test('public action notes alone do not claim a reasoning signal or include generated descriptions',async t=>{
    const api=new FixtureApi();
    const message=api.state.conversations[0]!.messages[1]!;
    message.reasoningSummary={source:'codex',text:'<think>PRIVATE</think>',truncated:false};
    message.actions=[
        {title:'read_file',kind:'tool',status:'succeeded',publicUpdate:'Esamino il progetto.'},
        {title:'read_file',kind:'tool',status:'succeeded',publicUpdate:'<thinking>PRIVATE</thinking>'},
        {title:'list_files',kind:'tool',status:'succeeded',output:'PRIVATE'},
    ];
    const {root}=await setup(t,api);
    const index=root.querySelector<HTMLDetailsElement>('.trace-reasoning')!;
    await expand(index);
    assert.match(index.textContent!,/Note del modello.*Esamino il progetto/);
    assert.equal(index.querySelectorAll('.reasoning-note').length,1);
    assert.doesNotMatch(index.textContent!,/PRIVATE|Ragionamento|Attività rilevata|list_files/);
});
