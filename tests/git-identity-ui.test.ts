import test from 'node:test';
import assert from 'node:assert/strict';
import { GitIdentityControl } from '../web/git-identity.ts';
import { FixtureApi, setup } from './fixtures/control-room.ts';

class GitAccountApi extends FixtureApi {
  override native = true;
  wait?: Promise<void>;
  override async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (path !== '/api/git-profiles/identity') return super.request<T>(method,path,body);
    this.calls.push({method,path,body});
    await this.wait;
    return (method==='DELETE' ? {autoLinkDisabled:true} : {identity:{source:'vscode',login:'test-github'}}) as T;
  }
}

test('GitHub detection links once in a trusted editor and both controls respect explicit unlink', async t=>{
  const ui = await setup(t,new FixtureApi());
  const api = new GitAccountApi();
  const control = new GitIdentityControl(ui.root,api);
  control.update('member01',{});
  assert.equal(api.calls.length,0);
  const a=control.button('sidebar')!, b=control.button('panel')!;
  ui.root.append(a,b);
  control.hostChanged(true);
  await ui.flush();
  assert.equal(api.calls.length,1);
  assert.deepEqual(api.calls[0]!.body,{expectedUserId:'member01',source:'vscode',auto:true});
  for (const button of [a,b]) assert.match(button.textContent!,/@test-github/);
  control.checkSession();
  assert.equal(api.calls.length,1);
  a.click();
  const dialog=ui.root.querySelector<HTMLDialogElement>('.git-identity-dialog[open]')!;
  assert.equal(dialog.querySelector('input'),null);
  ui.buttonText('Scollega profilo',dialog).click();
  await ui.flush();
  assert.equal(api.calls[1]!.method,'DELETE');
  control.checkSession();
  assert.equal(api.calls.length,2);
  for (const button of [a,b]) assert.match(button.textContent!,/Collega GitHub/);
  b.click();
  ui.buttonText('Continua con VS Code',ui.root.querySelector('.git-identity-dialog[open]')!).click();
  await ui.flush();
  assert.deepEqual(api.calls[2]!.body,{expectedUserId:'member01',source:'vscode',auto:false});
  assert.match(a.textContent!,/@test-github/);
});

test('GitHub detection discards late login after a YED1Z account switch',async t=>{
  const ui=await setup(t,new FixtureApi());
  const api = new GitAccountApi();
  const control = new GitIdentityControl(ui.root,api);
  let release!:()=>void;
  api.wait=new Promise(resolve=>{release=resolve;});
  control.hostChanged(true);
  control.update('member01',{});
  control.update('member02',{autoLinkDisabled:true});
  const button=control.button('sidebar')!;
  release();
  await ui.flush();
  assert.equal(api.calls.length,1);
  assert.equal(button.disabled,false);
  assert.equal(button.textContent,'Collega GitHub');
});
