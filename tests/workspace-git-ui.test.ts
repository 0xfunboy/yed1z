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
        const panel=workspaceGitPanel(dom.window.document,api,{project:{id:'p'} as Project,language:'en',onConfigureWorkspace:()=>{}});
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
        const panel=workspaceGitPanel(dom.window.document,api,{project:{id:'p'} as Project,language:'en',onConfigureWorkspace:()=>{}});dom.window.document.querySelector('main')!.append(panel);await new Promise(r=>setImmediate(r));
        const form=panel.querySelector('form')!,secret=form.querySelector<HTMLInputElement>('input[type=password]')!;secret.value='fixture-private-token';
        form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setImmediate(r));
        assert.equal(secret.value,'');assert.match(panel.textContent!,/Credential rejected/);assert.doesNotMatch(panel.textContent!,/fixture-private-token/);
    }finally{dom.window.close();}
});

const remoteProject={id:'remote-project',targetId:'cuda',workspace:'projects/example'} as Project;
const remoteExecution:ProjectExecutionContext={projectId:remoteProject.id,configured:true,
    target:{id:'cuda',nodeId:'aireward',label:'RTX server',kind:'ssh',host:'aireward-llm'},
    directory:'/home/funboy/projects/example',relativeDirectory:'projects/example',commands:[],deployments:[]};
const remoteGit:WorkspaceGitState={canSync:false,origins:[],profiles:[],checkout:{state:'unavailable',reason:'ssh-target'},operations:[]};
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));

test('SSH project keeps workspace management available without local Git sync and shows execution context',async()=>{
    const dom=new JSDOM('<main></main>');
    try{
        let configured=0,openedServers=0;
        const api:ClientApi={native:false,subscribe:()=>()=>{},async request<T>(){return remoteGit as T;}};
        const panel=workspaceGitPanel(dom.window.document,api,{project:remoteProject,language:'en',canConfigureWorkspace:true,
            execution:remoteExecution,onConfigureWorkspace:()=>{configured++;},onOpenServers:()=>{openedServers++;}});
        dom.window.document.querySelector('main')!.append(panel);await tick();
        const buttons=[...panel.querySelectorAll('button')];
        buttons.find(button=>button.textContent==='Configure workspace')!.click();
        buttons.find(button=>button.textContent==='Open servers')!.click();await tick();
        assert.equal(configured,1);assert.equal(openedServers,1);
        assert.match(panel.textContent!,/RTX server · aireward-llm/);
        assert.match(panel.textContent!,/\/home\/funboy\/projects\/example/);
        assert.match(panel.textContent!,/SSH has not been checked yet/);
        assert.match(panel.textContent!,/No commands or verification recipes are configured/);
        assert.equal(panel.querySelectorAll('form').length,0,'remote execution must not offer coordinator-local Git operations');
    }finally{dom.window.close();}
});

test('workspace management survives failed Git inspection and does not grant configuration to viewers',async()=>{
    const dom=new JSDOM('<main></main>');
    try{
        let configured=0;
        const api:ClientApi={native:false,subscribe:()=>()=>{},async request<T>():Promise<T>{throw new Error('Git inspection unavailable');}};
        const opts={project:remoteProject,language:'en' as const,execution:remoteExecution,onConfigureWorkspace:()=>{configured++;}};
        const panel=workspaceGitPanel(dom.window.document,api,{...opts,canConfigureWorkspace:true});
        dom.window.document.querySelector('main')!.append(panel);await tick();
        assert.match(panel.textContent!,/Git inspection unavailable/);
        assert.match(panel.textContent!,/\/home\/funboy\/projects\/example/);
        [...panel.querySelectorAll('button')].find(button=>button.textContent==='Configure workspace')!.click();await tick();
        assert.equal(configured,1);
        const viewer=workspaceGitPanel(dom.window.document,api,{...opts,canConfigureWorkspace:false});await tick();
        assert.equal([...viewer.querySelectorAll('button')].some(button=>button.textContent==='Configure workspace'),false);
    }finally{dom.window.close();}
});

test('SSH receipt is dated and configured verification recipes are not reported as passed',async()=>{
    const dom=new JSDOM('<main></main>');
    try{
        const api:ClientApi={native:false,subscribe:()=>()=>{},async request<T>(){return remoteGit as T;}};
        const execution:ProjectExecutionContext={...remoteExecution,inspection:{targetId:'cuda',checkedAt:'2026-11-29T08:30:00Z',durationMs:42},
            commands:[{id:'check',label:'Build and test',verification:true},{id:'status',label:'Repository status',verification:false}]};
        const panel=workspaceGitPanel(dom.window.document,api,{project:remoteProject,language:'en',execution,onConfigureWorkspace:()=>{}});await tick();
        assert.match(panel.textContent!,/Last connection check/);assert.match(panel.textContent!,/SSH runner reached/);
        assert.match(panel.textContent!,/2026/);assert.match(panel.textContent!,/42 ms/);
        assert.match(panel.textContent!,/Build and test · Verification recipe/);
        assert.match(panel.textContent!,/Repository status/);
        assert.doesNotMatch(panel.textContent!,/tests passed|verified directory|write access verified/iu);
        const mismatched=workspaceGitPanel(dom.window.document,api,{project:remoteProject,language:'en',execution:{...execution,
            inspection:{...execution.inspection!,targetId:'other-server'}},onConfigureWorkspace:()=>{}});await tick();
        assert.match(mismatched.textContent!,/SSH has not been checked yet/);
        assert.doesNotMatch(mismatched.textContent!,/SSH runner reached/);
    }finally{dom.window.close();}
});
