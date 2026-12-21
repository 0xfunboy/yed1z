import assert from 'node:assert/strict';
import test from 'node:test';
import { FixtureApi, now, runFixture, setup } from './fixtures/control-room.ts';

for (const native of [false,true]) test('public updates appear once in the numbered steps in '+(native?'VS Code':'Web'),async t=>{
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
    const {app,root,setLanguage,flush}=await setup(t,api);
    const reply=()=>root.querySelector('[data-message-id=m2]')!;
    const steps=()=>reply().querySelector<HTMLDetailsElement>('details.model-progress')!;
    const singleList=()=>{
        assert.equal(reply().querySelector('.trace-reasoning,.reasoning-note'),null);
        assert.equal(reply().querySelectorAll('ol.trace-summary').length,1);
        assert.doesNotMatch(reply().textContent!,/INTERNAL/);
    };
    task.reasoningStartedAt=now;
    Object.assign(task,{reasoningSummary:{source:'private',text:'INTERNAL'},reasoning_content:'INTERNAL'});
    await app.refresh();
    singleList();
    task.reasoningSummary={source:'codex',text:'Controllo **il progetto**.',truncated:false};
    task.actions=[{kind:'tool',title:'read_file',status:'succeeded',publicUpdate:'Controllo il progetto.',
        progressOffset:task.reasoningSummary.text.length,output:'TOOL-ONLY'}];
    await app.refresh();
    singleList();
    assert.equal(steps().querySelector('[data-step="2"] .progress-public')?.textContent,'Controllo il progetto.');
    assert.equal(reply().textContent!.split('Controllo il progetto.').length,2);
    const updates=Array.from({length:9},(_,i)=>'Verifico il modulo numero '+(i+1)+'.');
    task.actions.push(...updates.map((publicUpdate,i)=>({kind:'tool' as const,title:'read_file',id:'read'+i,
        status:'succeeded' as const,publicUpdate,progressOffset:task.reasoningSummary!.text.length})));
    task.reasoningSummary.text+='\n\nUltima verifica.';
    await app.refresh();
    singleList();
    assert.equal(steps().querySelectorAll('.progress-item').length,12);
    assert.deepEqual([...steps().querySelectorAll('.progress-update')].map(e=>e.textContent),updates);
    for(const text of updates) assert.equal(reply().textContent!.split(text).length,2);
    setLanguage('en'); await flush();
    singleList();
    run.status=task.status='succeeded';
    Object.assign(message,{status:'complete',text:'Final answer',actions:task.actions,reasoningSummary:task.reasoningSummary,thinkingMs:1250});
    await app.refresh();
    singleList();
    assert.ok(!steps().open);
    assert.equal(reply().querySelector('.message-content')?.textContent,'Final answer');
    assert.doesNotMatch(steps().textContent!,/1\.25 s|Final answer/);
    assert.match(reply().querySelector('.measure-details')!.textContent!,/1\.25 s/);
    run.errorCode='WORKSPACE_READ_REVOKED';
    await app.refresh();
    assert.doesNotMatch(reply().textContent!,/Ultima verifica|TOOL-ONLY|INTERNAL|Verifico il modulo/);
});

test('saved action updates remain attached to their own steps without a second index',async t=>{
    const api=new FixtureApi();
    const message=api.state.conversations[0]!.messages[1]!;
    message.reasoningSummary={source:'codex',text:'<think>PRIVATE</think>',truncated:false};
    message.actions=[
        {title:'read_file',kind:'tool',status:'succeeded',publicUpdate:'Esamino il progetto.'},
        {title:'read_file',kind:'tool',status:'succeeded',publicUpdate:'<thinking>PRIVATE</thinking>'},
        {title:'list_files',kind:'tool',status:'succeeded'},
    ];
    const {root}=await setup(t,api);
    const panel=root.querySelector('details.model-progress')!;
    assert.equal(panel.querySelectorAll('.progress-item').length,3);
    assert.equal(panel.querySelector('.progress-update')?.textContent,'Esamino il progetto.');
    assert.equal(panel.querySelectorAll('.progress-explanation').length,2);
    assert.doesNotMatch(panel.textContent!,/PRIVATE|Ragionamento|Attività rilevata|Note del modello/);
    assert.equal(panel.querySelector('.trace-reasoning'),null);
});

test('a multi-line public summary and the same action update share a single step',async t=>{
    const api=new FixtureApi();
    const message=api.state.conversations[0]!.messages[1]!;
    const text='Cerco **il file**.\nControllo il contenuto.';
    message.reasoningSummary={source:'provider-public',text,truncated:false};
    message.actions=[{title:'read_file',kind:'tool',status:'succeeded',progressOffset:text.length,
        publicUpdate:'Cerco il file.\nControllo il contenuto.\nVerifico il formato.'}];
    const {root}=await setup(t,api);
    const step=root.querySelector('[data-message-id=m2] .progress-public')!;
    assert.equal(step.querySelector('strong')?.textContent,'il file');
    assert.equal(step.querySelectorAll('p').length,2);
    assert.equal(step.lastElementChild?.textContent,'Verifico il formato.');
});

test('a measured duration alone never creates an empty steps panel',async t=>{
    const api=new FixtureApi();
    const message=api.state.conversations[0]!.messages[1]!;
    Object.assign(message,{reasoningStartedAt:now,thinkingMs:1250,status:'complete'});
    const {root}=await setup(t,api);
    const reply=root.querySelector('[data-message-id=m2]')!;
    assert.equal(reply.querySelector('.trace-reasoning,.model-progress'),null);
    assert.match(reply.querySelector('.measure-details')!.textContent!,/1,25 s/);
});
