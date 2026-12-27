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

for (const native of [false,true]) test('short public headings follow the prose and stay attached as a call arrives in '+(native?'VS Code':'Web'),async t=>{
    const api=new FixtureApi();
    api.native=native;
    const run=runFixture('executing'), task=run.tasks[0]!;
    run.mode='chat';
    run.tasks=[task];
    task.status='running';
    api.state.runs.push(run);
    const message=api.state.conversations[0]!.messages[1]!;
    Object.assign(message,{status:'streaming',text:'',runId:run.id,thinking:'INTERNAL'});
    const titles='**Checking project structure**\n**Reading current docs**  \n**Reviewing `fees.ts`**\n\n## Verifying formula';
    task.reasoningSummary={source:'codex',text:titles,truncated:false};
    const {app,root,setLanguage,flush}=await setup(t,api);
    const panel=()=>root.querySelector<HTMLDetailsElement>('[data-message-id=m2] details.model-progress')!;
    const details=()=>panel().querySelector<HTMLDetailsElement>('details.progress-headings')!;
    const disclosure=()=>details().querySelector('summary')!;
    assert.equal(panel().querySelectorAll('.progress-item').length,1);
    assert.equal(details().open,false);
    assert.equal(disclosure().textContent,'Titoli del modello · 4');
    assert.equal(details().querySelector('code')?.textContent,'fees.ts');
    assert.equal(details().querySelector('div')?.textContent,'Checking project structure · Reading current docs · Reviewing fees.ts · Verifying formula');
    disclosure().focus();
    disclosure().click();
    const prose='Confronto **le commissioni** con la documentazione.';
    task.reasoningSummary.text+='\n\n'+prose;
    task.actions=[{title:'read_file',kind:'tool',id:'read',status:'running',progressOffset:task.reasoningSummary.text.length,
        publicUpdate:'Reading current docs\nConfronto le commissioni con la documentazione.'}];
    await app.refresh();
    assert.equal(panel().querySelectorAll('.progress-item').length,1);
    assert.equal(details().open,true);
    assert.equal(root.ownerDocument.activeElement,disclosure());
    assert.equal(panel().querySelector('.progress-public > p:first-child strong')?.textContent,'le commissioni');
    assert.equal(panel().textContent!.split('Confronto le commissioni').length,2);
    assert.equal(panel().textContent!.split('Reading current docs').length,2);
    assert.equal(panel().querySelector('details.trace-tool[open]'),null);
    setLanguage('en'); await flush();
    assert.equal(disclosure().textContent,'Model headings · 4');
    task.actions[0]!.status='succeeded';
    run.status=task.status='succeeded';
    Object.assign(message,{status:'complete',text:'Done.',reasoningSummary:task.reasoningSummary,actions:task.actions});
    await app.refresh();
    assert.equal(panel().open,false);
    assert.equal(details().open,false);
    assert.equal(panel().querySelectorAll('.progress-item').length,1);
    assert.doesNotMatch(panel().textContent!,/INTERNAL/);
    api.state.runs=[];
    await app.refresh();
    assert.equal(panel().querySelector('.progress-step > p')?.textContent,'Confronto le commissioni con la documentazione.');
    assert.equal(panel().querySelectorAll('details.progress-headings').length,1);
});

test('a heading alone never replaces the localized action sentence or hides the next public note',async t=>{
    const api=new FixtureApi();
    const message=api.state.conversations[0]!.messages[1]!;
    const first='**Checking prerequisites**';
    const second=first+'\n\n**Looking up the file**\nControllo il file **principale**.';
    message.reasoningSummary={source:'provider-public',text:second+'\n\n**Ho concluso la verifica.**',truncated:false};
    message.actions=[
        {title:'read_file · first.ts',status:'succeeded',progressOffset:first.length,publicUpdate:'Checking prerequisites'},
        {title:'read_file · main.ts',status:'succeeded',progressOffset:second.length},
        {title:'read_file · last.ts',status:'succeeded',progressOffset:second.length},
    ];
    const {root}=await setup(t,api);
    const steps=Array.from(root.querySelectorAll('[data-message-id=m2] .progress-step'));
    assert.equal(steps.length,4);
    assert.equal(steps[0]!.querySelector('p')?.textContent,'Leggo «first.ts».');
    assert.equal(steps[0]!.querySelector('details div')?.textContent,'Checking prerequisites');
    assert.equal(steps[1]!.querySelector('p')?.textContent,'Controllo il file principale.');
    assert.equal(steps[1]!.querySelector('details div')?.textContent,'Looking up the file');
    assert.equal(steps[2]!.textContent,'Leggo «last.ts».');
    assert.equal(steps[3]!.textContent,'Ho concluso la verifica.');
    assert.equal(steps[3]!.querySelector('details'),null);
});
