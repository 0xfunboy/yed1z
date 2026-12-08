import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureApi, setup } from './fixtures/control-room.ts';
import { openDialog } from '../web/ui/dialog.ts';

for (const native of [false, true]) {
  test((native ? 'Editor' : 'Web') + ' distinguishes settings, appearance, permissions and web search in both languages', async t => {
    const api = new FixtureApi(); api.native = native;
    const {root,click} = await setup(t, api);
    const icon = (id: string) => root.querySelector(id)?.querySelector('svg');
    for (const [id, name] of [['#chat-options','more'],['#project-settings','settings'],['#mission-settings','sliders'],['#web-search','globe'],['#theme-switch','sun'],['#user-action','logout']]) {
      const svg = icon(id);
      if (id === '#theme-switch') assert.ok(['moon','sun'].includes(svg?.getAttribute('data-icon') ?? ''));
      else assert.equal(svg?.getAttribute('data-icon'),name);
      assert.equal(svg?.getAttribute('aria-hidden'),'true');
      assert.equal(svg?.getAttribute('focusable'),'false');
    }
    assert.equal(root.querySelector('#mission-settings')?.getAttribute('aria-label'),'Autonomia e limiti');
    click('#language-switch');
    assert.equal(root.querySelector('#mission-settings')?.getAttribute('aria-label'),'Autonomy and limits');
    const result = openDialog(root, {title:'Example',closeLabel:'Close'});
    const close = result.dialog.querySelector<HTMLButtonElement>('.dialog-header [aria-label="Close"]')!;
    assert.equal(close.firstElementChild?.getAttribute('data-icon'),'close');
    assert.equal(close.getAttribute('aria-label'),'Close');
    close.click(); assert.equal(result.dialog.open,false);
  });
}

test('guest entry exposes the sign-in action in the focused dialog', async t => {
  const api = new FixtureApi(); api.state.user.id='guest'; api.state.user.role='viewer';
  const {root,dom}=await setup(t,api);
  const dialog=root.querySelector('.login-dialog[open]')!;
  assert.equal(dialog.getAttribute('aria-label'),'Accedi alla Control Room');
  assert.equal(dom.window.document.activeElement,dialog.querySelector('input[type=password]'));
  assert.equal(dialog.querySelector('button[type=submit]')?.textContent,'Accedi');
  assert.equal(root.querySelector<HTMLElement>('.control-room-interface')!.inert,true);
});

test('model catalogue retains one page heading in English and Italian', async t => {
  const {root,click}=await setup(t);
  click('[data-view="models"]');
  for(const name of ['Catalogo modelli','Model catalog']){
    assert.equal(root.querySelector('#page-title')?.textContent,name);
    assert.deepEqual([...root.querySelectorAll('#page-view h2')].filter(n=>n.textContent===name),[]);
    assert.equal(root.querySelector('#page-view .page-intro .eyebrow'),null);
    click('#language-switch');
  }
});

for (const native of [false, true]) test(`Project navigation and dialog back keep their scope in ${native ? 'VS Code' : 'Web'}`, async t => {
  const api = new FixtureApi(); api.native = native;
  const {root,click,buttonText,dom} = await setup(t,api,undefined,'#view=home');
  for (const selector of ['[data-view="journey"]','[data-view="workspace"]','[data-activity="git"]','#wb-project-setup']) {
    assert.equal(root.querySelector<HTMLButtonElement>(selector)!.disabled,true,selector);
  }
  click('#home-settings');
  assert.equal(root.querySelector<HTMLButtonElement>('#settings-project .button')?.disabled, false);
  assert.equal(buttonText('Workspace e Git',root.querySelector('#settings-project')!).disabled,true);
  assert.equal(buttonText('Account e connessioni',root.querySelector('#settings-models')!).disabled,false);
  click('#view-back');
  assert.equal(root.querySelector<HTMLElement>('#native-start')!.hidden,false);
  click('[data-start-project="p1"]');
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
