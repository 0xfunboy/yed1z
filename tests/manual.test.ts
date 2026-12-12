import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { renderManual } from '../web/manual.ts';
import { topics } from '../web/manual-topics.ts';
import { access } from 'node:fs/promises';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

for (const language of ['it', 'en'] as const) test(`all guide chapters render complete articles and packaged images in ${language}`, async t => {
  const dom = new JSDOM('<main></main><script src="https://files.vscode-resource.vscode-cdn.net/extensions/haloforge/web/app.js?v=fixture"></script>', { url: 'https://webview.invalid/' });
  t.after(() => dom.window.close());
  const root: HTMLElement = dom.window.document.querySelector('main');
  for (const topic of topics) {
    const destinations: string[] = [];
    renderManual(root, { language, initialTopic: topic.id, onNavigate: value => destinations.push(value) });
    assert.equal(root.querySelector('.guide-article h3')?.textContent, topic.title[language === 'it' ? 0 : 1], topic.id);
    assert.ok(root.querySelector('.guide-note'), topic.id + ': complete article after figure');
    root.querySelector<HTMLButtonElement>('.guide-action')!.click();
    assert.deepEqual(destinations, [topic.destination], topic.id);
    const img = root.querySelector<HTMLImageElement>('.guide-example img');
    if (topic.image) {
      assert.ok(img, topic.id);
      const filename = new URL(img.src).pathname.split('/').at(-1)!;
      await access(new URL('../web/manual-images/' + filename, import.meta.url));
      assert.equal(new URL(img.src).origin, 'https://files.vscode-resource.vscode-cdn.net');
      if (topic.image.endsWith('-rc6')) {
        assert.ok(filename.endsWith('.png'));
        assert.equal(root.querySelector('.guide-mark-text'), null, 'unannotated screenshots remain usable');
      }
    }
  }
});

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
  renderManual(root,{language:'it',onNavigate:()=>{}});
  assert.equal(root.querySelector('.guide-index [aria-current="page"]')?.getAttribute('data-topic'), 'workbench');
});

test('operating guides lead to their product screens in both languages', t => {
  const dom = new JSDOM('<main></main>', {url:'https://yed1z.example/control'});
  t.after(() => dom.window.close());
  const root:HTMLElement = dom.window.document.querySelector('main');
  const cases = [
    ['project-journey','journey','Apri discussione condivisa','Open shared discussion'],
    ['users','connections','Gestisci utenti','Manage users'],
    ['knowledge','knowledge','Aggiorna indice vettoriale','Update vector index'],
    ['catalog','models','Impostazioni e stime di routing','Routing settings and estimates'],
    ['rc-modules','workspace','Nuova versione da integrare','New version pending integration'],
    ['candidate-review','journey','Apri differenze verificate','Open verified diff'],
    ['reserved-credit','connections','Token del progetto','Project tokens'],
    ['gpu-residency','infrastructure','Aggiorna telemetria','Refresh telemetry'],
    ['task-models','agents','Usa le preferenze di lavoro del team','Use team workload preferences']
  ] as const;
  for (const language of ['it','en'] as const) {
    for (const [topic,screen,it,en] of cases) {
      const targets:string[]=[];
      renderManual(root,{language,initialTopic:topic,onNavigate:value=>targets.push(value)});
      const phrase=language==='en'?en:it;
      assert.ok(root.querySelector('article')!.textContent!.includes(phrase), topic);
      const search=root.querySelector<HTMLInputElement>('.guide-search input')!;
      search.value=phrase;search.dispatchEvent(new dom.window.Event('input'));
      assert.ok(root.querySelector('.guide-index button[data-topic="'+topic+'"]'));
      root.querySelector<HTMLButtonElement>('.guide-article .guide-action')!.click();
      assert.deepEqual(targets,[screen]);
    }
  }
});
