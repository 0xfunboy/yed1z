import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureApi, runFixture, setup } from './fixtures/control-room.ts';
import { followupRequest } from '../web/chat/followup-queue.ts';

class QueueApi extends FixtureApi {
    override async request<T>(method: string, url: string, body?: any): Promise<T> {
        const queue = this.state.followupQueues!.c1!;
        if (url === '/api/conversations/c1/messages' && body.queue) {
            this.calls.push({method,path:url,body});
            queue.items.push({id:body.queue.id,text:body.text,revision:1});
            return {queued:true,id:body.queue.id} as T;
        }
        if (url.startsWith('/api/conversations/c1/queue/')) {
            this.calls.push({method,path:url,body});
            const id = url.split('/').at(-1);
            if (id === 'resume') { delete queue.paused; return {} as T; }
            const entry = queue.items.find(item=>item.id===id)!;
            if (method === 'GET') return {...entry} as T;
            if (method === 'PATCH') { entry.text=body.text; entry.revision++; }
            if (method === 'DELETE') queue.items=queue.items.filter(item=>item.id!==id);
            return {} as T;
        }
        return super.request<T>(method,url,body);
    }
}

for (const native of [false,true]) test('queue composer supports send, edit, resume and remove in ' + (native ? 'VS Code' : 'Web'), async t => {
    const api = new QueueApi(); api.native = native;
    api.state.followupQueues = {c1:{items:[]}};
    api.state.runs.push({...runFixture(),mode:'chat'});
    const {dom,root,buttonText,flush} = await setup(t,api);
    const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
    input.value='Qual è la complessità di questo algoritmo?';
    input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
    const send = root.querySelector<HTMLButtonElement>('#send')!;
    assert.equal(send.disabled,false); assert.match(send.title,/accoda|queue/i);
    const form=root.querySelector('#composer')!;
    form.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
    await flush();
    const sent=api.calls.find(call=>call.path.endsWith('/messages') && call.body?.queue);
    assert.ok(sent?.body.queue.id); assert.equal(sent.body.queue.afterRunId,'r1');
    assert.equal(input.value,'');
    const panel=root.querySelector<HTMLElement>('#followup-queue')!;
    assert.match(panel.textContent!,/complessità/);
    buttonText('Modifica',panel).click(); await flush();
    const dialog = root.querySelector<HTMLDialogElement>('dialog[open]')!;
    dialog.querySelector('textarea')!.value='Aggiungi un esempio.';
    buttonText('Salva',dialog).click(); await flush();
    assert.match(panel.textContent!,/Aggiungi un esempio/);
    api.state.followupQueues.c1!.paused='Turno interrotto'; api.emit({type:'state.changed'});
    await new Promise(resolve=>setTimeout(resolve,300)); await flush();
    assert.match(panel.textContent!,/Turno interrotto/);
    buttonText('Riprendi coda',panel).click(); await flush();
    buttonText('Rimuovi',panel).click(); await flush();
    assert.equal(panel.querySelectorAll('li').length,0);
    assert.equal(api.calls.find(call=>call.method==='DELETE' && call.path.includes('/queue/'))?.body.revision,2);

    const draft={text:'retry after a reload'};
    const first=followupRequest(dom.window,'test/reload',draft,true,'r1');
    const retry=followupRequest(dom.window,'test/reload',draft,false);
    assert.deepEqual(retry?.queue,first?.queue);
    retry!.clear(); assert.equal(followupRequest(dom.window,'test/reload',draft,false),undefined);
});

test('a draft survives a workspace change and requires an explicit destination choice before sending', async t => {
    const api = new FixtureApi();
    api.state.workbenchFeatures = {...api.state.workbenchFeatures,turnWorkspaceBinding:true};
    const {dom,root,buttonText,flush} = await setup(t,api);
    const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
    input.value='Spiegami la complessità delle ricerche.';
    input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
    api.state.projects[0].workspace='another-folder';
    api.emit({type:'state.changed'});
    await new Promise(resolve=>setTimeout(resolve,300));
    await flush();
    const composer = root.querySelector('#composer')!;
    assert.equal(root.querySelector<HTMLButtonElement>('#send')!.disabled,true);
    composer.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
    await flush();
    assert.equal(api.calls.filter(call=>call.path.endsWith('/messages')).length,0);
    assert.equal(input.value,'Spiegami la complessità delle ricerche.');
    buttonText('Usa il workspace mostrato',root.querySelector('#composer-next')!).click();
    assert.equal(root.querySelector<HTMLButtonElement>('#send')!.disabled,false);
    composer.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
    await flush();
    const submitted = api.calls.filter(call=>call.path.endsWith('/messages'));
    assert.equal(submitted.length,1);
    assert.match(submitted[0].body.expectedWorkspace,/another-folder/);
});

for(const native of [true,false]) test('status questions bypass the follow-up queue without swallowing instructions '+native,async t=>{
    const api=new QueueApi();api.native=native;
    api.state.followupQueues={c1:{items:[]}};
    const run=runFixture('executing');
    run.mode='chat';
    run.tasks[0].actions=[{id:'one',title:'download_file · /models/shard',kind:'tool',status:'running',output:'Download shard · 42.0 MiB / 100.0 MiB · 42.0% · 2.00 MiB/s',measuredAt:new Date().toISOString()}];
    api.state.runs.push(run);
    const {dom,root,flush}=await setup(t,api);
    const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;
    const submit=async(text:string)=>{
        input.value=text;input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
        root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
        await flush();
    };
    await submit('adesso ha finito ?');
    assert.ok(!api.calls.some(c=>c.path.endsWith('/messages')));
    assert.match(root.querySelector('.work-snapshot')!.textContent!,/42\.0% · 2\.00 MiB\/s · ≈ 29 s/);
    root.querySelector<HTMLDialogElement>('dialog[open]')!.close();
    await submit('Hai finito? Completa i file mancanti.');
    assert.ok(api.calls.some(c=>c.path.endsWith('/messages') && c.body?.queue));
});

for(const native of [true,false]) test('review of expired downloads prepares only an editable draft · '+native,async t=>{
    const api=new QueueApi();api.native=native;
    api.state.followupQueues={c1:{items:[]}};
    const run=runFixture('executing');
    run.mode='chat';
    run.tasks[0].actions=[
        ['a','expired','models/missing.gguf'],['b','denied','models/denied.gguf'],['c','running','models/live.gguf'],
        ['d','expired','models/old.gguf'],['e','succeeded','models/old.gguf'],['f','expired','models/…gguf']
    ].map(([id,status,path])=>({id,status,kind:'tool' as const,title:'download_file',invocation:'download_file(path="'+path+'", …)'}));
    api.state.runs.push(run);
    const {dom,root,click,flush}=await setup(t,api);
    const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;
    input.value='stato dei download';
    input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
    root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
    await flush();
    click('.work-snapshot .review-expired'); await flush();
    assert.match(input.value,/models\/missing\.gguf/);
    assert.doesNotMatch(input.value,/denied|live\.gguf|old\.gguf|…gguf/);
    assert.equal(dom.window.document.activeElement,input);
    assert.ok(!api.calls.some(c=>c.path.endsWith('/messages') || c.path.startsWith('/api/approvals/')));
});
