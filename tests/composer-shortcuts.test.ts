import assert from 'node:assert/strict';
import test from 'node:test';
import { FixtureApi, now, setup } from './fixtures/control-room.ts';

for (const native of [false, true]) {
  const surface = native ? 'VS Code' : 'Web';
  test(surface + ' composer opens the existing model picker without submitting a turn', async t => {
    const api = new FixtureApi();
    api.native = native;
    const {root, dom} = await setup(t, api);
    const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
    const list = root.querySelector<HTMLElement>('#composer-commands')!;
    input.focus();
    const type = (value: string) => { input.value = value; input.dispatchEvent(new dom.window.Event('input', {bubbles:true})); };
    const key = (key: string) => !input.dispatchEvent(new dom.window.KeyboardEvent('keydown', {key, bubbles:true, cancelable:true}));
    type('/');
    assert.ok(!list.hidden);
    assert.deepEqual([...list.querySelectorAll('code')].map(code => code.textContent), ['/model','/context','/status','/permissions','/journey','/studio']);
    assert.ok(key('ArrowDown'));
    assert.equal(input.getAttribute('aria-activedescendant'), 'composer-commands-context');
    assert.ok(key('Escape'));
    assert.ok(list.hidden);
    assert.equal(input.value,'/');
    for (const literal of ['/home/operator', '/unknown', '/model extra']) {
      type(literal);
      assert.ok(list.hidden);
      assert.equal(input.value, literal);
    }
    type('/mo');
    assert.ok(key('Enter'));
    assert.equal(input.value,'');
    assert.ok(root.querySelector('.model-choice-dialog[open]'));
    assert.equal(api.calls.filter(call => call.method === 'POST' && call.path.endsWith('/messages')).length, 0);
  });

  test(surface + ' composer recalls recent user requests as editable drafts', async t => {
    const api = new FixtureApi();
    api.native = native;
    const chat = api.state.conversations[0]!;
    chat.messages.push({id:'m3',role:'user',text:'Seconda richiesta',createdAt:now});
    const {root,dom} = await setup(t,api);
    const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
    input.focus();
    const key = (key:string) => !input.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
    assert.ok(key('ArrowUp'));
    assert.equal(input.value,'Seconda richiesta');
    assert.ok(key('ArrowUp'));
    assert.equal(input.value,chat.messages[0]!.text);
    assert.ok(key('ArrowDown'));
    assert.equal(input.value,'Seconda richiesta');
    assert.ok(key('ArrowDown'));
    assert.equal(input.value,'');
    input.value = 'La mia bozza\nsu due righe';
    input.dispatchEvent(new dom.window.Event('input', {bubbles:true}));
    assert.equal(key('ArrowUp'),false);
    assert.equal(input.value,'La mia bozza\nsu due righe');
    assert.equal(api.calls.filter(call => call.method === 'POST' && call.path.endsWith('/messages')).length, 0);
  });
}

test('history and mission shortcuts respect the current thread owner and role', async t => {
  const api = new FixtureApi();
  api.state.user.role = 'member';
  api.state.conversations[0]!.ownerId = 'other-operator';
  api.state.conversations[0]!.visibility = 'project';
  const { root, dom, app } = await setup(t, api);
  assert.equal(root.querySelector<HTMLElement>('.composer-wrap')!.hidden,true);
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
  input.focus();
  input.dispatchEvent(new dom.window.KeyboardEvent('keydown', {key:'ArrowUp',bubbles:true,cancelable:true}));
  assert.equal(input.value, '');
  input.value = '/';
  input.dispatchEvent(new dom.window.Event('input', {bubbles:true}));
  assert.equal(root.querySelector('#composer-commands-model'),null);
  assert.equal(root.querySelector('#composer-commands-permissions'),null);
  api.state.conversations[0]!.ownerId=api.state.user.id;
  await app.refresh();
  assert.equal(root.querySelector<HTMLElement>('.composer-wrap')!.hidden,false);
  input.focus(); input.value='/';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  assert.ok(root.querySelector('#composer-commands-model'));
  assert.equal(root.querySelector('#composer-commands-permissions'), null);
});
