import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { renderMarkdown } from '../web/markdown.ts';
import { FixtureApi, setup } from './fixtures/control-room.ts';

test('chat tables preserve inline markup, aligned headers, escaped pipes and adjacent blocks', () => {
  const { document } = new JSDOM().window;
  const text = ['Un confronto', '| Modello | Percorso | Esito |', '| :--- | :---: | ---: |',
    '| **A** | `a|b` | x\\|y |', '| B | <img src=x> |', 'Dopo la tabella', '', '- voce'].join('\n');
  document.body.append(renderMarkdown(document, text));
  assert.deepEqual([...document.body.children].map(node => node.tagName), ['P','DIV','P','UL']);
  assert.deepEqual([...document.querySelectorAll('th')].map(node => [node.scope,node.dataset.align]), [['col','left'],['col','center'],['col','right']]);
  assert.deepEqual([...document.querySelectorAll('tbody td')].map(node => node.textContent), ['A','a|b','x|y','B','<img src=x>','']);
  assert.equal(document.querySelector('td strong')?.textContent,'A');
  assert.equal(document.querySelector('td code')?.textContent,'a|b');
  assert.equal(document.querySelector('img'),null);
});

test('prose, code fences and inconsistent separator widths remain literal', () => {
  const { document } = new JSDOM().window;
  const text = 'prosa | con pipe\n-|-|-\n\n```md\na|b\n---|---\n\n```';
  document.body.append(renderMarkdown(document, text));
  assert.equal(document.querySelector('table'),null);
  assert.equal(document.querySelector('pre code')?.textContent,'a|b\n---|---\n');
});

test('reading a table with the keyboard survives new rows and completion in the same reply', async t => {
  const api = new FixtureApi();
  const message = api.state.conversations[0]!.messages[1]!;
  const text = '| Area | Esito |\n| --- | --- |\n| Web | [Dettagli](https://example.test/) |';
  Object.assign(message, { text, status: 'streaming' });
  const { root, dom, app } = await setup(t, api);
  const table = () => root.querySelector<HTMLElement>('[data-message-id="m2"] .message-table-scroll')!;
  const afterPaint = () => new Promise(resolve => dom.window.requestAnimationFrame(resolve));
  const delta = '\n| VS Code | OK |';
  const first = table();
  first.scrollLeft = 88;
  first.focus();
  assert.equal(dom.window.document.activeElement, first);
  api.emit({ type: 'message.delta', data: { messageId: message.id, delta, offset: text.length } });
  await afterPaint();
  assert.equal(table().querySelectorAll('tbody tr').length, 2);
  assert.equal(dom.window.document.activeElement, table());
  assert.equal(table().scrollLeft, 88);

  table().querySelector('a')!.focus();
  Object.assign(message, { text: text + delta, status: 'complete' });
  await app.refresh();
  assert.equal(dom.window.document.activeElement, table().querySelector('a'));
  assert.equal(table().scrollLeft, 88);

  message.text = '| Indicatore | Valore |\n| --- | --- |\n| Utenti | 3 |';
  await app.refresh();
  assert.equal(table().scrollLeft, 0);
  assert.notEqual(dom.window.document.activeElement, table());
});
