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
