import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureApi, setup } from './fixtures/control-room.ts';

test('knowledge and chat share the attachment limits but keep the original file chooser destination', async t => {
  const { click, root, dom, api, flush } = await setup(t);
  const chooser = root.querySelector<HTMLInputElement>('#file-input')!;
  let opened = 0;
  chooser.addEventListener('click', () => { opened++; });
  click('[data-view="knowledge"]');
  const header = '.project-page-heading .project-heading-actions button';
  assert.equal(root.querySelector(header)?.textContent, 'Aggiungi conoscenza');
  click('#knowledge-tab-files');
  assert.equal(root.querySelector(header)?.textContent, 'Carica file');
  assert.doesNotMatch(root.querySelector('#project-knowledge-content')!.textContent!, /MiB/);
  click(header);
  const popup = root.querySelector('.attachment-dialog[open]')!;
  assert.match(popup.textContent!, /privati/);
  assert.equal(popup.querySelector('.attachment-library'), null);
  const limits = popup.querySelector('.attachment-formats')!.textContent;
  assert.match(limits!, /1 MiB.*PDF.*5 MiB/);
  assert.equal(opened, 0);
  click('.attachment-actions button');
  assert.equal(opened, 1);
  click('[data-view="control"]');
  Object.defineProperty(chooser, 'files', {value:[new File(['Testo'], 'Guida.md')]});
  chooser.dispatchEvent(new dom.window.Event('change'));
  await flush();
  assert.deepEqual(api.calls.find(req => req.path === '/api/artifacts')?.body,
    {projectId:'p1', name:'Guida.md', content:'Testo', kind:'attachment', attachmentScope:'project'});
  assert.equal(root.querySelectorAll('#attachments-preview .attachment-chip').length, 0);
  click('#attach-file');
  assert.equal(root.querySelector('.attachment-formats')?.textContent, limits);
  assert.match(root.querySelector('.attachment-library')!.textContent!, /Guida.md/);
});

test('updating the vector index is a separate action in the search bar and unavailable to readers', async t => {
  const api = new FixtureApi();
  api.state.projects[0]!.routes.embedding = 'qwen';
  const { click, root, flush, app } = await setup(t, api);
  click('[data-view="knowledge"]');
  click('#knowledge-tab-search');
  const selector = 'form.page-toolbar [aria-label="Aggiorna indice vettoriale"]';
  const refresh = () => root.querySelector<HTMLButtonElement>(selector)!;
  assert.equal(refresh().type, 'button');
  assert.equal(refresh().textContent, '');
  assert.ok(refresh().querySelector('[data-icon="refresh"]'));
  click(selector);
  await flush();
  assert.equal(api.calls.filter(req => req.path === '/api/projects/p1/reindex').length, 1);
  assert.equal(api.calls.filter(req => req.path.endsWith('/knowledge/search')).length, 0);
  api.state.user.role = 'viewer';
  await app.refresh();
  assert.ok(refresh().disabled);
  assert.equal(root.querySelector<HTMLButtonElement>('form.page-toolbar [type="submit"]')?.disabled, false);
  click('#knowledge-tab-files');
  assert.ok(root.querySelector<HTMLButtonElement>('.project-heading-actions button')?.disabled);
});
