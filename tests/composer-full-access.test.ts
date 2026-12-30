import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureApi, runFixture, setup } from './fixtures/control-room.ts';
import { conversationDestination } from '../src/shared/conversation-destination.ts';
import type { HostContext } from '../web/api.ts';

class ApprovalApi extends FixtureApi {
    grantUrl='/api/conversations/c1/full-access';
    constructor() {
        super();
        this.state.workbenchFeatures={turnWorkspaceBinding:true, fullAccess:true, fullAccessAlways:true, catalogRefresh:true, workspaceGit:true};
        this.state.fullAccessGrants=[];
    }
    get workspace() {
        return conversationDestination(this.state.projects[0]!,this.state.conversations[0]);
    }
    enable(duration:number|null=3600000) {
        const grant={id:'full_hidden',conversationId:'c1',expectedWorkspace:this.workspace,expiresAt:duration===null ? null : new Date(Date.now()+duration).toISOString()};
        this.state.fullAccessGrants=[grant];
        return grant;
    }
    override async request<T>(method:string,path:string,body?:any):Promise<T> {
        const fallback=await super.request<T>(method,path,body);
        if (path!==this.grantUrl) return fallback;
        if (method==='DELETE') {
            assert.deepEqual(body,{grantId:'full_hidden'});
            this.state.fullAccessGrants=[];
            return {ok:true} as T;
        }
        assert.equal(method,'POST');
        assert.equal(body.expectedWorkspace,this.workspace);
        const grant=this.enable(body.durationMinutes==='always' ? null : body.durationMinutes*60000);
        Object.assign(grant,{createdAt:new Date().toISOString()});
        if (body.previousGrantId) grant.id='full_updated';
        if (body.serverExecution) Object.assign(grant,{serverExecution:body.serverExecution});
        if (body.commandPolicy) Object.assign(grant,{commandPolicy:body.commandPolicy});
        return {grant} as T;
    }
}

async function composer(t:test.TestContext,api=new ApprovalApi()) {
    const f=await setup(t,api,undefined,'#view=control&project=p1&conversation=c1');
    const mode=f.root.querySelector<HTMLSelectElement>('#approval-mode')!;
    const full=mode.querySelector<HTMLOptionElement>('option[value=full]')!;
    const status=f.root.querySelector<HTMLElement>('#full-access-status')!;
    const choose=(value:string)=>{
        mode.value=value;
        mode.dispatchEvent(new f.dom.window.Event('change'));
    };
    const open=()=>{
        choose('full');
        const dialog=f.root.querySelector<HTMLDialogElement>('.full-access-dialog[open]');
        assert.ok(dialog);
        return dialog;
    };
    const send=async()=>{
        const input=f.root.querySelector<HTMLTextAreaElement>('#message-input')!;
        input.value='Crea il file guida.txt con il contenuto concordato.';
        input.dispatchEvent(new f.dom.window.Event('input'));
        f.root.querySelector('#composer')!.dispatchEvent(new f.dom.window.Event('submit',{cancelable:true}));
        await f.flush();
        return api.calls.findLast(c=>c.method==='POST' && c.path.endsWith('/messages'))?.body;
    };
    return {...f,api,mode,full,status,open,choose,send};
}

for(const native of [false,true]) test('ordered approval levels remain accessible across languages and a downgrade '+native,async t=>{
    const api=new ApprovalApi();
    api.native=native;
    const f=await composer(t,api);
    const options=()=>Array.from(f.mode.options).filter(option=>!option.hidden);
    const checkLabels=(names:string[])=>{
        assert.deepEqual(options().map(option=>option.textContent),names);
        assert.deepEqual(options().map(option=>option.getAttribute('aria-label') ?? option.label),names);
    };
    checkLabels(['Manuale','Automatica','Full Access']);
    assert.match(f.mode.title,/^Manuale\. /);
    f.choose('automatic');
    const automatic=f.root.querySelector<HTMLDialogElement>('.automatic-approval-dialog[open]')!;
    assert.match(automatic.textContent!,/Solo per questa chat e cartella/);
    assert.doesNotMatch(automatic.textContent!,/Livello \d/);
    f.buttonText('Attiva',automatic).click();
    assert.match(f.mode.title,/^Automatica\. /);
    const full=f.open();
    assert.match(full.textContent!,/Permessi massimi/);
    assert.doesNotMatch(full.textContent!,/Livello \d/);
    f.buttonText('Attiva Full Access',full).click();
    await f.flush();
    assert.match(f.mode.title,/^Full Access\. Permessi massimi/);
    f.setLanguage('en');
    checkLabels(['Manual','Automatic','Full Access']);
    assert.match(f.mode.title,/^Full Access\. Maximum permissions/);
    f.choose('manual');
    await f.flush();
    assert.equal(f.mode.value,'manual');
    assert.match(f.mode.title,/^Manual\. /);
    assert.equal(f.status.hidden,true);
    const msg=await f.send();
    assert.equal(msg.fullAccessGrantId,undefined);
    assert.deepEqual(msg.permissions,{write:false,commands:false,deploy:false});
});

function serverApi() {
    const api=new ApprovalApi();
    api.state.workbenchFeatures!.adminServerExecution=true;
    api.state.projects[0]!.serverId='configured:coordinator';
    return api;
}

for (const native of [false,true]) for (const direct of [false,true])
test('server Full Access confirms the OS context and sends only the grant to the turn, extension '+native+', direct '+direct,async t=>{
    const api=serverApi();
    api.native=native;
    const f=await composer(t,api);
    if (native) f.setLanguage('en');
    const dialog=f.open();
    const checkbox=dialog.querySelector<HTMLInputElement>('[name=serverExecution]')!;
    assert.equal(checkbox.checked,true);
    assert.match(checkbox.labels![0]!.textContent!,native ? /directly on the server/ : /direttamente sul server/);
    const warning=f.root.querySelector('#'+checkbox.getAttribute('aria-describedby'))!.textContent!;
    assert.match(warning,native ? /permissions.*network.*services.*sensitive files.*outside the folder.*selected model/ :
        /permessi.*rete.*servizi.*file riservati.*fuori dalla cartella.*modello selezionato/);
    assert.doesNotMatch(dialog.textContent!,/restano protetti|stay protected/);
    if (!direct) checkbox.click();
    f.buttonText(native?'Enable Full Access':'Attiva Full Access',dialog).click();
    await f.flush();
    assert.deepEqual(api.calls.find(c=>c.path===api.grantUrl)?.body,{
        expectedWorkspace:api.workspace,durationMinutes:60,confirm:true,serverExecution:direct?'native-v1':'isolated-v1'
    });
    assert.equal(f.mode.value,'full');
    assert.match(f.mode.title,direct ? /directly|direttamente/ : /isolated|isolati/);
    assert.equal(f.status.hidden,true);
    const msg=await f.send();
    assert.equal(msg.fullAccessGrantId,'full_hidden');
    assert.equal(msg.serverExecution,undefined);
    assert.doesNotMatch(JSON.stringify(f.dom.window.localStorage),/native-v1|isolated-v1/);
});

for (const direct of [false,true]) test('legacy server grants require an explicit atomic update, direct '+direct,async t=>{
    const api=serverApi(), previous=api.enable(null);
    const f=await composer(t,api);
    const review=f.root.querySelector<HTMLButtonElement>('#review-server-execution')!;
    assert.equal(review.hidden,false);
    assert.match(f.status.textContent!,/isolati/);
    review.click();
    f.buttonText('Annulla').click();
    await f.flush();
    assert.equal(api.calls.some(c=>c.path===api.grantUrl),false);
    review.click();
    const dialog=f.root.querySelector<HTMLDialogElement>('.full-access-dialog[open]')!;
    if (!direct) dialog.querySelector<HTMLInputElement>('[name=serverExecution]')!.click();
    f.buttonText('Aggiorna Full Access',dialog).click();
    await f.flush();
    const requests=api.calls.filter(c=>c.path===api.grantUrl);
    assert.equal(requests.length,1);
    assert.equal(requests[0]!.method,'POST');
    assert.deepEqual(requests[0]!.body,{expectedWorkspace:api.workspace,confirm:true,durationMinutes:'always',
        serverExecution:direct?'native-v1':'isolated-v1',previousGrantId:previous.id});
    assert.equal(f.status.hidden,true);
    assert.equal(review.hidden,true);
    assert.equal((await f.send()).fullAccessGrantId,'full_updated');
});

test('a change to visibility invalidates a server execution dialog open in another window',async t=>{
    const api=serverApi();
    const f=await composer(t,api), dialog=f.open();
    api.state.conversations[0]!.visibility='project';
    await f.app.refresh();
    f.buttonText('Attiva Full Access',dialog).click();
    await f.flush();
    assert.match(dialog.querySelector('[role=alert]')!.textContent!,/cambiati/);
    assert.equal(api.calls.some(c=>c.path===api.grantUrl),false);
    dialog.close();
    assert.equal(f.open().querySelector('[name=serverExecution]'),null);
});

test('a stale review cannot replace the grant confirmed in another window',async t=>{
    const api=serverApi();
    api.enable();
    const f=await composer(t,api);
    f.click('#review-server-execution');
    const dialog=f.root.querySelector<HTMLDialogElement>('.full-access-dialog[open]')!;
    Object.assign(api.enable(),{id:'full_different',serverExecution:'isolated-v1'});
    await f.app.refresh();
    f.buttonText('Aggiorna Full Access',dialog).click();
    await f.flush();
    assert.match(dialog.querySelector('[role=alert]')!.textContent!,/cambiati/);
    assert.equal(api.calls.some(c=>c.path===api.grantUrl),false);
    assert.equal(f.status.hidden,true);
});

test('a coordinator that omits the requested server mode cannot confirm native access',async t=>{
    const api=serverApi();
    api.fault=(method,path,body)=>{
        if(method==='POST' && path===api.grantUrl)delete body.serverExecution;
        return undefined;
    };
    const f=await composer(t,api),dialog=f.open();
    f.buttonText('Attiva Full Access',dialog).click();
    await f.flush();
    assert.match(dialog.querySelector('[role=alert]')!.textContent!,/Attivazione non confermata/);
    assert.doesNotMatch(f.mode.title,/direttamente/);
});

test('a stale Automatic dialog cannot revoke a newly activated Full Access grant',async t=>{
    const f=await composer(t);
    f.choose('automatic');
    const dialog=f.root.querySelector<HTMLDialogElement>('.automatic-approval-dialog[open]')!;
    f.api.enable();
    await f.app.refresh();
    f.buttonText('Attiva',dialog).click();
    await f.flush();
    assert.equal(f.mode.value,'full');
    assert.equal(f.api.calls.some(c=>c.path===f.api.grantUrl),false);
    assert.match(f.root.querySelector('#toasts')!.textContent!,/Permessi cambiati/);
});

test('Full Access confirms the chat, server, workspace and duration, sends the server grant and revokes while a run is active', async t=>{
    const f=await composer(t);
    assert.equal(f.mode.value,'manual');
    assert.equal(f.full.hidden,false);
    const dialog=f.open();
    assert.equal(f.mode.value,'manual');
    assert.match(dialog.textContent!,/Portale distribuito/);
    assert.match(dialog.querySelector('.conversation-tool-location')!.textContent!,/Coordinator.*project/);
    assert.match(dialog.textContent!,/rilasci/);
    assert.match(dialog.textContent!,/PowerShell/);
    const duration=dialog.querySelector<HTMLSelectElement>('[name=durationMinutes]')!;
    assert.equal(duration.value,'60');
    assert.deepEqual(Array.from(duration.options,o=>o.value),['15','60','240','480','1440','always']);
    f.buttonText('Annulla',dialog).click();
    assert.equal(f.mode.value,'manual');
    assert.equal(f.api.calls.some(c=>c.path===f.api.grantUrl),false);
    const confirm=f.open();
    confirm.querySelector<HTMLSelectElement>('select')!.value='240';
    f.buttonText('Attiva Full Access',confirm).click();
    await f.flush();
    assert.equal(f.mode.value,'full');
    assert.equal(f.status.hidden,true);
    assert.match(f.mode.title,/Full Access fino al/);
    assert.deepEqual(f.api.calls.find(c=>c.path===f.api.grantUrl)?.body,
        {expectedWorkspace:f.api.workspace,durationMinutes:240,confirm:true});
    const message=await f.send();
    assert.equal(message.fullAccessGrantId,'full_hidden');
    assert.deepEqual(message.permissions,{write:true,commands:true,deploy:false});
    assert.equal(message.editorAutomatic,undefined);
    assert.ok(!JSON.stringify(f.dom.window.localStorage).includes('full_hidden'));
    f.choose('manual');
    await f.flush();
    assert.equal(f.mode.value,'manual');
    assert.equal(f.status.hidden,true);
    assert.equal(f.api.calls.filter(c=>c.path===f.api.grantUrl && c.method==='DELETE').length,1);
});

test('Full Access never follows a changed folder and does not become available through a forged operator selection', async t=>{
    const f=await composer(t);
    const dialog=f.open();
    f.api.state.projects[0]!.workspace='different';
    await f.app.refresh();
    f.buttonText('Attiva Full Access',dialog).click();
    await f.flush();
    assert.match(dialog.querySelector('[role=alert]')!.textContent!,/cambiati/);
    dialog.close();
    f.api.enable();
    f.api.state.user.role='operator';
    f.api.state.workbenchFeatures!.unattendedCommands=true;
    await f.app.refresh();
    assert.equal(f.full.hidden,true);
    assert.equal(f.full.disabled,true);
    f.choose('full');
    assert.equal(f.root.querySelector('.full-access-dialog'),null);
    assert.equal(f.mode.value,'manual');
    assert.equal(f.status.hidden,true);
    assert.equal(f.api.calls.some(c=>c.path===f.api.grantUrl),false);
    const msg=await f.send();
    assert.equal(msg.fullAccessGrantId,undefined);
    assert.deepEqual(msg.permissions,{write:false,commands:false,deploy:false});
});

test('Full Access fails closed on activation error, preserves a failed revocation and honors remote revocation', async t=>{
    const f=await composer(t);
    f.api.fault=(_method,path)=>path===f.api.grantUrl?new Error('Server non disponibile'):undefined;
    const dialog=f.open();
    f.buttonText('Attiva Full Access',dialog).click();
    await f.flush();
    assert.match(dialog.querySelector('[role=alert]')!.textContent!,/Server non disponibile/);
    assert.equal(f.mode.value,'manual');
    dialog.close();
    f.api.enable();
    await f.app.refresh();
    assert.equal(f.mode.value,'full');
    f.choose('manual');
    await f.flush();
    assert.equal(f.mode.value,'full');
    assert.equal(f.status.hidden,true);
    f.api.state.fullAccessGrants=[];
    await f.app.refresh();
    assert.equal(f.mode.value,'manual');
    assert.equal(f.status.hidden,true);
    assert.match(f.root.querySelector('#toasts')!.textContent!,/Full Access non è più attivo/);
    f.api.enable();
    await f.app.refresh();
    assert.equal(f.mode.value,'full');
    assert.doesNotMatch(f.root.querySelector('#toasts')!.textContent!,/Full Access non è più attivo/);
});

test('Full Access expires on screen without a refresh and switches to Manual', async t=>{
    const f=await composer(t);
    t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()});
    f.api.enable(60000);
    await f.app.refresh();
    assert.equal(f.mode.value,'full');
    t.mock.timers.tick(60001);
    assert.equal(f.mode.value,'manual');
    assert.equal(f.status.hidden,true);
    assert.match(f.root.querySelector('#toasts')!.textContent!,/Full Access scaduto/);
    const now=Date.now();
    t.mock.timers.reset();
    t.mock.timers.enable({apis:['Date'],now});
    const msg=await f.send();
    assert.equal(msg.fullAccessGrantId,undefined);
    assert.equal(msg.permissions.write,false);
});

test('one-turn limits pause Full Access without renewing it, and choosing Automatic revokes it', async t=>{
    const api=new ApprovalApi();
    api.enable();
    const f=await composer(t,api);
    const customize=()=>{
        f.click('#mission-settings');
        f.root.querySelectorAll<HTMLInputElement>('.autonomy-actions input')[1]!.click();
        f.buttonText('Usa questi limiti').click();
        assert.equal(f.mode.value,'custom');
        assert.equal(f.status.hidden,false);
        assert.match(f.status.textContent!,/Sospeso per il prossimo turno/);
    };
    customize();
    f.choose('full');
    assert.equal(f.mode.value,'full');
    assert.doesNotMatch(f.status.textContent!,/Sospeso/);
    customize();
    const message=await f.send();
    assert.equal(message.fullAccessGrantId,undefined);
    assert.deepEqual(message.permissions,{write:true,commands:false,deploy:false});
    assert.equal(f.mode.value,'full');
    assert.equal(api.calls.some(c=>c.path===api.grantUrl),false);
    f.choose('automatic');
    const dialog=f.root.querySelector<HTMLDialogElement>('.automatic-approval-dialog')!;
    assert.match(dialog.textContent!,/revoca Full Access/);
    f.buttonText('Attiva',dialog).click();
    await f.flush();
    assert.equal(f.mode.value,'automatic');
    assert.equal(f.status.hidden,true);
    assert.equal(api.calls.filter(c=>c.path===api.grantUrl && c.method==='DELETE').length,1);
});

for(const native of [true,false]) for(const original of ['full_hidden','full_old','different-expiry','different-execution','different-policy','unattended',undefined])
test('resuming a turn only keeps its own Full Access grant, original '+original+' editor '+native,async t=>{
    const api=new ApprovalApi();
    if (native) {
        api.native=true;
        Object.assign(api.state.workbenchFeatures!,{editorWorkspace:true,editorSessions:true});
        const project=api.state.projects[0]!;
        delete project.targetId; delete project.workspace;
        project.editorFolder={path:'/workspace',host:'Desktop'};
        Object.assign(api,{onHost(listener:(context:HostContext)=>void){
            listener({endpoint:'https://portal.example.invalid',host:'Desktop',trusted:true,localFolderPicker:true});return()=>{};
        }});
    }
    const grant=api.enable();
    if (original==='different-policy'||original==='unattended') {
        api.state.workbenchFeatures!.unattendedCommands=true;
        Object.assign(grant,{commandPolicy:'unattended-v1'});
    }
    const run=runFixture('interrupted');
    run.mode='chat';
    run.permissions={write:true,commands:true,deploy:false};
    run.errorCode='INFERENCE_INTERRUPTED';
    if(original)run.fullAccess=original==='different-expiry' ? {grantId:grant.id,expiresAt:null}
        : original==='unattended' ? {grantId:grant.id,expiresAt:grant.expiresAt,commandPolicy:'unattended-v1'}
        : original==='different-policy' ? {grantId:grant.id,expiresAt:grant.expiresAt}
        : original==='different-execution' ? {grantId:grant.id,expiresAt:grant.expiresAt,serverExecution:'native-v1'}
        : {grantId:original,expiresAt:grant.expiresAt};
    run.spec={capturedAt:run.createdAt,targetId:'coordinator',resource:{machineId:'machine',path:'/workspace'},
        routes:{primary:'qwen',reviewer:'remote'},verifyRecipeIds:[]};
    if(native) run.spec.editorWorkspace={sessionId:'old',machineIdentity:'machine',path:'/workspace',directoryIdentity:'dir'};
    run.tasks=[{...run.tasks[0]!,role:'primary',status:'failed',actions:[
        {id:'a',kind:'tool',title:'read_file',status:'succeeded',invocation:'read_file(path="a.ts")'}
    ]}];
    const [request,answer]=api.state.conversations[0]!.messages;
    request!.runId=run.id;
    run.sourceMessageId=request!.id;
    Object.assign(answer!,{runId:run.id,status:'error',source:'model',actions:run.tasks[0]!.actions});
    api.state.runs=[run];
    const f=await composer(t,api);
    f.click('.chat-turn-resume');
    await f.flush();
    const body=api.calls.find(c=>c.path.endsWith('/resume'))!.body;
    const kept=original===grant.id || original==='unattended';
    assert.equal(body.commandPolicy,undefined);
    assert.equal(body.fullAccessGrantId,kept?grant.id:undefined);
    assert.deepEqual(body.editorAutomatic,native && kept ? {path:'/workspace'} : undefined);
    assert.deepEqual(body.permissions,{write:kept,commands:kept});
});

test('Full Access in a trusted VS Code chat uses the linked folder proof, and a revoked host cannot borrow the grant', async t=>{
    const api=new ApprovalApi();
    api.native=true;
    Object.assign(api.state.workbenchFeatures!,{editorWorkspace:true,editorSessions:true});
    const p=api.state.projects[0]!;
    delete p.targetId; delete p.workspace;
    p.editorFolder={path:'/home/operator/Game',host:'Desktop'};
    let host!:(ctx:HostContext)=>void;
    const context={endpoint:'https://portal.example.invalid',host:'Desktop',trusted:true,localFolderPicker:true,
        folders:[{name:'Game',path:p.editorFolder.path,scheme:'file'}]};
    Object.assign(api,{onHost(listener:typeof host){host=listener;host(context);return()=>{};}});
    const f=await composer(t,api);
    f.setLanguage('en');
    const dialog=f.open();
    assert.match(dialog.textContent!,/Desktop.*\/home\/operator\/Game/);
    assert.match(dialog.textContent!,/network and files outside the folder/);
    assert.match(dialog.textContent!,/PowerShell/);
    assert.equal(dialog.querySelector('option[value=always]')?.textContent,'Always');
    f.buttonText('Enable Full Access',dialog).click();
    await f.flush();
    assert.match(f.mode.title,/Full Access until/);
    const msg=await f.send();
    assert.equal(msg.fullAccessGrantId,'full_hidden');
    assert.deepEqual(msg.editorAutomatic,{path:p.editorFolder.path});
    host({...context,trusted:false});
    await f.flush();
    assert.equal(f.full.hidden,true);
    assert.equal(f.mode.value,'manual');
});

for (const missing of ['session','identity','device','root','root-changed','none']) test('desktop grants require a usable editor proof and stay revocable without one '+missing,async t=>{
    const api=new ApprovalApi();
    api.native=true;
    Object.assign(api.state.workbenchFeatures!,{editorWorkspace:true,editorSessions:missing!=='session'});
    const project=api.state.projects[0]!,chat=api.state.conversations[0]!,device='a'.repeat(64);
    delete project.targetId; delete project.workspace;
    project.editorFolder={path:'C:\\Users',host:'PC',device,deviceRoot:true};
    chat.editorChatFolder={path:missing==='root' ? project.editorFolder.path : 'C:\\Users\\Bianca\\Source\\Repos',workspace:'Source/Repos',
        rootIdentity:'root1',directoryIdentity:missing==='identity'?'':'dir1'};
    Object.assign(api,{onHost(listener:(context:HostContext)=>void){
        listener({endpoint:'https://portal.example.invalid',host:'PC',trusted:true,localServerRoot:missing==='root-changed'?'D:\\Users':project.editorFolder!.path,
            localDevice:missing==='device'?'b'.repeat(64):device});return()=>{};
    }});
    api.enable(null);
    const f=await composer(t,api), valid=missing==='none';
    assert.equal(f.mode.value,valid?'full':'manual');
    assert.equal(f.full.disabled,!valid);
    assert.equal(f.status.hidden,valid);
    if (!valid) {
        f.choose('automatic');
        assert.equal(f.root.querySelector('.automatic-approval-dialog[open]'),null);
        assert.match(f.status.textContent!,/Full Access sospeso/);
    }
    const msg=await f.send();
    assert.equal(msg.fullAccessGrantId,valid?'full_hidden':undefined);
    assert.deepEqual(msg.editorAutomatic,valid?{path:chat.editorChatFolder.path,directoryIdentity:'dir1'}:undefined);
    assert.deepEqual(msg.permissions,{write:valid,commands:valid,deploy:false});
    if (!valid) {
        f.click('#revoke-full-access');
        await f.flush();
        assert.equal(f.status.hidden,true);
        assert.equal(api.calls.filter(c=>c.path===api.grantUrl && c.method==='DELETE').length,1);
    }
});

test('a recorded Full Access approval is only visible inside its own receipt',async t=>{
    const api=new ApprovalApi();
    const run=runFixture('succeeded');
    run.mode='chat';
    run.operations=[{id:'one',taskId:'t2',kind:'command',state:'succeeded',label:'run_command',digest:'a'.repeat(64),startedAt:run.createdAt,fullAccessApproved:true}];
    run.tasks[1]!.actions=['one','two'].map(id=>({id,kind:'command',title:'run_command',status:'succeeded',output:id}));
    api.state.runs=[run];
    const answer=api.state.conversations[0]!.messages.at(-1)!;
    answer.runId=run.id; answer.status='complete'; answer.actions=run.tasks[1]!.actions;
    const f=await composer(t,api);
    const activity=f.root.querySelector('.message-activity-panel')!;
    assert.doesNotMatch(activity.textContent!,/Full Access/);
    const steps=activity.querySelectorAll<HTMLDetailsElement>('details.trace-tool');
    for (const card of steps) {
        const mounted = new Promise<void>(resolve=>card.addEventListener('toggle',()=>resolve(),{once:true}));
        card.open=true;
        await mounted;
    }
    assert.equal(steps[0]!.querySelector('.trace-tool-body .full-access-receipt')?.textContent,'Approvazione con Full Access');
    assert.doesNotMatch(steps[1]!.textContent!,/Full Access/);
    assert.doesNotMatch(activity.querySelector('.message-operation-summary')!.textContent!,/Full Access/);
    assert.equal(f.mode.value,'manual');
});

test('Full Access Always is explicit, survives refresh without a deadline and can still be revoked',async t=>{
    const f=await composer(t);
    const dialog=f.open();
    const select=dialog.querySelector<HTMLSelectElement>('[name=durationMinutes]')!;
    const note=dialog.querySelector<HTMLElement>('#full-access-duration-note')!;
    assert.equal(select.options[select.length-1]!.textContent,'Sempre');
    assert.equal(note.hidden,true);
    select.value='always';
    select.dispatchEvent(new f.dom.window.Event('change'));
    assert.equal(note.hidden,false);
    assert.match(note.textContent!,/Senza scadenza/);
    assert.equal(f.api.calls.some(c=>c.path===f.api.grantUrl),false);
    f.buttonText('Attiva Full Access',dialog).click();
    await f.flush();
    assert.deepEqual(f.api.calls.find(c=>c.path===f.api.grantUrl)?.body,
        {expectedWorkspace:f.api.workspace,durationMinutes:'always',confirm:true});
    t.mock.timers.enable({apis:['Date'],now:Date.now()+365*86400000});
    await f.app.refresh();
    assert.equal(f.mode.value,'full');
    assert.equal(f.status.hidden,true);
    assert.equal(f.status.textContent,'');
    assert.match(f.mode.title,/fino a revoca.*Manuale/);
    assert.equal(f.root.querySelector('#approval-mode-hint')!.textContent,f.mode.title);
    assert.doesNotMatch(f.status.textContent!,/1970|Invalid|fino al/);
    assert.equal((await f.send()).fullAccessGrantId,'full_hidden');
    f.choose('manual');
    await f.flush();
    assert.equal(f.mode.value,'manual');
    assert.equal(f.status.hidden,true);
    assert.doesNotMatch(f.root.querySelector('#toasts')!.textContent!,/scaduto/);
});

test('older coordinators keep the timed Full Access choices only',async t=>{
    const api=new ApprovalApi();
    delete api.state.workbenchFeatures!.fullAccessAlways;
    const f=await composer(t,api);
    const select=f.open().querySelector<HTMLSelectElement>('[name=durationMinutes]')!;
    assert.equal(select.value,'60');
    assert.equal(select.querySelector('option[value=always]'),null);
});

for (const native of [false,true]) for (const direct of [false,true])
test('private Full Access confirms unattended commands on web and Remote SSH, native '+native+', direct '+direct,async t=>{
    const api=serverApi();
    api.state.workbenchFeatures!.unattendedCommands=true;
    if (native) {
        api.native=true;
        Object.assign(api,{onHost(listener:(context:HostContext)=>void){
            listener({endpoint:'https://gateway.test',host:'Remote SSH',trusted:true,workspaceHost:true,remoteName:'ssh-remote'});
            return ()=>{};
        }});
    }
    const f=await composer(t,api);
    if (native) f.setLanguage('en');
    const dialog=f.open();
    const checkbox=dialog.querySelector<HTMLInputElement>('[name=serverExecution]')!;
    assert.ok(checkbox.checked);
    assert.match(dialog.textContent!,native ? /without asking again.*delete data.*install software.*git push/ :
        /senza altre conferme.*eliminare dati.*installare software.*git push/);
    assert.match(dialog.textContent!,native ? /isolated.*without network.*Operating system.*Managed releases/ :
        /isolati.*senza accesso alla rete.*sistema operativo.*rilasci gestiti/);
    if (!direct) checkbox.click();
    f.buttonText(native?'Enable Full Access':'Attiva Full Access',dialog).click();
    await f.flush();
    assert.deepEqual(api.calls.find(c=>c.path===api.grantUrl)?.body,{
        expectedWorkspace:api.workspace,durationMinutes:60,confirm:true,serverExecution:direct?'native-v1':'isolated-v1',
        commandPolicy:'unattended-v1'
    });
    assert.equal(f.mode.value,'full');
    assert.match(f.mode.title,native ? /without further prompts/ : /senza altre conferme/);
    assert.match(f.mode.title,direct ? /directly|direttamente/ : /isolated|isolati/);
    assert.equal(f.status.hidden,true);
    const msg=await f.send();
    assert.equal(msg.fullAccessGrantId,'full_hidden');
    assert.deepEqual(msg.permissions,{write:true,commands:true,deploy:false});
    for (const field of ['commandPolicy','serverExecution','editorAutomatic']) assert.ok(!(field in msg));
    assert.doesNotMatch(JSON.stringify(f.dom.window.localStorage),/unattended-v1|full_hidden/);
});

for (const legacy of ['native-v1','isolated-v1','unspecified','editor'])
test('reviewing an earlier Full Access grant requires one explicit update and retains Always and the selected mode '+legacy,async t=>{
    const editor=legacy==='editor';
    const api=editor?new ApprovalApi():serverApi();
    api.state.workbenchFeatures!.unattendedCommands=true;
    if (editor) {
        api.native=true;
        Object.assign(api.state.workbenchFeatures!,{editorWorkspace:true,editorSessions:true});
        const project=api.state.projects[0]!;
        delete project.targetId;delete project.workspace;
        project.editorFolder={path:'/workspace',host:'Desktop'};
        Object.assign(api,{onHost(listener:(context:HostContext)=>void){
            listener({endpoint:'https://gateway.test',host:'Desktop',trusted:true,workspaceHost:true,localFolderPicker:true});
            return ()=>{};
        }});
    }
    const previous=api.enable(null);
    if (legacy==='native-v1'||legacy==='isolated-v1') Object.assign(previous,{serverExecution:legacy});
    const f=await composer(t,api);
    const review=f.root.querySelector<HTMLButtonElement>('#review-server-execution')!;
    assert.equal(f.status.hidden,false);
    assert.match(f.status.textContent!,/limiti.*conferma/);
    assert.equal(review.hidden,false);
    assert.doesNotMatch(f.mode.title,/senza altre conferme/);
    review.click();
    const dialog=f.root.querySelector<HTMLDialogElement>('.full-access-dialog[open]')!;
    const checkbox=dialog.querySelector<HTMLInputElement>('[name=serverExecution]');
    if (editor) {
        assert.equal(checkbox,null);
        assert.match(dialog.textContent!,/VS Code verifica.*permessi.*rete.*fuori dalla cartella/);
    } else assert.equal(checkbox!.checked,legacy!=='isolated-v1');
    assert.equal(dialog.querySelector<HTMLSelectElement>('[name=durationMinutes]')!.value,'always');
    assert.equal(dialog.querySelector<HTMLElement>('#full-access-duration-note')!.hidden,false);
    assert.equal(api.calls.some(c=>c.path===api.grantUrl),false);
    f.buttonText('Aggiorna Full Access',dialog).click();
    await f.flush();
    const requests=api.calls.filter(c=>c.path===api.grantUrl);
    assert.equal(requests.length,1);
    assert.deepEqual(requests[0]!.body,{expectedWorkspace:api.workspace,confirm:true,durationMinutes:'always',
        ...(!editor && {serverExecution:legacy==='isolated-v1'?'isolated-v1':'native-v1'}),
        previousGrantId:previous.id,commandPolicy:'unattended-v1'});
    assert.equal(review.hidden,true);
    assert.equal(f.status.hidden,true);
    assert.match(f.mode.title,/fino a revoca/);
    const msg=await f.send();
    assert.equal(msg.fullAccessGrantId,'full_updated');
    assert.deepEqual(msg.editorAutomatic,editor?{path:'/workspace'}:undefined);
});

test('a different duration cannot confirm the selected Full Access grant',async t=>{
    const api=serverApi();
    api.state.workbenchFeatures!.unattendedCommands=true;
    api.fault=(method,path,body)=>{
        if(method==='POST' && path===api.grantUrl)body.durationMinutes=240;
        return undefined;
    };
    const f=await composer(t,api),dialog=f.open();
    f.buttonText('Attiva Full Access',dialog).click();
    await f.flush();
    assert.match(dialog.querySelector('[role=alert]')!.textContent!,/Attivazione non confermata/);
});

test('missing policy confirmation cannot activate unattended commands',async t=>{
    const api=serverApi();
    api.state.workbenchFeatures!.unattendedCommands=true;
    api.fault=(method,path,body)=>{
        if(method==='POST' && path===api.grantUrl)delete body.commandPolicy;
        return undefined;
    };
    const f=await composer(t,api),dialog=f.open();
    f.buttonText('Attiva Full Access',dialog).click();
    await f.flush();
    assert.match(dialog.querySelector('[role=alert]')!.textContent!,/Attivazione non confermata/);
    assert.doesNotMatch(f.mode.title,/senza altre conferme/);
    assert.match(f.status.textContent!,/limiti.*conferma/);
});

for (const change of ['feature','visibility','duration','editor-trust'])
test('an unattended approval dialog invalidates stale consent on change of '+change,async t=>{
    const api=new ApprovalApi();
    api.state.workbenchFeatures!.unattendedCommands=true;
    let revokeTrust:()=>void;
    if (change==='editor-trust') {
        api.native=true;
        Object.assign(api.state.workbenchFeatures!,{editorWorkspace:true,editorSessions:true});
        const project=api.state.projects[0]!;
        delete project.targetId;delete project.workspace;
        project.editorFolder={path:'/workspace',host:'Desktop'};
        Object.assign(api,{onHost(listener:(context:HostContext)=>void){
            const host={endpoint:'https://gateway.test',host:'Desktop',trusted:true,workspaceHost:true,localFolderPicker:true};
            listener(host);
            revokeTrust=()=>listener({...host,trusted:false});
            return ()=>{};
        }});
    }
    const f=await composer(t,api),dialog=f.open();
    assert.match(dialog.textContent!,/git push/);
    if (change==='feature') delete api.state.workbenchFeatures!.unattendedCommands;
    if (change==='visibility') api.state.conversations[0]!.visibility='project';
    if (change==='duration') {
        dialog.querySelector<HTMLSelectElement>('[name=durationMinutes]')!.value='always';
        delete api.state.workbenchFeatures!.fullAccessAlways;
    }
    if (change==='editor-trust') revokeTrust!();
    await f.app.refresh();
    f.buttonText('Attiva Full Access',dialog).click();
    await f.flush();
    assert.equal(api.calls.some(c=>c.path===api.grantUrl),false);
    assert.equal(f.mode.value,'manual');
    if (change==='visibility'||change==='feature') {
        dialog.close();
        const legacy=f.open();
        assert.doesNotMatch(legacy.textContent!,/git push/);
        f.buttonText('Attiva Full Access',legacy).click();await f.flush();
        assert.ok(!('commandPolicy' in api.calls.find(c=>c.path===api.grantUrl)!.body));
    }
});
