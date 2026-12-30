import assert from 'node:assert/strict';
import test from 'node:test';
import { FixtureApi, now, runFixture, setup } from './fixtures/control-room.ts';
import { ApiError } from '../web/api.ts';

function openOptionalVerification(root: ParentNode) {
    assert.equal(root.querySelector('#composer-next .chat-turn-verify, .message-operation-summary .chat-turn-verify'),null);
    const details=root.querySelector<HTMLDetailsElement>('.message.assistant details.chat-operation-details')!;
    assert.equal(details.open,false);
    details.querySelector('summary')!.click();
    assert.equal(details.open,true);
    details.querySelector<HTMLButtonElement>('.chat-turn-verify')!.click();
    return root.querySelector<HTMLDialogElement>('dialog[open]')!;
}

for (const native of [false, true]) test('uncertain effects can be verified without blocking new requests in ' + (native ? 'VS Code' : 'Web'), async t => {
    const api = new FixtureApi();
    api.native = native;
    api.state.followupQueues = {c1:{items:[]}};
    const run = runFixture();
    run.mode = 'chat';
    api.state.runs.push(run);
    const answer = api.state.conversations[0]!.messages[1]!;
    Object.assign(answer, {runId:run.id, text:'', status:'streaming'});
    const {app, dom, root, flush, buttonText} = await setup(t, api);
    const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
    const stop = root.querySelector<HTMLButtonElement>('#stop')!;
    const send = root.querySelector<HTMLButtonElement>('#send')!;
    const queue = root.querySelector<HTMLElement>('#followup-queue')!;
    const next = root.querySelector<HTMLElement>('#composer-next')!;
    const draft = 'Come procediamo?';
    input.value = draft;
    input.dispatchEvent(new dom.window.Event('input', {bubbles:true}));
    assert.equal(stop.hidden, false);
    assert.match(queue.textContent!, /prossimo messaggio.*coda/);
    assert.equal(send.disabled, false);

    answer.status = 'error';
    run.status = 'interrupted';
    run.errorCode = 'EXECUTION_UNCERTAIN';
    run.error = 'Esito del comando incerto. Verifica lo stato prima di continuare.';
    run.operations = ['op1', 'op2'].map(id => ({
        id, taskId:'t2', kind:'command', label:'Controllo ' + id, digest:id, state:'uncertain', startedAt:now
    }));
    run.spec = {capturedAt:now, targetId:'coordinator', resource:{machineId:'machine',path:'C:\\work\\project'},
        routes:{primary:'qwen',reviewer:'remote'},verifyRecipeIds:[]};
    run.tasks[1]!.actions = run.operations.map(({id}) => ({
        id, kind:'command', title:'run_command', status:'uncertain',
        terminal:{command:'Get-Item ' + id, cwd:'C:\\work\\project', output:'partial', outputTruncated:true}
    }));
    answer.actions = run.tasks[1]!.actions;
    await app.refresh();
    assert.equal(stop.hidden, true);
    assert.equal(queue.hidden, true);
    assert.doesNotMatch(send.title, /accoda/i);
    assert.equal(send.disabled, false);
    assert.equal(next.hidden, false);
    assert.equal(root.querySelector('.chat-turn-resume'),null);
    assert.ok(next.querySelector('.chat-turn-close'));
    assert.match(next.textContent!,/Puoi inviare una nuova richiesta.*non ripeterà l’operazione/);
    assert.doesNotMatch(next.textContent!,/Verifica esito/);
    assert.equal(next.querySelectorAll('button').length,1);
    assert.match(root.querySelector('.message-operation-summary')!.textContent!, /Esito incerto.*Turno interrotto/);
    assert.match(root.querySelector('.chat-failure')!.textContent!,/non ha confermato l’esito del comando/);
    assert.doesNotMatch(root.textContent!,/Verifica lo stato prima di continuare/);
    stop.click();
    await flush();
    assert.ok(!api.calls.some(call => call.path.endsWith('/messages') || call.path.endsWith('/cancel')));

    api.fault = (method, path, body) => {
        if (method === 'POST' && path === '/api/runs/r1/reconcile') {
            run.operations!.find(item => item.id === body.operationId)!.state = 'reconciled';
            delete run.error;
        }
        if (method === 'POST' && path === '/api/runs/r1/cancel') run.status = 'cancelled';
        return undefined;
    };
    for (const id of ['op1', 'op2']) {
        const dialog = openOptionalVerification(root);
        assert.match(dialog.textContent!, new RegExp('Controllo ' + id));
        assert.ok(dialog.textContent!.includes('C:\\work\\project'));
        assert.equal(dialog.querySelector('.trace-tool-preview')!.textContent, 'Get-Item ' + id);
        const confirm = buttonText('Registra esito', dialog);
        assert.equal(dialog.querySelector('select')!.value,'');
        confirm.click();
        assert.match(dialog.querySelector('[role=alert]')!.textContent!,/Scegli un esito/);
        assert.equal(api.calls.some(call => call.body?.operationId === id), false);
        dialog.querySelector('select')!.value = 'not_applied';
        dialog.querySelector('textarea')!.value = '    bho    ';
        dialog.querySelector<HTMLInputElement>('input[type=checkbox]')!.checked = true;
        confirm.click();
        assert.match(dialog.querySelector('[role=alert]')!.textContent!,/almeno 8 caratteri/);
        assert.equal(api.calls.some(call => call.body?.operationId === id), false);
        dialog.querySelector('textarea')!.value = 'Verifica sul PC completata';
        dialog.querySelector<HTMLInputElement>('input[type=checkbox]')!.checked = false;
        confirm.click();
        assert.match(dialog.querySelector('[role=alert]')!.textContent!,/esecutore/);
        assert.equal(api.calls.some(call => call.body?.operationId === id), false);
        dialog.querySelector<HTMLInputElement>('input[type=checkbox]')!.checked = true;
        confirm.click();
        await flush();
        assert.deepEqual(api.calls.find(call => call.body?.operationId === id)?.body,
            {operationId:id, outcome:'not_applied', note:'Verifica sul PC completata', executorStopped:true});
        assert.equal(send.disabled, id === 'op2');
    }
    const summary = root.querySelector('.message-operation-summary')!;
    assert.match(summary.textContent!, /Esito verificato/);
    assert.doesNotMatch(summary.textContent!, /Esito incerto|senza ricevuta/);
    assert.equal(root.querySelector('.chat-operation-details'),null);
    assert.equal(answer.actions[0]!.status, 'uncertain');
    buttonText('Chiudi turno', next).click();
    await flush();
    assert.equal(run.status, 'cancelled');
    assert.equal(next.hidden, true);
    assert.equal(stop.hidden, true);
    assert.equal(queue.hidden, true);
    assert.equal(send.disabled, false);
    assert.equal(input.value, draft);
    assert.ok(!api.calls.some(call => call.path.endsWith('/messages') || call.path.endsWith('/resume')));
});

function stoppedFixture(native: boolean, status: 'failed'|'paused'|'interrupted') {
    const api = new FixtureApi();
    api.native = native;
    const run = runFixture(status);
    run.mode = 'chat';
    run.permissions = {write:true,commands:true,deploy:false};
    run.errorCode = 'INFERENCE_INTERRUPTED';
    run.error = 'Limite di 128 iterazioni tool raggiunto. Controlla i passaggi.';
    const thread = api.state.conversations[0]!, [request, answer] = thread.messages;
    run.sourceMessageId = request!.id;
    run.spec = {capturedAt:now, targetId:'coordinator', resource:{machineId:'machine',path:'/workspace'},
        routes:{primary:'qwen',reviewer:'remote'},verifyRecipeIds:[]};
    if (native) run.spec.editorWorkspace = {sessionId:'old',machineIdentity:'machine',path:'/workspace',directoryIdentity:'dir'};
    run.tasks = [{...run.tasks[0]!,role:'primary',status:'failed',actions:[
        {id:'a',kind:'tool',title:'read_file',status:'succeeded',invocation:'read_file(path="a.ts")'}
    ]}];
    api.state.runs.push(run);
    request!.runId = run.id;
    Object.assign(answer!, {runId:run.id,text:'Analisi parziale del file.',status:'error',source:'model',actions:run.tasks[0]!.actions});
    return {api,run,thread,answer:answer!};
}

function interruptedDownload(native:boolean) {
    const fixture = stoppedFixture(native,'interrupted');
    const {api,run,answer} = fixture;
    const task = run.tasks[0]!;
    const label='download_file(path="models/model.gguf")';
    run.errorCode='EXECUTION_UNCERTAIN';
    run.error='Esito del download da verificare';
    run.operations=[{id:'d1',taskId:task.id,state:'uncertain',kind:'write',label,digest:'d1',startedAt:now}];
    task.actions=[{id:'d1',kind:'tool',title:'download_file',status:'uncertain',invocation:label}];
    answer.actions=task.actions;
    api.state.followupQueues={c1:{items:[]}};
    return fixture;
}

const packingError = 'Le istruzioni obbligatorie, gli argomenti e le ricevute correnti superano il budget. Nessuna nuova inferenza è stata inviata.';
const wrappedPackingError = 'Attività interrotta dopo output o operazioni sul workspace. Risultati ed evidenze conservati; nessuna ripetizione automatica. Verifica prima di riprendere. '+packingError;

for (const native of [false,true]) for (const legacy of [false,true]) test(
    (legacy?'legacy':'current')+' context limit shows saved results without replay in '+(native?'VS Code':'Web'), async t=>{
    const {api,run,answer} = stoppedFixture(native,legacy?'interrupted':'failed');
    run.errorCode = legacy ? 'INFERENCE_INTERRUPTED' : 'CONTEXT';
    run.error = legacy ? wrappedPackingError : packingError;
    run.tasks[0]!.evidenceIds = ['ev_read'];
    run.tasks[0]!.actions![0]!.evidenceId = 'ev_read';
    answer.text = run.error;
    const {root,setLanguage} = await setup(t,api);
    const notice = () => root.querySelector('.chat-failure')!;
    assert.equal(notice().querySelector('strong')!.textContent,'Limite di contesto raggiunto');
    assert.match(notice().textContent!,/risultati salvati in Passaggi/);
    assert.doesNotMatch(root.querySelector('.message.assistant')!.textContent!,/superano il budget|nessuna ripetizione automatica/);
    assert.ok(root.querySelector(legacy?'#composer-next .chat-turn-resume':'.chat-failure .chat-turn-resume'));
    setLanguage('en');
    assert.equal(notice().querySelector('strong')!.textContent,'Context limit reached');
    assert.match(notice().textContent!,/recorded results in Steps/);
    assert.ok(!api.calls.some(call=>call.method==='POST' && /\/(messages|resume|cancel|reconcile)$/.test(call.path)));
});

test('an oversized initial request gives context advice without promising a saved step',async t=>{
    const {api,run,answer} = stoppedFixture(false,'failed');
    run.errorCode = 'CONTEXT';
    run.error = 'Richiesta oltre il budget di contesto.';
    delete run.tasks[0]!.actions;
    delete answer.actions;
    answer.text = '';
    const {root,setLanguage} = await setup(t,api);
    assert.match(root.querySelector('.chat-failure')!.textContent!,/Accorcia la richiesta/);
    setLanguage('en');
    assert.match(root.querySelector('.chat-failure')!.textContent!,/Shorten the request/);
    assert.equal(root.querySelector('.chat-turn-resume'),null);
});

test('context advice never masks a different interruption or an uncertain operation',async t=>{
    const {api,run,answer} = stoppedFixture(false,'interrupted');
    run.error = wrappedPackingError+' Verifica ancora necessaria.';
    answer.text = wrappedPackingError;
    const {root,app} = await setup(t,api);
    const title = () => root.querySelector('.chat-failure strong')!.textContent;
    assert.equal(title(),'La risposta si è interrotta');
    run.error = wrappedPackingError;
    run.operations = interruptedDownload(false).run.operations;
    await app.refresh();
    assert.equal(title(),'La risposta si è interrotta');
    assert.equal(root.querySelector('.chat-turn-resume'),null);
});

for (const native of [false,true]) test('a fresh message bypasses a stopped uncertain turn without queuing, resuming or confirming in '+(native?'VS Code':'Web'), async t=>{
    const {api,run} = interruptedDownload(native);
    if (native) delete api.state.followupQueues;
    const {root,dom,flush} = await setup(t,api);
    const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;
    input.value='Controlla lo stato delle altre attività.';
    input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
    assert.equal(root.querySelector('#composer-next .chat-turn-verify, .chat-operation-details[open], dialog[open]'),null);
    const send=root.querySelector<HTMLButtonElement>('#send')!;
    assert.equal(send.disabled,false);
    send.click();
    await flush();
    const posts=api.calls.filter(c=>c.method==='POST' && /\/(resume|cancel|reconcile|messages)$/.test(c.path));
    assert.equal(posts.length,1);
    assert.equal(posts[0]!.path,'/api/conversations/c1/messages');
    assert.equal(posts[0]!.body.text,'Controlla lo stato delle altre attività.');
    assert.equal(posts[0]!.body.queue,undefined);
    assert.equal(run.operations![0]!.state,'uncertain');
});

for (const closed of [false,true]) test('only an authorized owner can access optional outcome verification, closed='+closed,async t=>{
    const {api,run}=interruptedDownload(false);
    if (closed) run.status='cancelled';
    const {root,app}=await setup(t,api);
    assert.ok(root.querySelector('details.chat-operation-details:not([open]) .chat-turn-verify'));
    run.ownerId='another-user';
    await app.refresh();
    assert.equal(root.querySelector('.chat-turn-verify'),null);
    run.ownerId=api.state.user.id;
    api.state.user.role='member';
    await app.refresh();
    assert.equal(root.querySelector('.chat-turn-verify'),null);
});

for (const native of [false,true]) for (const closed of [false,true]) test('editing a request with an uncertain receipt offers an explicit new message in '+(native?'VS Code':'Web')+' '+(closed?'after closing':'while interrupted'), async t=>{
    const {api,run,thread}=interruptedDownload(native);
    if(closed) run.status='cancelled';
    api.state.workbenchFeatures={...api.state.workbenchFeatures,messageEditing:true};
    const {root,dom,click,flush,buttonText}=await setup(t,api);
    const draft=root.querySelector<HTMLTextAreaElement>('#message-input')!;
    draft.value='Da conservare';
    draft.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
    click('.chat-message-edit');
    const dialog=root.querySelector<HTMLDialogElement>('.message-rewrite-dialog[open]')!;
    assert.match(dialog.textContent!,/turno originale e le ricevute resteranno in chat/);
    const save=buttonText('Invia come nuovo messaggio',dialog);
    assert.equal(save.disabled,true);
    const edit=dialog.querySelector('textarea')!;
    edit.value='Elenca le verifiche da fare prima di riprovare.';
    edit.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
    save.click(); await flush();
    const posts=api.calls.filter(c=>c.method==='POST' && /\/(rewrite|messages|cancel|reconcile|resume)$/.test(c.path));
    assert.equal(posts.length,1);
    assert.equal(posts[0]!.path,'/api/conversations/c1/messages');
    assert.equal(posts[0]!.body.asCopy,true);
    assert.equal(posts[0]!.body.messageId,thread.messages[0]!.id);
    assert.equal(posts[0]!.body.expectedLastMessageId,thread.messages.at(-1)!.id);
    assert.equal(posts[0]!.body.text,edit.value);
    assert.equal(posts[0]!.body.queue,undefined);
    assert.equal(draft.value,'Da conservare');
    assert.equal(run.operations![0]!.state,'uncertain');
});

test('a verification outside the loaded activity page changes the edit choice without sending automatically', async t=>{
    const api=new FixtureApi();
    api.state.workbenchFeatures={...api.state.workbenchFeatures,messageEditing:true};
    api.fault=(_method,path)=>path.endsWith('/rewrite') ? new ApiError('Verifica in corso',409,'EDIT_PRESERVE_HISTORY') : undefined;
    const {root,dom,click,flush,buttonText}=await setup(t,api);
    click('.chat-message-edit');
    const dialog=root.querySelector<HTMLDialogElement>('.message-rewrite-dialog[open]')!;
    const edit=dialog.querySelector('textarea')!;
    edit.value='Usa questo testo aggiornato.';
    edit.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
    buttonText('Salva e reinvia',dialog).click();
    await flush();
    assert.equal(api.calls.some(c=>c.path.endsWith('/messages')),false);
    assert.match(dialog.textContent!,/conferma l’invio come nuovo messaggio/);
    assert.equal(edit.value,'Usa questo testo aggiornato.');
    buttonText('Invia come nuovo messaggio',dialog).click();
    await flush();
    assert.equal(api.calls.find(c=>c.path.endsWith('/messages'))?.body.asCopy,true);
});

for (const native of [false,true]) test('close keeps the download verifiable in history after a runner error in '+(native?'VS Code':'Web'), async t=>{
    const {api,run} = interruptedDownload(native);
    const {root,dom,flush,buttonText} = await setup(t,api);
    const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;
    input.value='Bozza per dopo';
    input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
    let busy=true;
    api.fault=(method,path)=>{
        if(method==='POST' && path.endsWith('/cancel'))run.status='cancelled';
        if(method==='POST' && path.endsWith('/reconcile')){
            if(busy)return new ApiError('Errore interno',409,'RUNNER_STILL_RUNNING');
            run.operations![0]!.state='reconciled';
        }
        return undefined;
    };
    const next=root.querySelector<HTMLElement>('#composer-next')!;
    const before=openOptionalVerification(root);
    before.querySelector('select')!.value='not_applied';
    before.querySelector('textarea')!.value='File assente sul server';
    before.querySelector<HTMLInputElement>('input[type=checkbox]')!.checked=true;
    buttonText('Registra esito',before).click();
    await flush();
    assert.match(before.querySelector('[role=alert]')!.textContent!,/ancora in corso/);
    buttonText('Verifica più tardi',before).click();
    await flush();
    buttonText('Chiudi turno',next).click();
    await flush();
    assert.equal(run.status,'cancelled');
    assert.equal(run.operations![0]!.state,'uncertain');
    const summary=root.querySelector('.message-operation-summary')!;
    assert.match(summary.textContent!,/Esito incerto.*Turno chiuso/);
    assert.doesNotMatch(summary.textContent!,/Turno non riuscito/);
    assert.equal(next.hidden,true);
    assert.equal(input.value,'Bozza per dopo');
    assert.equal(root.querySelector<HTMLButtonElement>('#send')!.disabled,false);
    busy=false;
    const after=openOptionalVerification(root);
    assert.match(after.textContent!,/Controlla i file e i processi/);
    assert.match(after.textContent!,/Registrare l’esito non riesegue l’operazione/);
    assert.equal(after.querySelector('select')!.value,'');
    after.querySelector('select')!.value='not_applied';
    after.querySelector('textarea')!.value='File assente e processo terminato';
    after.querySelector<HTMLInputElement>('input[type=checkbox]')!.checked=true;
    buttonText('Registra esito',after).click();
    await flush();
    assert.equal(root.querySelector('.chat-turn-verify,dialog[open]'),null);
    assert.equal(run.operations![0]!.state,'reconciled');
    assert.ok(!api.calls.some(call=>call.path.endsWith('/messages') || call.path.endsWith('/resume')));
});

test('download progress updates in the same expanded action while the task is running',async t=>{
    const {api,run,answer}=interruptedDownload(false);
    run.status='executing';delete run.error;delete run.errorCode;
    answer.status='streaming';
    run.operations![0]!.state='running';
    run.tasks[0]!.status='running';
    const action=run.tasks[0]!.actions![0]!;
    action.status='running';action.output='1 GiB / 4 GiB';
    const {root,app,flush}=await setup(t,api);
    const card=root.querySelector<HTMLDetailsElement>('details.trace-tool')!;
    card.querySelector('summary')!.click();
    await flush();
    assert.equal(card.querySelector('.trace-output')?.textContent,'1 GiB / 4 GiB');
    action.output='2 GiB / 4 GiB';
    await app.refresh();
    assert.equal(root.querySelector('details.trace-tool[open] .trace-output')?.textContent,'2 GiB / 4 GiB');
    assert.equal(root.querySelectorAll('details.trace-tool').length,1);
});

for (const native of [false,true]) test('explicit resume continues one reply, keeps actions and draft in '+(native?'VS Code':'Web'), async t=>{
    const {api,run,answer} = stoppedFixture(native, native ? 'interrupted' : 'paused');
    const {root,app,dom,flush} = await setup(t,api);
    const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
    input.value = 'Bozza separata';
    input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
    const resume = root.querySelector<HTMLButtonElement>('#composer-next .chat-turn-resume')!;
    const close = root.querySelector<HTMLButtonElement>('#composer-next .chat-turn-close')!;
    assert.ok(resume && close);
    assert.equal(root.querySelectorAll('.chat-turn-resume').length,1);
    assert.equal(api.calls.some(c=>c.path.endsWith('/resume')),false);
    api.fault = (method,path)=>{
        if (method === 'POST' && path === '/api/runs/r1/resume') {
            run.status = 'executing';
            delete run.error; delete run.errorCode;
            answer.interruptions = [{at:now,afterActions:1,text:answer.text}];
            answer.status = 'streaming';
            answer.text = 'Seconda parte';
            run.tasks[0]!.status = 'running';
            run.tasks[0]!.actions!.push({id:'b',kind:'tool',title:'read_file',status:'succeeded',invocation:'read_file(path="b.ts")'});
        }
        return undefined;
    };
    resume.click(); resume.click(); close.click();
    await flush();
    const posts = api.calls.filter(c=>c.method==='POST' && /\/(resume|cancel|messages)$/.test(c.path));
    assert.equal(posts.length,1);
    assert.equal(posts[0]!.path,'/api/runs/r1/resume');
    assert.deepEqual(posts[0]!.body,{expectedUpdatedAt:now,permissions:{write:false,commands:false},
        ...(native ? {editorScope:null,editorProjectId:'p1',editorConversationId:'c1'} : {})});
    assert.equal(root.querySelector('.chat-turn-resume,.chat-turn-close,.chat-failure'),null);
    assert.equal(root.querySelectorAll('.message.assistant.pending[data-message-id=m2]').length,1);
    assert.equal(root.querySelectorAll('details.trace-tool').length,2);
    const fragment = root.querySelector<HTMLDetailsElement>('.partial-answer')!;
    assert.equal(fragment.open,false);
    assert.match(fragment.textContent!,/Risposta parziale dopo 1 azione.*Analisi parziale del file/);
    run.status = 'succeeded';
    run.tasks[0]!.status = 'succeeded';
    answer.status = 'complete';
    answer.text = 'Risposta finale';
    await app.refresh();
    assert.equal(root.querySelectorAll('.message.assistant').length,1);
    assert.equal(root.querySelectorAll('details.trace-tool').length,2);
    assert.equal(root.querySelector('.message.assistant .message-content')!.textContent,'Risposta finale');
    assert.equal(input.value,'Bozza separata');
});

test('a settled limit only offers inline resume on the latest reply and refreshes after a conflict', async t=>{
    const {api,run,thread} = stoppedFixture(false,'failed');
    run.budget.callsUsed = run.budget.maxModelCalls;
    const {root,app,flush} = await setup(t,api);
    const notice = root.querySelector('.chat-failure')!;
    assert.match(notice.textContent!,/128 iterazioni tool/);
    assert.match(notice.textContent!,/nuovo budget/);
    assert.equal(root.querySelector('#composer-next .chat-turn-resume,.chat-turn-close'),null);
    api.fault = (method,path)=>{
        if (method === 'POST' && path.endsWith('/resume')) {
            run.updatedAt = '2026-12-01T10:00:00.000Z';
            return new Error('Turno aggiornato in un’altra finestra');
        }
        return undefined;
    };
    notice.querySelector<HTMLButtonElement>('.chat-turn-resume')!.click();
    await flush();
    assert.match(root.textContent!,/Turno aggiornato in un’altra finestra/);
    assert.equal(root.querySelector<HTMLButtonElement>('.chat-turn-resume')!.disabled,false);
    thread.messages.push({id:'m3',role:'user',text:'Nuova richiesta',createdAt:now});
    await app.refresh();
    assert.equal(root.querySelector('.chat-turn-resume'),null);
    assert.equal(api.calls.filter(c=>c.path.endsWith('/resume')).length,1);
});

test('a queued turn interrupted before its first reply can resume without manufacturing a reply', async t=>{
    const {api,run,thread} = stoppedFixture(false,'interrupted');
    thread.messages.pop();
    run.tasks = [];
    const {root,app} = await setup(t,api);
    assert.ok(root.querySelector('#composer-next .chat-turn-resume'));
    assert.equal(root.querySelector('.message.assistant'),null);
    run.spec!.editorWorkspace = {sessionId:'old',machineIdentity:'machine',path:'/workspace',directoryIdentity:'dir'};
    await app.refresh();
    assert.equal(root.querySelector('.chat-turn-resume'),null);
    assert.match(root.querySelector('#composer-next')!.textContent!,/cartella originale in VS Code/);
    assert.ok(root.querySelector('#composer-next .chat-turn-close'));
});

for (const previous of [false,true]) test('automatic editor resume respects the original command permission ' + previous, async t=>{
    const {api,run} = stoppedFixture(true,'interrupted');
    run.permissions.commands = previous;
    api.state.workbenchFeatures = {workspaceGit:false,catalogRefresh:false,editorWorkspace:true,editorSessions:true};
    const project = api.state.projects[0]!;
    delete project.targetId; delete project.workspace;
    project.editorFolder = {path:'/workspace',host:'Desktop'};
    Object.assign(api,{onHost(listener:(host:unknown)=>void) {
        listener({endpoint:'https://portal.example.invalid',host:'Desktop',trusted:true,localFolderPicker:true,
            folders:[{name:'project',path:'/workspace',scheme:'file'}]});
        return ()=>{};
    }});
    const {root,dom,flush,buttonText} = await setup(t,api,undefined,'#view=control&project=p1&conversation=c1');
    const approval = root.querySelector<HTMLSelectElement>('#approval-mode')!;
    approval.value = 'automatic';
    approval.dispatchEvent(new dom.window.Event('change'));
    buttonText('Attiva',root.querySelector('dialog.automatic-approval-dialog[open]')!).click();
    root.querySelector<HTMLButtonElement>('.chat-turn-resume')!.click();
    await flush();
    const body = api.calls.find(c=>c.path.endsWith('/resume'))!.body;
    assert.deepEqual(body.permissions,{write:true,commands:previous});
    assert.equal(body.editorScope,null);
    assert.deepEqual(body.editorAutomatic, previous ? {path:'/workspace'} : undefined);
});

test('existing follow-ups remain editable and paused until the interrupted chat is closed', async t => {
    const api = new FixtureApi();
    const run = runFixture('interrupted');
    run.mode = 'chat';
    api.state.runs.push(run);
    api.state.followupQueues = {c1:{items:[{id:'q1',revision:1,text:'Bozza in attesa'}], paused:'Turno interrotto'}};
    const {root,app,buttonText} = await setup(t, api);
    const panel = root.querySelector<HTMLElement>('#followup-queue')!;
    assert.match(panel.textContent!, /Bozza in attesa/);
    assert.doesNotMatch(panel.textContent!, /Riprendi coda/);
    assert.ok(buttonText('Modifica', panel));
    assert.ok(buttonText('Rimuovi', panel));
    run.status = 'cancelled';
    await app.refresh();
    assert.ok(buttonText('Riprendi coda', panel));
    assert.ok(!api.calls.some(call => call.path.endsWith('/resume')));
});

test('a failed command with a final result leaves the composer ready for a new direct message', async t => {
    const api = new FixtureApi();
    const run = runFixture('failed');
    run.mode = 'chat';
    run.operations = [{id:'op',taskId:'t1',state:'failed',kind:'command',label:'Controllo',digest:'op',startedAt:now}];
    api.state.runs.push(run);
    api.state.followupQueues = {c1:{items:[]}};
    const {dom,root,flush} = await setup(t, api);
    const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
    input.value = 'Spiega il risultato.';
    input.dispatchEvent(new dom.window.Event('input', {bubbles:true}));
    for (const id of ['stop', 'composer-next', 'followup-queue']) assert.equal(root.querySelector<HTMLElement>('#' + id)!.hidden, true);
    root.querySelector<HTMLButtonElement>('#send')!.click();
    await flush();
    const sent = api.calls.filter(call => call.path.endsWith('/messages'));
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.body.queue, undefined);
});

for (const native of [false,true]) test('resume with another model keeps the turn, original model preference, grants and draft in '+(native?'VS Code':'Web'), async t=>{
    const {api,run,thread,answer}=stoppedFixture(native,native?'interrupted':'failed');
    run.errorCode=native?'INFERENCE_INTERRUPTED':'QUOTA';
    run.error='Quota esaurita per questo modello.';
    run.routeId=run.tasks[0]!.routeId=thread.routeId=answer.routeId='remote';
    const alt=api.state.models[0]!;
    api.state.models.push({...alt,id:'hidden',model:'other',enabled:false},
        {...alt,id:'limited',model:'limited'},{...alt,id:'vector',model:'vectors',capabilities:['embedding']});
    api.state.routeAvailability=[{routeId:'limited',status:'available',quotaLimited:true,activeCount:0,queueCount:0,resourceGroupIds:[],
        busyResourceIds:[],busyResourceLabels:[],reason:'Limit',observedAt:now,source:'provider'}];
    const {root,dom,flush}=await setup(t,api);
    const input=root.querySelector<HTMLTextAreaElement>('#message-input')!;
    input.value='Bozza per una missione separata';
    input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
    const open=root.querySelector<HTMLButtonElement>((native?'#composer-next':'.chat-failure-actions')+' .chat-turn-switch')!;
    const label=root.querySelector('#model-label')!.textContent;
    assert.equal(open.getAttribute('aria-haspopup'),'dialog');
    const requests=()=>api.calls.filter(c=>c.method==='POST' && /\/(resume|cancel|messages)$/.test(c.path));
    open.click();await flush();
    const dialog=root.querySelector<HTMLDialogElement>('.resume-model-dialog[open]')!;
    assert.equal(dialog.querySelector('.model-picker-tabs,#make-default-orchestrator,.team-auto-option,[data-media-model-id]'),null);
    assert.deepEqual([...dialog.querySelectorAll<HTMLButtonElement>('.model-option')].map(b=>b.dataset.routeId),['qwen']);
    assert.ok(dialog.querySelector<HTMLButtonElement>('.confirm-turn-switch')!.disabled);
    dialog.querySelector<HTMLButtonElement>('[data-route-id=qwen]')!.click();
    assert.equal(requests().length,0);
    assert.equal(dialog.querySelector('[data-route-id=qwen]')!.getAttribute('aria-pressed'),'true');
    assert.match(dialog.querySelector('.model-resume-selection')!.textContent!,/Qwen/);
    const confirm=dialog.querySelector<HTMLButtonElement>('.confirm-turn-switch')!;
    assert.ok(!confirm.disabled);
    api.fault=(method,path)=>{
        if(method==='POST' && path.endsWith('/resume')) {
            run.status='executing';delete run.errorCode;delete run.error;
            run.tasks[0]!.routeId=run.routeId='qwen';
            answer.status='streaming';answer.text='Continuo.';
        }
        return undefined;
    };
    confirm.click();confirm.click();await flush();
    assert.deepEqual(requests(),[{method:'POST',path:'/api/runs/r1/resume',body:{
        expectedUpdatedAt:now,routeId:'qwen',permissions:{write:false,commands:false},
        ...(native?{editorScope:null,editorProjectId:'p1',editorConversationId:'c1'}:{})
    }}]);
    assert.equal(root.querySelector('#model-label')!.textContent,label);
    assert.equal(thread.routeId,'remote');
    assert.equal(input.value,'Bozza per una missione separata');
    assert.equal(root.querySelectorAll('.message.assistant.pending[data-message-id=m2]').length,1);
    assert.equal(root.querySelector('dialog[open],.chat-turn-switch'),null);
});

test('resume model choice handles cancellation, lost availability, stale turns and failures before the first reply',async t=>{
    const {api,run,thread}=stoppedFixture(false,'failed');
    run.errorCode='QUOTA_RESERVE';
    run.error='Riserva di quota raggiunta.';
    thread.messages.pop();run.tasks=[];
    const {app,root,flush}=await setup(t,api);
    const open=root.querySelector<HTMLButtonElement>('#composer-next .chat-turn-switch')!;
    open.click();await flush();
    const picker=()=>root.querySelector<HTMLDialogElement>('dialog.resume-model-dialog[open]')!;
    picker().close();await flush();open.click();await flush();
    picker().querySelector<HTMLButtonElement>('[data-route-id=remote]')!.click();
    const submit=picker().querySelector<HTMLButtonElement>('.confirm-turn-switch')!;
    assert.equal(submit.disabled,false);
    api.state.models[1]!.archived=true;
    await app.refresh();
    assert.equal(picker().querySelector<HTMLButtonElement>('.confirm-turn-switch')!.disabled,true);
    assert.equal(picker().querySelector('[data-route-id=remote]'),null);
    submit.click();await flush();
    api.state.models[1]!.archived=false;
    run.updatedAt='2026-12-01T10:00:00.000Z';
    await app.refresh();
    assert.match(picker().querySelector('.model-resume-selection')!.textContent!,/turno è cambiato/);
    assert.ok(picker().querySelector<HTMLButtonElement>('.confirm-turn-switch')!.disabled);
    assert.equal(api.calls.some(c=>c.path.endsWith('/resume')),false);
});

for(const native of [false,true]) test('a previously failed engine wait offers explicit same-turn recovery in '+(native?'VS Code':'Web'),async t=>{
    const {api,run,answer}=stoppedFixture(native,'failed');
    run.errorCode='EXTERNAL_BUSY';
    run.error='Le risorse condivise segnalano richieste attive o in coda: attendo prima di una nuova ammissione.';
    answer.text='';
    const {root,flush}=await setup(t,api);
    const card=root.querySelector('.chat-failure')!;
    assert.match(card.textContent!,/Attesa del modello interrotta.*Il motore era occupato/);
    assert.doesNotMatch(card.textContent!,/attendo prima|recupera domanda/i);
    assert.ok(card.querySelector('.chat-turn-switch'));
    assert.equal(api.calls.some(c=>c.path.endsWith('/resume')),false);
    card.querySelector<HTMLButtonElement>('.chat-turn-resume')!.click();
    await flush();
    assert.equal(api.calls.filter(c=>c.method==='POST' && c.path==='/api/runs/r1/resume').length,1);
    assert.equal(api.calls.some(c=>c.method==='POST' && c.path.endsWith('/messages')),false);
});
