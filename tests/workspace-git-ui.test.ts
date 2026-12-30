import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { workspaceGitPanel } from '../web/workspace-git.ts';
import type { ClientApi } from '../web/api.ts';
import type { Project, WorkspaceGitState, ProjectExecutionContext } from '../src/contracts.ts';

test('Git panel delegates native credentials to the host and supports explicit removal', async () => {
    const dom = new JSDOM('<main></main>');
    try {
        const calls: Array<{method: string; path: string; body: any}> = [];
        const state: WorkspaceGitState = {canSync:true, origins:['https://github.com'], selectedProfileId:'g', profiles:[{id:'g',ownerId:'u',label:'Personal',origin:'https://github.com',username:'tester',hasCredential:true}], checkout:{state:'empty'},operations:[]};
        const api: ClientApi = {native:true,subscribe:()=>()=>{},async request<T>(method,path,body){calls.push({method,path,body});return (method==='GET'?state:{id:'g'}) as T;}};
        const panel=workspaceGitPanel(dom.window.document,api,{project:{id:'p'} as Project,language:'en'});
        dom.window.document.querySelector('main')!.append(panel);
        const tick=()=>new Promise<void>(r=>setImmediate(r));await tick();
        assert.equal(panel.querySelectorAll('input[type=password]').length,0);
        const forms=panel.querySelectorAll('form');
        const create=forms[0]!;create.querySelectorAll('input')[0]!.value='Work';create.querySelectorAll('input')[1]!.value='tester';
        create.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await tick();
        const body=calls.find(call=>call.path==='/api/git-profiles')!.body;
        assert.equal(body.requestSecret,true);assert.equal('token' in body,false);
        const edit=panel.querySelectorAll('form')[1]!;const credential=edit.querySelectorAll<HTMLSelectElement>('select')[1]!;
        credential.value='remove';credential.dispatchEvent(new dom.window.Event('change'));
        edit.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await tick();
        assert.equal(calls.find(call=>call.method==='PATCH')!.body.token,'');
    } finally {dom.window.close();}
});

test('browser Git panel clears entered credentials after a failed request',async()=>{
    const dom=new JSDOM('<main></main>');
    try{
        const api:ClientApi={native:false,subscribe:()=>()=>{},async request<T>(method){if(method==='GET')return {projectId:'p',canSync:true,origins:['https://github.com'],profiles:[],checkout:{state:'empty'},operations:[]} as T;throw new Error('Credential rejected');}};
        const panel=workspaceGitPanel(dom.window.document,api,{project:{id:'p'} as Project,language:'en'});dom.window.document.querySelector('main')!.append(panel);await new Promise(r=>setImmediate(r));
        const form=panel.querySelector('form')!,secret=form.querySelector<HTMLInputElement>('input[type=password]')!;secret.value='fixture-private-token';
        form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setImmediate(r));
        assert.equal(secret.value,'');assert.match(panel.textContent!,/Credential rejected/);assert.doesNotMatch(panel.textContent!,/fixture-private-token/);
    }finally{dom.window.close();}
});

const remoteProject={id:'remote-project',targetId:'cuda',workspace:'projects/example'} as Project;
const remoteExecution:ProjectExecutionContext={projectId:remoteProject.id,configured:true,
    target:{id:'cuda',nodeId:'accelerator',label:'RTX server',kind:'ssh',host:'accelerator-llm'},
    directory:'/home/operator/projects/example',relativeDirectory:'projects/example',commands:[],deployments:[]};
const remoteGit:WorkspaceGitState={canSync:false,origins:[],profiles:[],checkout:{state:'unavailable',reason:'ssh-target'},operations:[]};
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));

test('conversation Git panel only uses the current chat and hides project sync controls for subfolders',async()=>{
    const dom=new JSDOM('<main></main>');
    try {
        const calls: Array<{method:string;path:string;body:unknown}>=[];
        const state:WorkspaceGitState={...remoteGit,checkout:{state:'empty'},canSync:true,selectedProfileId:'g',
            profiles:[{id:'g',ownerId:'u',label:'Root account',username:'root',origin:'https://github.com',hasCredential:false}]};
        const api:ClientApi={native:true,subscribe:()=>()=>{},async request<T>(method,path,body){
            calls.push({method,path,body});return state as T;
        }};
        const options={project:remoteProject,language:'en' as const,conversationId:'chat_one',expectedWorkspace:'current',
            chatPath:'/home/operator/subfolder',scoped:true,execution:remoteExecution,onBrowseRepositories:()=>{}};
        const panel=workspaceGitPanel(dom.window.document,api,options);
        dom.window.document.querySelector('main')!.append(panel);await tick();
        const observation={method:'POST',path:'/api/conversations/chat_one/git/state',body:{expectedWorkspace:'current'}};
        assert.deepEqual(calls,[observation]);
        assert.match(panel.textContent!,/Chat folder.*\/home\/operator\/subfolder/);
        assert.match(panel.textContent!,/Git is read-only/);
        assert.doesNotMatch(panel.textContent!,/Root account|Browse repositories|Clone|projects\/example|Authorized commands/);
        assert.equal(panel.querySelectorAll('form,select').length,0);
        panel.querySelector('button')!.click();await tick();
        assert.deepEqual(calls,[observation,observation]);
        for(const missing of [{conversationId:undefined},{expectedWorkspace:undefined},{chatPath:undefined},{project:{id:'desktop'} as Project}]){
            const unavailable=workspaceGitPanel(dom.window.document,api,{...options,...missing});await tick();
            assert.match(unavailable.textContent!,/Reopen the conversation|VS Code Source Control/);
        }
        assert.equal(calls.length,2,'a partial chat context must not fall back to the project repository');
    } finally {dom.window.close();}
});

test('server chat Git profile selection and remote inspection carry the displayed destination',async()=>{
    const dom=new JSDOM('<main></main>');
    try{
        const calls: Array<{method:string;path:string;body:unknown}>=[];
        const state:WorkspaceGitState={...remoteGit,canSync:true,selectedProfileId:'g',origins:['https://github.com'],
            checkout:{state:'repository',repository:'https://github.com/example/demo.git',head:'local',branch:'main',dirty:false,
                recentCommits:[{id:'local',subject:'Update readme',date:'2026-12-01T10:00:00Z'}]},
            profiles:[{id:'g',ownerId:'u',label:'Personal',username:'tester',origin:'https://github.com',hasCredential:false}]};
        let changed=false;
        const api:ClientApi={native:false,subscribe:()=>()=>{},async request<T>(method,path,body){
            if(changed)throw new Error('Chat folder changed');
            calls.push({method,path,body});return (path.endsWith('/sync')?{...state.checkout,remoteHead:'root',profileId:'g'}:state) as T;
        }};
        const panel=workspaceGitPanel(dom.window.document,api,{project:remoteProject,language:'en',
            conversationId:'chat_two',expectedWorkspace:'top',chatPath:remoteExecution.directory,scoped:false});
        dom.window.document.querySelector('main')!.append(panel);await tick();
        panel.querySelector<HTMLDetailsElement>('.git-repository .git-accounts > details')!.open=true;
        const picker=panel.querySelector('select')!;
        picker.dispatchEvent(new dom.window.Event('change'));await tick();
        assert.ok(panel.querySelector('.git-accounts > details[open]'));
        [...panel.querySelectorAll('button')].find(button=>button.textContent==='Check remote')!.click();await tick();
        const path='/api/conversations/chat_two/git/';
        assert.deepEqual(calls[1],{method:'POST',path:path+'profile',body:{expectedWorkspace:'top',profileId:'g'}});
        assert.deepEqual(calls[3],{method:'POST',path:path+'sync',body:{expectedWorkspace:'top',action:'inspect',profileId:'g'}});
        assert.ok(calls.every(call=>call.path.startsWith(path)));
        const history=panel.querySelector<HTMLDetailsElement>('details.git-commits')!;
        assert.equal(history.open,false);
        assert.equal(history.querySelector('summary')?.textContent,'Recent commits · 1');
        assert.match(history.querySelector('li')!.textContent,/Update readme/);
        const push=[...panel.querySelectorAll('button')].find(button=>button.textContent==='Push commit…')!;
        push.click();await tick();
        const cancel=panel.querySelector<HTMLButtonElement>('.git-confirm button')!;
        assert.equal(panel.querySelector('.git-confirm .git-path')?.textContent,remoteExecution.directory);
        assert.match(panel.querySelector('.git-confirm')!.textContent!,/demo\.git · main/);
        assert.equal(cancel.textContent,'Cancel');
        assert.equal(dom.window.document.activeElement,cancel);
        cancel.click();await tick();
        assert.equal(dom.window.document.activeElement,push);
        assert.equal(panel.querySelector('.git-confirm'),null);
        assert.equal(calls.filter(call=>call.path.endsWith('/sync')).length,1);
        const inspect=[...panel.querySelectorAll('button')].find(button=>button.textContent==='Check remote')!;
        inspect.click();
        // A checkout can move to another branch at the same commit during inspection.
        state.checkout.branch='other';
        await tick();
        assert.doesNotMatch(panel.textContent!,/Push commit|Pull · fast-forward/);
        changed=true;
        [...panel.querySelectorAll('button')].find(button=>button.textContent==='Refresh status')!.click();await tick();
        assert.match(panel.textContent!,/Chat folder changed/);
        assert.doesNotMatch(panel.textContent!,/example\/demo.git|Personal|Check remote/);
        assert.equal(panel.querySelectorAll('form,select').length,0);
    }finally{dom.window.close();}
});

test('SSH project keeps workspace management available without local Git sync and shows execution context',async()=>{
    const dom=new JSDOM('<main></main>');
    try{
        let openedServers=0,openedRepositories=0;
        const api:ClientApi={native:false,subscribe:()=>()=>{},async request<T>(){return remoteGit as T;}};
        const panel=workspaceGitPanel(dom.window.document,api,{project:remoteProject,language:'en',
            execution:remoteExecution,onOpenServers:()=>{openedServers++;},onBrowseRepositories:()=>{openedRepositories++;}});
        dom.window.document.querySelector('main')!.append(panel);await tick();
        const buttons=[...panel.querySelectorAll('button')];
        assert.ok(!buttons.some(button=>button.textContent==='Configure workspace'));
        buttons.find(button=>button.textContent==='Open servers')!.click();await tick();
        assert.equal(openedServers,1);
        const actions=[...panel.querySelectorAll<HTMLButtonElement>('.git-repository .git-row button')];
        assert.deepEqual(actions.map(action=>action.title),['Browse repositories','Refresh status']);
        actions[0]!.click();await tick();
        assert.equal(openedRepositories,1);
        assert.match(panel.textContent!,/RTX server · accelerator-llm/);
        assert.match(panel.textContent!,/\/home\/operator\/projects\/example/);
        assert.match(panel.textContent!,/SSH has not been checked yet/);
        assert.match(panel.textContent!,/No commands or verification recipes are configured/);
        assert.equal(panel.querySelectorAll('form').length,0,'remote execution must not offer coordinator-local Git operations');
    }finally{dom.window.close();}
});

test('workspace execution details survive failed Git inspection',async()=>{
    const dom=new JSDOM('<main></main>');
    try{
        const api:ClientApi={native:false,subscribe:()=>()=>{},async request<T>():Promise<T>{throw new Error('Git inspection unavailable');}};
        const panel=workspaceGitPanel(dom.window.document,api,{project:remoteProject,language:'en',execution:remoteExecution});
        dom.window.document.querySelector('main')!.append(panel);await tick();
        assert.match(panel.textContent!,/Git inspection unavailable/);
        assert.match(panel.textContent!,/\/home\/operator\/projects\/example/);
    }finally{dom.window.close();}
});

test('SSH receipt is dated and configured verification recipes are not reported as passed',async()=>{
    const dom=new JSDOM('<main></main>');
    try{
        const api:ClientApi={native:false,subscribe:()=>()=>{},async request<T>(){return remoteGit as T;}};
        const execution:ProjectExecutionContext={...remoteExecution,inspection:{targetId:'cuda',checkedAt:'2026-11-29T08:30:00Z',durationMs:42},
            commands:[{id:'check',label:'Build and test',verification:true},{id:'status',label:'Repository status',verification:false}]};
        const panel=workspaceGitPanel(dom.window.document,api,{project:remoteProject,language:'en',execution});await tick();
        assert.match(panel.textContent!,/Last connection check/);assert.match(panel.textContent!,/SSH runner reached/);
        assert.match(panel.textContent!,/2026/);assert.match(panel.textContent!,/42 ms/);
        assert.match(panel.textContent!,/Build and test · Verification recipe/);
        assert.match(panel.textContent!,/Repository status/);
        assert.doesNotMatch(panel.textContent!,/tests passed|verified directory|write access verified/iu);
        const mismatched=workspaceGitPanel(dom.window.document,api,{project:remoteProject,language:'en',execution:{...execution,
            inspection:{...execution.inspection!,targetId:'other-server'}}});await tick();
        assert.match(mismatched.textContent!,/SSH has not been checked yet/);
        assert.doesNotMatch(mismatched.textContent!,/SSH runner reached/);
    }finally{dom.window.close();}
});
