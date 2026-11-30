import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureApi, setup } from './fixtures/control-room.ts';
import type { Project, WorkspaceBindingPreview } from '../src/contracts.ts';

class WorkbenchApi extends FixtureApi {
  failNextBind = false;
  previews = new Map<string, WorkspaceBindingPreview>();
  constructor() {
    super(); this.state.workbenchFeatures = {...this.state.workbenchFeatures,serverExplorer:true} as typeof this.state.workbenchFeatures;
    this.state.targets.push({id:'remote-b',nodeId:'strix02',kind:'ssh',label:'Server B',commands:[{id:'test-b',label:'Test B',verification:true}],deployments:[{id:'deploy-b',label:'Deploy B'}]});
  }
  override async request<T>(method:string,path:string,body?:any):Promise<T> {
    if(path==='/api/workbench/servers') {
      this.calls.push({method,path,body});
      return {servers:['coordinator','remote-b'].map(targetId=>({id:'configured:'+targetId,targetId,kind:targetId==='coordinator'?'local':'ssh',label:targetId,
        rootPath:'/servers/'+targetId,canManage:true,canBrowse:true,canBind:true,version:1,state:'verified',memberIds:[],diagnostics:[]})),canManage:true,sshSource:'coordinator'} as T;
    }
    if(path.startsWith('/api/workbench/servers/')&&path.includes('/tree?')) {
      this.calls.push({method,path,body}); const target=decodeURIComponent(path.split('/')[4]!).replace('configured:','');
      return {rootPath:'/servers/'+target,path:'/servers/'+target+'/chosen',entries:[],omitted:0} as T;
    }
    const preview=/^\/api\/projects\/([^/]+)\/workspace\/preview$/.exec(path);
    if(preview) {
      this.calls.push({method,path,body}); const value={id:'preview-'+(this.previews.size+1),projectId:preview[1]!,serverId:body.serverId,targetId:body.serverId.replace('configured:',''),absolutePath:body.path,relativePath:'chosen',machineIdentity:'machine',expiresAt:new Date(Date.now()+300000).toISOString(),currentProjectUpdatedAt:''};
      this.previews.set(value.id,value);return value as T;
    }
    const bind=/^\/api\/projects\/([^/]+)\/workspace\/bind$/.exec(path);
    if(bind) {
      this.calls.push({method,path,body});if(this.failNextBind){this.failNextBind=false;throw new Error('Fixture bind interrupted; retry the same project.');}
      const proof=this.previews.get(body.previewId)!;const project=this.state.projects.find(p=>p.id===bind[1])!;
      const changed=project.targetId!==proof.targetId;Object.assign(project,{targetId:proof.targetId,workspace:proof.relativePath,
        verifyRecipeIds:body.verifyRecipeIds??(changed?[]:project.verifyRecipeIds),deploymentRecipeId:body.deploymentRecipeId??(changed?undefined:project.deploymentRecipeId),workspaceIsolation:body.workspaceIsolation??'shared'});
      return structuredClone(project) as T;
    }
    if(method==='PATCH'&&/^\/api\/projects\/[^/]+$/.test(path)) {
      this.calls.push({method,path,body});const project=this.state.projects.find(p=>p.id===path.split('/').at(-1))!;Object.assign(project,body);return structuredClone(project) as T;
    }
    return super.request<T>(method,path,body);
  }
}
function formTarget(form:HTMLFormElement) {
  const select=[...form.querySelectorAll<HTMLSelectElement>('select')].find(s=>s.querySelector('option[value="coordinator"]'));
  assert.ok(select);return select;
}
async function pick(f:Awaited<ReturnType<typeof setup>>, targetId='coordinator') {
  const browse=[...f.root.querySelectorAll<HTMLButtonElement>('button')].find(b=>/Sfoglia cartelle|Browse server folders/.test(b.textContent??''));assert.ok(browse);browse.click();await f.flush();
  const dialog=f.root.querySelector<HTMLDialogElement>('.wb-dialog[open]')!;assert.ok(dialog);
  const server=dialog.querySelector<HTMLSelectElement>('select[aria-label="Server"]')!;
  if(server.value!=='configured:'+targetId){server.value='configured:'+targetId;server.dispatchEvent(new f.dom.window.Event('change'));await f.flush();}
  const choose=[...dialog.querySelectorAll<HTMLButtonElement>('button')].find(b=>/^(Seleziona cartella|Select folder)$/.test(b.textContent?.trim()??''));assert.ok(choose);choose.click();await f.flush();
}
const submit=(f:Awaited<ReturnType<typeof setup>>,form:HTMLFormElement)=>form.dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));

test('project dialog invalidates a picked folder when the server changes, preserving a matching picker selection',async t=>{
  const api=new WorkbenchApi(),f=await setup(t,api);f.click('#project-settings');const form=f.root.querySelector<HTMLFormElement>('dialog[open] form')!;
  await pick(f);const target=formTarget(form),workspace=form.querySelector<HTMLInputElement>('input[placeholder="Percorso relativo alla radice autorizzata"]')??[...form.querySelectorAll<HTMLInputElement>('input')].find(i=>i.value==='chosen')!;
  assert.equal(workspace.value,'chosen','the synthetic target change keeps its matching picker selection');
  target.value='remote-b';target.dispatchEvent(new f.dom.window.Event('change'));assert.equal(workspace.value,'');
  submit(f,form);await f.flush();
  assert.equal(api.calls.filter(c=>c.path.endsWith('/workspace/bind')).length,0,'never bind the old server after choosing another');
  const saved=api.calls.find(c=>c.method==='PATCH'&&c.path==='/api/projects/p1')!;assert.equal(saved.body.targetId,'remote-b');assert.equal(saved.body.workspace,'');
});

test('project dialog submits selected verification and release recipes atomically with the observed new folder',async t=>{
  const api=new WorkbenchApi(),f=await setup(t,api);f.click('#project-settings');const form=f.root.querySelector<HTMLFormElement>('dialog[open] form')!;
  await pick(f,'remote-b');const test=form.querySelector<HTMLInputElement>('input[value="test-b"]')!;assert.ok(test);test.checked=true;
  const deploy=[...form.querySelectorAll<HTMLSelectElement>('select')].find(s=>s.querySelector('option[value="deploy-b"]'))!;deploy.value='deploy-b';
  submit(f,form);await f.flush();
  const bound=api.calls.find(c=>c.path.endsWith('/workspace/bind'))!;assert.ok(bound);assert.deepEqual(bound.body,{previewId:'preview-1',verifyRecipeIds:['test-b'],deploymentRecipeId:'deploy-b',workspaceIsolation:'shared'});
  const project=api.state.projects.find(p=>p.id==='p1')!;assert.equal(project.targetId,'remote-b');assert.deepEqual(project.verifyRecipeIds,['test-b']);assert.equal(project.deploymentRecipeId,'deploy-b');
});

test('retry after a failed folder binding repairs the newly created project without creating a duplicate',async t=>{
  const api=new WorkbenchApi(),f=await setup(t,api);api.failNextBind=true;f.click('#new-project');const form=f.root.querySelector<HTMLFormElement>('dialog[open] form')!;
  form.querySelector<HTMLInputElement>('input[required]')!.value='New remote project';await pick(f);
  submit(f,form);await f.flush();assert.equal(api.calls.filter(c=>c.path==='/api/projects'&&c.method==='POST').length,1);assert.match(form.textContent??'',/Fixture bind interrupted/);
  submit(f,form);await f.flush();
  assert.equal(api.calls.filter(c=>c.path==='/api/projects'&&c.method==='POST').length,1);assert.equal(api.calls.filter(c=>c.path==='/api/projects/p2'&&c.method==='PATCH').length,1);
  assert.equal(api.state.projects.filter(p=>p.name==='New remote project').length,1);const saved=api.state.projects.find(p=>p.id==='p2') as Project;assert.equal(saved.targetId,'coordinator');assert.equal(saved.workspace,'chosen');
});

class NativeBindingApi extends WorkbenchApi {
  editor={path:'/servers/coordinator/chosen',machineIdentity:'machine',name:'chosen'};
  folderWait?:Promise<typeof this.editor>;
  configured?:()=>void;
  constructor(){super();this.native=true;}
  onConfigured(handler:()=>void){this.configured=handler;return()=>{this.configured=undefined;};}
  async editorFolder(){return this.folderWait??structuredClone(this.editor);}
  override async request<T>(method:string,path:string,body?:any):Promise<T>{
    if(path.endsWith('/verify')&&path.startsWith('/api/workbench/servers/')){
      this.calls.push({method,path,body});return {path:body.path,relativePath:'chosen',machineIdentity:'machine'} as T;
    }
    return super.request<T>(method,path,body);
  }
}
async function pickNative(f:Awaited<ReturnType<typeof setup>>){
  f.buttonText('Usa una cartella aperta in VS Code…').click();await f.flush();
  f.buttonText('Verifica associazione').click();await f.flush();
  f.buttonText('Usa questa cartella').click();await f.flush();
}
test('native project creation verifies the host folder again and sends editor provenance to coordinator binding',async t=>{
  const api=new NativeBindingApi(),f=await setup(t,api);f.click('#new-project');
  const form=f.root.querySelector<HTMLFormElement>('dialog[open] form')!;form.querySelector<HTMLInputElement>('input[required]')!.value='Editor project';
  await pickNative(f);submit(f,form);await f.flush();
  assert.equal(api.calls.filter(c=>c.path==='/api/projects'&&c.method==='POST').length,1);
  const preview=api.calls.find(c=>c.path.endsWith('/workspace/preview'))!;assert.deepEqual(preview.body.editor,api.editor);
  assert.equal(api.calls.filter(c=>c.path.endsWith('/workspace/bind')).length,1);
  assert.equal(api.calls.some(c=>c.path.includes('/tree?')),false,'Native binding uses the host folder, never a duplicate browser explorer');
});
for(const change of ['identity','folder','manual-selection'] as const)test(`native project save stops after ${change} changes during the host folder confirmation`,async t=>{
  const api=new NativeBindingApi(),f=await setup(t,api);f.click('#new-project');
  const form=f.root.querySelector<HTMLFormElement>('dialog[open] form')!;form.querySelector<HTMLInputElement>('input[required]')!.value='Must not save';await pickNative(f);
  let resolve!:(value:typeof api.editor)=>void;api.folderWait=new Promise(r=>{resolve=r;});submit(f,form);await f.flush();
  if(change==='identity'){api.configured!();await f.flush();}
  else if(change==='manual-selection'){
    const workspace=form.querySelector<HTMLInputElement>('input[placeholder="Percorso relativo alla radice autorizzata"]')!;workspace.value='another';workspace.dispatchEvent(new f.dom.window.Event('input'));
  }
  resolve(change==='folder'?{...api.editor,path:'/servers/coordinator/other'}:api.editor);await f.flush();
  assert.equal(api.calls.some(c=>c.method!=='GET'&&/^\/api\/projects(?:\/|$)/.test(c.path)),false,'No project write may escape a stale editor confirmation');
});
