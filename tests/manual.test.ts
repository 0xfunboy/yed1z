import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { renderManual } from '../web/manual.ts';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('manual uses packaged image origins in the VS Code webview and links to the actual product screen', t => {
  const dom = new JSDOM('<main></main><script src="https://files.vscode-resource.vscode-cdn.net/extensions/haloforge/web/app.js?v=0123456789abcdef"></script>', { url:'https://webview.invalid/' });
  t.after(() => dom.window.close());
  const doc:Document = dom.window.document, root=doc.querySelector('main')!, targets:string[]=[];
  renderManual(root,{language:'en',initialTopic:'workspace',onNavigate:value=>targets.push(value)});
  assert.equal(root.querySelector('.guide-article h3')?.textContent,'Define a workspace');
  assert.equal(root.querySelector('img')?.src,'https://files.vscode-resource.vscode-cdn.net/extensions/haloforge/web/guide-workspace.webp?v=0123456789abcdef');
  root.querySelectorAll<HTMLButtonElement>('.guide-mark')[1].click();
  assert.match(root.querySelector('.guide-mark-text')?.textContent??'',/identity for this project/);
  root.querySelector<HTMLButtonElement>('.guide-action')!.click();
  assert.deepEqual(targets,['workspace']);
});

test('manual search, empty results and reset preserve access to version-specific guidance', t => {
  const dom = new JSDOM('<main></main>', {url:'http://127.0.0.1/control'});
  t.after(() => dom.window.close());
  const root:HTMLElement = dom.window.document.querySelector('main');
  renderManual(root,{language:'it',initialTopic:'context',version:'1.0.0-rc.1',onNavigate:()=>{}});
  assert.match(root.querySelector('.guide-compatibility')?.textContent??'',/richiedono il coordinator RC2/);
  const visibleTopics = () => Array.from(root.querySelectorAll<HTMLButtonElement>('.guide-index button[data-topic]'), button => button.dataset.topic);
  const originalTopics = visibleTopics();
  const input=root.querySelector('input')!;
  const search=(value:string) => {input.value=value;input.dispatchEvent(new dom.window.Event('input'));};
  search('git fast-forward');
  assert.equal(root.querySelector('.guide-article h3')?.textContent,'Sincronizzare un repository');
  search('invalidZZ99'); assert.ok(root.querySelector<HTMLElement>('.guide-article')!.hidden);
  search(''); assert.ok(!root.querySelector<HTMLElement>('.guide-article')!.hidden);
  assert.deepEqual(visibleTopics(), originalTopics);
  renderManual(root,{language:'it',initialTopic:'context',version:'1.0.0-rc.2',onNavigate:()=>{}});
  assert.equal(root.querySelector('.guide-compatibility'),null);
});
