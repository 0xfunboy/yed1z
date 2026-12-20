import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureApi, runFixture, setup } from './fixtures/control-room.ts';
import { asksForWorkStatus, transferSample } from '../web/chat/work-status.ts';

const measuredAt='2026-03-01T10:00:00Z',now=Date.parse(measuredAt);
const transfer={id:'one',title:'download_file · /models/shard',kind:'tool' as const,status:'running',measuredAt,
    output:'Download shard · 31029 / 414492791868 byte ricevuti'};

test('transfer samples distinguish new bytes, resume, backoff and verification from successful publication',()=>{
    const sample=(output:string,en=false,at=now)=>transferSample({...transfer,output:'Download shard · '+output},en,at);
    assert.equal(transferSample(transfer,false,now),'30.3 KiB / 386.03 GiB · <0.1%');
    assert.equal(sample('31029 / 414492791868 byte ricevuti · <0.1%'),'30.3 KiB / 386.03 GiB · <0.1%');
    assert.equal(sample('1 byte ricevuti'),'1 B');
    assert.equal(sample('99999 / 100000 byte ricevuti'),'97.7 KiB / 97.7 KiB · >99.9%');
    assert.equal(sample('100001 / 100000 byte ricevuti'),undefined);
    assert.equal(sample('verifica SHA-256 su disco · 31029 byte'),'Verifica SHA-256 su disco · 30.3 KiB');
    assert.equal(sample('verifica SHA-256 su disco · 31029 byte',true),'Verifying SHA-256 on disk · 30.3 KiB');
    assert.equal(transferSample({...transfer,output:'SHA-256 · 1024 / 31029 byte'},true,now),'SHA-256 · 1.0 KiB / 30.3 KiB');
    assert.equal(sample('verifica di 31029 byte prima della ripresa',true),'Checking partial file before resuming · 30.3 KiB');
    assert.equal(sample('nuovo tentativo tra 10 s · 31029 byte ricevuti',false,now+3000),'Nuovo tentativo previsto tra 7 s · 30.3 KiB');
    assert.equal(sample('nuovo tentativo tra 10 s · 31029 byte ricevuti',true,now+60_000),'Retry scheduled · 30.3 KiB · last reading 60 s ago');
    assert.equal(transferSample({...transfer,status:'failed'}),undefined);
});

test('only pure progress questions offer an immediate snapshot',()=>{
    for (const text of ['come va hai finito ?', 'Come va, hai finito?', 'Come va? Hai finito?', 'come procede', 'how is it going?']) assert.ok(asksForWorkStatus(text),text);
    for (const text of ['Come va? Verifica il file.', 'Hai finito? Prosegui.', 'Come va il download? controlla i log']) assert.ok(!asksForWorkStatus(text),text);
});

for (const native of [true,false]) test('live server transfers show evidence and closed chats forward fresh questions · '+(native?'VS Code':'web'),async t=>{
    const api=new FixtureApi();api.native=native;
    api.state.followupQueues={c1:{items:[]}};
    const run=runFixture('executing');
    run.mode='chat';
    run.spec={capturedAt:measuredAt,serverId:'qa',routes:api.state.projects[0]!.routes,verifyRecipeIds:[]};
    run.tasks[0]!.actions=[
        {...transfer,measuredAt:new Date().toISOString()},
        {...transfer,id:'two',title:'download_file · /models/other',status:'succeeded',evidenceId:'checked',output:undefined,
            observation:{fileChange:'unchanged',fileBytes:1048576,checksumVerified:true}},
        {...transfer,id:'three',title:'download_file · /models/file',status:'succeeded',evidenceId:'new-file',output:undefined,
            observation:{fileChange:'created',fileBytes:2097152,checksumVerified:true}}
    ];
    api.state.runs.push(run);
    const {app,dom,root,flush,setLanguage}=await setup(t,api);
    const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;
    const type=(text:string)=>{
        input.value=text;
        input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
        return root.querySelector<HTMLButtonElement>('#send')!.title;
    };
    assert.equal(type('come va hai finito ?'),'Mostra stato del lavoro');
    root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
    await flush();
    assert.ok(!api.calls.some(c=>c.path.endsWith('/messages')));
    const snapshot=root.querySelector('.work-snapshot')!.textContent!;
    assert.match(snapshot,/Download completati · 2\/3/u);
    assert.match(snapshot,/In corso ≈ 30.3 KiB · Salvati 2.0 MiB · SHA-256 verificato · 3.0 MiB/u);
    assert.match(snapshot,/proseguono sul server se chiudi il terminale/u);
    assert.match(snapshot,/<0\.1%/u);
    root.querySelector<HTMLDialogElement>('dialog[open]')!.close();
    run.status='succeeded';
    await app.refresh();
    assert.notEqual(type('come va hai finito ?'),'Mostra stato del lavoro');
    assert.equal(type('stato dei download'),'Mostra stato del lavoro');
    run.tasks[0]!.actions=[{...transfer,title:'run_command',kind:'command'}];
    run.status='executing';
    await app.refresh();
    setLanguage('en'); await flush();
    assert.equal(type('download status'),'Queue message');
});
