import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../src/store.ts';
import { FixtureApi, setup } from './fixtures/control-room.ts';

test('appointing a second administrator preserves the original catalogue owner and user identity after restart', async t => {
  const dir = await mkdtemp(join(tmpdir(),'yed1z-admin-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const store = new Store(dir);
  assert.equal(store.initialAdministrator(),undefined);
  const owner = store.createUser('First','admin');
  const colleague = store.createUser('Second','operator');
  // Two accounts can be created within the same millisecond.
  const createdAt = owner.user.createdAt;
  store.transaction(() => store.put('user',{...colleague.user,createdAt,role:'admin'}));
  store.close();
  const reopened = new Store(dir);
  t.after(() => reopened.close());
  assert.equal(reopened.initialAdministrator()?.id,owner.user.id);
  assert.deepEqual(reopened.authenticate(colleague.token,'key'),{...colleague.user,createdAt,role:'admin'});
});

for (const role of ['operator','admin','member'] as const) test('Control Room people and actions respect '+role+' permissions', async t => {
  class PeopleApi extends FixtureApi {
    override async request<T>(method: string, path: string, body?: any): Promise<T> {
      if (path === '/api/workbench/server-members') {
        assert.equal(role,'operator');
        return {users:[{name:'Ada',role:'member',id:'u3'},this.state.user]} as T;
      }
      return super.request<T>(method,path,body);
    }
  }
  const api = new PeopleApi();
  api.state.user.role=role;
  const {root,click,flush,dom} = await setup(t,api);
  click('[data-view="connections"]');
  if (role==='member') {
    assert.equal(root.querySelector('#room-users-open'),null);
    return;
  }
  assert.ok(root.querySelector('#page-view > .room-users:first-child + .accounts-toolbar'));
  assert.match(root.querySelector('.room-users-info')!.textContent!,/Funboy/);
  click('#room-users-open');
  await flush();
  assert.match(root.querySelector('.room-user-list li:first-child')!.textContent!,/Funboy \(tu\)/);
  if (role==='operator') {
    assert.match(root.querySelector('.room-user-list')!.textContent!,/Ada/);
    assert.equal(root.querySelector('.users-dialog form'),null);
    assert.equal(api.calls.some(c=>c.path==='/api/users'),false);
    return;
  }
  const form=root.querySelector<HTMLFormElement>('.users-dialog form')!;
  const selector=form.querySelector('select')!;
  assert.equal(selector.value,'member');
  selector.value='admin';
  selector.dispatchEvent(new dom.window.Event('change'));
  assert.match(form.textContent!,/Gestisce utenti/);
  form.querySelector('input')!.value='New user';
  form.requestSubmit();
  await flush();
  assert.deepEqual(api.calls.find(c=>c.path==='/api/users'&&c.method==='POST')?.body,{name:'New user',role:'admin'});
  assert.equal(root.querySelector<HTMLInputElement>('dialog[open] input[readonly]')?.value,'only-once-fixture-key');
});
