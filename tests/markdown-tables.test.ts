import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { renderMarkdown } from '../web/markdown.ts';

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
