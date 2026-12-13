import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { renderMarkdown } from '../web/markdown.ts';

function render(...lines: string[]) {
  const {document} = new JSDOM().window;
  document.body.append(renderMarkdown(document, lines.join('\n')));
  return document.body;
}

test('chat formats sections, nested inline code and continued lists without leaking markup', () => {
  const body = render('Risultato', '---', '## 4. Distribuzione', '', '**Artefatti in `deploy/`**',
    '', '4. **Servizio**', '   - `npm run build`', '   - *Verifica*', '5. [**`README.md`**](https://example.test/a_(b))',
    '', '***', '', '> Prima riga', '> Seconda riga');
  assert.deepEqual([...body.children].map(node => node.tagName), ['P','HR','H3','P','OL','HR','BLOCKQUOTE']);
  assert.equal(body.querySelector('p strong code')!.textContent, 'deploy/');
  assert.equal(body.querySelector('ol')!.start, 4);
  assert.equal(body.querySelector('ol > li > ul > li > code')!.textContent, 'npm run build');
  assert.equal(body.querySelector('li em')!.textContent, 'Verifica');
  assert.equal(body.querySelector('a strong code')!.textContent, 'README.md');
  assert.equal(body.querySelector('a')!.href, 'https://example.test/a_(b)');
  assert.doesNotMatch(body.textContent!, /`|\*\*|---/);
});

test('literal identifiers, punctuation, diffs and code remain intact while streaming and on completion', () => {
  const code = ['--- a/file', '+++ b/file', '---', '```', '**foo** — `bar`', '<script>alert(1)</script>', ''].join('\n');
  const path = 'C:\\Users\\Projects\\a_b_c — 1--2';
  for (const tail of ['', '\n````']) {
    const body = render(path, '', '````diff', code + tail);
    assert.equal(body.querySelector('p')!.textContent, path);
    assert.equal(body.querySelector('pre code')!.textContent, code);
    assert.equal(body.querySelector('script, hr, strong'), null);
  }
});

test('nested formatting keeps HTML, images and unsafe destinations inert', () => {
  const body = render('**[test](javascript:alert(1))**', '![img](https://example.test/image.png)',
    '> <svg onload=alert(1)>', '', '- [`bad`](https://u:p@example.test/)', '- [`ok`](https://example.test/)');
  assert.equal(body.querySelector('img, svg, script, iframe'), null);
  assert.equal(body.querySelectorAll('a').length, 1);
  assert.equal(body.querySelector('a')!.rel, 'noopener noreferrer');
  assert.equal(body.querySelector('a')!.textContent, 'ok');
});

test('chat tables retain code pipes, including literal backticks, and stop at plain prose', () => {
  const body = render('| Input | Risultato |', '|---|---|', '| **`a|b`** | ``c|`d`` |', 'Fine.');
  assert.deepEqual([...body.querySelectorAll('td code')].map(code => code.textContent), ['a|b','c|`d']);
  assert.equal(body.querySelector('p')!.textContent, 'Fine.');
});
