import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { workspaceGitPanel } from '../web/workspace-git.ts';
import type { ClientApi } from '../web/api.ts';
import type { Project, WorkspaceGitState } from '../src/contracts.ts';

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
