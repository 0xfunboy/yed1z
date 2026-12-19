import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureApi, runFixture, setup } from './fixtures/control-room.ts';
import { openDialog } from '../web/ui/dialog.ts';

for (const native of [false, true]) {
  test((native ? 'Editor' : 'Web') + ' distinguishes settings, attachment and account controls in both languages', async t => {
    const api = new FixtureApi(); api.native = native;
    const {root,click,setLanguage} = await setup(t, api);
    const icon = (id: string) => root.querySelector(id)?.querySelector('svg');
    for (const [id, name] of [['#chat-options','more'],['#folder-options-trigger','folder'],['#app-settings','settings'],['#attach-file','paperclip'],['#user-action','logout']]) {
      const svg = icon(id);
      assert.equal(svg?.getAttribute('data-icon'),name);
      assert.equal(svg?.getAttribute('aria-hidden'),'true');
      assert.equal(svg?.getAttribute('focusable'),'false');
    }
    const chatSettings = root.querySelector('#chat-options')!;
    assert.equal(chatSettings.getAttribute('aria-haspopup'), 'dialog');
    assert.equal(chatSettings.getAttribute('aria-label'), 'Impostazioni chat');
    assert.equal(chatSettings.getAttribute('title'), 'Impostazioni chat');
    assert.equal(chatSettings.textContent?.trim(), '');
    setLanguage('en');
    assert.equal(chatSettings.getAttribute('aria-label'), 'Chat settings');
    assert.equal(chatSettings.getAttribute('title'), 'Chat settings');
    assert.equal(chatSettings.textContent?.trim(), '');
    click('#chat-options');
    assert.equal(root.querySelector('#mission-settings')?.textContent,'Autonomy and limits');
    root.querySelector<HTMLDialogElement>('dialog')!.close();
    const result = openDialog(root, {title:'Example',closeLabel:'Close'});
    const close = result.dialog.querySelector<HTMLButtonElement>('.dialog-header [aria-label="Close"]')!;
    assert.equal(close.firstElementChild?.getAttribute('data-icon'),'close');
    assert.equal(close.getAttribute('aria-label'),'Close');
    close.click(); assert.equal(result.dialog.open,false);
  });

  test((native ? 'Editor' : 'Web') + ' sends the written research request directly from the composer', async t => {
    const api = new FixtureApi(); api.native = native;
    const {root, dom, flush} = await setup(t, api);
    const composer = root.querySelector<HTMLFormElement>('#composer')!;
    const input = composer.querySelector<HTMLTextAreaElement>('#message-input')!;
    assert.equal(composer.querySelector('#web-search, [data-icon="globe"]'), null);
    input.value = 'Cerca su GitHub OpenCode';
    input.dispatchEvent(new dom.window.Event('input', {bubbles:true}));
    assert.equal(composer.querySelector<HTMLButtonElement>('#send')!.disabled, false);
    composer.dispatchEvent(new dom.window.Event('submit', {cancelable:true}));
    await flush();
    const request = api.calls.find(call => call.method === 'POST' && call.path.endsWith('/messages'));
    assert.equal(request?.body.text, 'Cerca su GitHub OpenCode');
    assert.equal(Object.hasOwn(request!.body, 'webSearch'), false);
  });
}

test('recovering a legacy search presents its recorded query as an editable request', async t => {
  const api = new FixtureApi(), run = runFixture('failed');
  run.mode = 'chat'; run.webQuery = 'SQLite WAL'; run.errorCode = 'WEB_SEARCH_UNAVAILABLE';
  api.state.runs.push(run);
  const chat = api.state.conversations[0]!;
  chat.messages[0]!.text = 'SQLite WAL?';
  for (const message of chat.messages) message.runId = run.id;
  const {root,buttonText,dom,flush} = await setup(t,api);
  buttonText('Recupera domanda').click();
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
  assert.equal(input.value,'Cerca sul web: SQLite WAL');
  input.value = 'Spiegami il progetto';
  input.dispatchEvent(new dom.window.Event('input', {bubbles:true}));
  root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
  await flush();
  const sent = api.calls.find(call => call.method === 'POST' && call.path.endsWith('/messages'));
  assert.equal(sent?.body.text,'Spiegami il progetto');
  assert.equal(Object.hasOwn(sent!.body,'webSearch'),false);
});

test('closing a dialog restores focus to the same control after the underlying page is refreshed', async t => {
  const { root, dom } = await setup(t);
  const original = root.querySelector<HTMLButtonElement>('#app-settings')!;
  original.focus();
  const { dialog } = openDialog(root, { title:'Example', closeLabel:'Close' });
  dialog.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.focus();
  const replacement = original.cloneNode(true) as HTMLButtonElement;
  original.replaceWith(replacement);
  dialog.close();
  assert.equal(dom.window.document.activeElement, replacement);
});

test('guest entry exposes the sign-in action in the focused dialog', async t => {
  const api = new FixtureApi(); api.state.user.id='guest'; api.state.user.role='viewer';
  const {root,dom}=await setup(t,api);
  const dialog=root.querySelector('.login-dialog[open]')!;
  assert.equal(dialog.getAttribute('aria-label'),'Accedi alla Control Room');
  assert.equal(dom.window.document.activeElement,dialog.querySelector('input[type=password]'));
  assert.equal(dialog.querySelector('button[type=submit]')?.textContent,'Accedi');
  assert.equal(root.querySelector<HTMLElement>('.control-room-interface')!.inert,true);
});

test('a command entered in chat uses the chat approval setting without starting a mission', async t => {
  const api = new FixtureApi();
  const { root, dom, flush, click } = await setup(t, api);
  const input = root.querySelector<HTMLTextAreaElement>('#message-input')!;
  const approval = root.querySelector<HTMLSelectElement>('#approval-mode')!;
  input.value = 'Esegui npm test nel terminale';
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.match(approval.title, /Livello 1 · Manuale.*approvare il comando/);
  approval.value = 'automatic';
  approval.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  click('.automatic-approval-dialog[open] .button.primary');
  assert.equal(root.querySelector<HTMLButtonElement>('#send')!.disabled, false);
  root.querySelector('#composer')!.dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
  await flush();
  const request = api.calls.find(call => call.method === 'POST' && call.path.endsWith('/messages'));
  assert.equal(request?.body.useSelectedWorkspaceModel, undefined);
  assert.deepEqual(request?.body.permissions, { write: false, commands: true, deploy: false });
  assert.equal(approval.value, 'automatic');
});

test('model catalogue retains one page heading in English and Italian', async t => {
  const {root,click,setLanguage}=await setup(t);
  click('[data-view="models"]');
  for(const name of ['Catalogo modelli','Model catalog']){
    assert.equal(root.querySelector('#page-title')?.textContent,name);
    assert.deepEqual([...root.querySelectorAll('#page-view h2')].filter(n=>n.textContent===name),[]);
    assert.equal(root.querySelector('#page-view .page-intro .eyebrow'),null);
    if (name === 'Catalogo modelli') setLanguage('en');
  }
});

for (const native of [false, true]) test(`Project navigation and dialog back keep their scope in ${native ? 'VS Code' : 'Web'}`, async t => {
  const api = new FixtureApi(); api.native = native;
  const {root,click,buttonText,dom} = await setup(t,api,undefined,'#view=home');
  for (const selector of ['[data-view="journey"]','[data-view="workspace"]','[data-activity="git"]']) {
    assert.equal(root.querySelector<HTMLButtonElement>(selector)!.disabled,true,selector);
  }
  assert.equal(root.querySelector<HTMLElement>('#folder-options')!.hidden,true);
  click('#app-settings');
  assert.equal(root.querySelector('#settings-project'),null);
  assert.equal(buttonText('Account e connessioni',root.querySelector('#settings-models')!).disabled,false);
  click('#view-back');
  assert.equal(root.querySelector<HTMLElement>('#native-start')!.hidden,false);
  click('#native-start [data-start-project="p1"]');
  assert.equal(root.querySelector<HTMLButtonElement>('[data-view="journey"]')!.disabled,false);
  click('[data-view="control"]'); click('#model-picker');
  const picker = root.querySelector<HTMLDialogElement>('.model-choice-dialog')!;
  const search = picker.querySelector<HTMLInputElement>('input[type=search]')!;
  search.value = 'gemrouter'; search.dispatchEvent(new dom.window.Event('input'));
  const connect = buttonText('Collega un account',picker); connect.focus(); connect.click();
  const child = root.querySelector<HTMLDialogElement>('.connection-dialog')!;
  child.querySelector<HTMLButtonElement>('.dialog-back')!.click();
  assert.equal(picker.open,true);
  assert.equal(search.value,'gemrouter');
  assert.equal(picker.querySelectorAll('.model-option').length,1);
  assert.equal(root.querySelector('.connection-dialog'),null);
});
