import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureApi, setup } from './fixtures/control-room.ts';
import { openDialog } from '../web/ui/dialog.ts';

for (const native of [false, true]) {
  test((native ? 'Editor' : 'Web') + ' distinguishes settings, appearance, permissions and web search in both languages', async t => {
    const api = new FixtureApi(); api.native = native;
    const {root,click} = await setup(t, api);
    const icon = (id: string) => root.querySelector(id)?.querySelector('svg');
    for (const [id, name] of [['#open-settings','settings'],['#project-settings','settings'],['#mission-settings','sliders'],['#web-search','globe'],['#theme-switch','sun'],['#user-action','logout']]) {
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
    const close = result.dialog.querySelector<HTMLButtonElement>('.dialog-header button')!;
    assert.equal(close.firstElementChild?.getAttribute('data-icon'),'close');
    assert.equal(close.getAttribute('aria-label'),'Close');
    close.click(); assert.equal(result.dialog.open,false);
  });
}

test('guest entry uses a sign-in icon', async t => {
  const api = new FixtureApi(); api.state.user.id='guest'; api.state.user.role='viewer';
  const {root}=await setup(t,api);
  assert.equal(root.querySelector('#user-action svg')?.getAttribute('data-icon'),'login');
  assert.equal(root.querySelector('#user-action')?.getAttribute('aria-label'),'Accedi');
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
