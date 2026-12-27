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
    assert.equal(step.querySelectorAll('p').length,1);
    assert.equal(step.lastElementChild?.textContent,'Cerco il file. Controllo il contenuto. Verifico il formato.');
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

for (const native of [false,true]) test('short public headings stay visible in source order as a call arrives in '+(native?'VS Code':'Web'),async t=>{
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
    task.reasoningSummary={source:'codex',text:'**Checking project structure**',truncated:false};
    const {app,root,setLanguage,flush}=await setup(t,api);
    const panel=()=>root.querySelector<HTMLDetailsElement>('[data-message-id=m2] details.model-progress')!;
    const headings=()=>Array.from(panel().querySelectorAll('ul.progress-headings > li'),li=>li.textContent);
    assert.equal(panel().querySelector('p.progress-heading')?.textContent,'Checking project structure');
    assert.equal(panel().querySelector('.progress-step :is(strong,details,ul)'),null);
    task.reasoningSummary.text=titles;
    await app.refresh();
    assert.equal(panel().querySelectorAll('.progress-item').length,1);
    const labels=['Checking project structure','Reading current docs','Reviewing fees.ts','Verifying formula'];
    assert.deepEqual(headings(),labels);
    assert.equal(panel().querySelector('.progress-headings code')?.textContent,'fees.ts');
    assert.equal(panel().querySelector('.progress-step details'),null);
    const prose='Confronto **le commissioni** con la documentazione.';
    task.reasoningSummary.text+='\n\n'+prose;
    task.actions=[{title:'read_file',kind:'tool',id:'read',status:'running',progressOffset:task.reasoningSummary.text.length,
        publicUpdate:'Reading current docs\nConfronto le commissioni con la documentazione.'}];
    await app.refresh();
    assert.equal(panel().querySelectorAll('.progress-item').length,1);
    assert.deepEqual(headings(),labels);
    assert.ok(panel().querySelector('.progress-public > ul:first-child + p strong'));
    assert.equal(panel().textContent!.split('Confronto le commissioni').length,2);
    assert.equal(panel().textContent!.split('Reading current docs').length,2);
    assert.equal(panel().querySelector('details.trace-tool[open]'),null);
    setLanguage('en'); await flush();
    assert.deepEqual(headings(),labels);
    task.actions[0]!.status='succeeded';
    run.status=task.status='succeeded';
    Object.assign(message,{status:'complete',text:'Done.',reasoningSummary:task.reasoningSummary,actions:task.actions});
    await app.refresh();
    assert.equal(panel().open,false);
    assert.deepEqual(headings(),labels);
    assert.equal(panel().querySelectorAll('.progress-item').length,1);
    assert.doesNotMatch(panel().textContent!,/INTERNAL/);
    api.state.runs=[];
    await app.refresh();
    assert.equal(panel().querySelector('.progress-step > p')?.textContent,'Confronto le commissioni con la documentazione.');
    assert.deepEqual(headings(),labels);
    assert.equal(panel().querySelector('.progress-step details'),null);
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
    assert.equal(steps[0]!.querySelector('p:last-child')?.textContent,'Leggo «first.ts».');
    assert.equal(steps[0]!.querySelector('p.progress-heading')?.textContent,'Checking prerequisites');
    assert.equal(steps[1]!.querySelector('p:last-child')?.textContent,'Controllo il file principale.');
    assert.equal(steps[1]!.querySelector('p.progress-heading')?.textContent,'Looking up the file');
    assert.equal(steps[2]!.textContent,'Leggo «last.ts».');
    assert.equal(steps[3]!.textContent,'Ho concluso la verifica.');
    assert.equal(steps[3]!.querySelector('details'),null);
});

test('mixed public notes retain order, adjacent deduplication and separate heading runs',async t=>{
    const api=new FixtureApi();
    const message=api.state.conversations[0]!.messages[1]!;
    const text='Controllo **il server**.\n\nVerifico il registro.\n**Reading logs**\n**Reading logs**\n**Checking status**\nIl server risponde.\n\nReading logs\nTesting backups\nTutto pronto.';
    message.reasoningSummary={source:'codex',text,truncated:false};
    const {root}=await setup(t,api);
    const step=root.querySelector('[data-message-id=m2] .progress-public')!;
    assert.deepEqual([...step.children].map(c=>c.tagName),['P','UL','P','UL','P']);
    assert.equal(step.firstChild?.textContent,'Controllo il server. Verifico il registro.');
    assert.equal(step.querySelector('strong')?.textContent,'il server');
    assert.deepEqual([...step.querySelectorAll('li')].map(li=>li.textContent),
        ['Reading logs','Checking status','Reading logs','Testing backups']);
    assert.equal(step.lastChild?.textContent,'Tutto pronto.');
    assert.equal(message.reasoningSummary.text,text);
});

test('long public prose breaks between sentences and preserves words at the paragraph limit',async t=>{
    const api=new FixtureApi();
    const message=api.state.conversations[0]!.messages[1]!;
    const lines=['A'.repeat(309)+'.','Verifiche.', 'Dati verificati. '.repeat(44).trim(), 'Finito.'];
    message.reasoningSummary={source:'codex',text:lines.join('\n\n'),truncated:false};
    const {root}=await setup(t,api);
    const step=root.querySelector('[data-message-id=m2] .progress-public')!;
    const paragraphs=Array.from(step.querySelectorAll('p'),p=>p.textContent!.trim());
    assert.ok(paragraphs.length>=4);
    assert.ok(paragraphs.every(p=>p.endsWith('.') && p.length<=320));
    assert.equal(paragraphs.join(' '),lines.join(' '));
    assert.equal(step.querySelector('ul'),null);
});

test('ordinary line wraps stay prose and action-only titles never cross a tool boundary',async t=>{
    const api=new FixtureApi();
    const message=api.state.conversations[0]!.messages[1]!;
    const text='Controllo il server\ne i backup.  \nVerifico i file.';
    message.reasoningSummary={source:'provider-public',text,truncated:false};
    message.actions=[
        {title:'read_file',status:'succeeded',progressOffset:text.length},
        {title:'list_files',status:'succeeded',progressOffset:text.length,publicUpdate:'Checking files\nReviewing results'},
        {title:'list_files',status:'succeeded',progressOffset:text.length,publicUpdate:'Checking status'},
    ];
    const {root}=await setup(t,api);
    const steps=Array.from(root.querySelectorAll('[data-message-id=m2] .progress-step'));
    assert.equal(steps[0]!.textContent,'Controllo il server e i backup. Verifico i file.');
    assert.equal(steps[0]!.querySelector('ul'),null);
    assert.deepEqual([...steps[1]!.querySelectorAll('li')].map(i=>i.textContent),['Checking files','Reviewing results']);
    assert.equal(steps[2]!.textContent,'Checking status');
    assert.equal(steps[2]!.querySelector('ul'),null);
});
