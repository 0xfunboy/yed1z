import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from './fixtures/control-room.ts';
import { filePreview } from '../web/workbench/file-preview.ts';

function open(path:string, content:string, ref?:{line:number;column?:number}) {
  const {document} = new JSDOM().window;
  const reader = filePreview(document,{path,content,sha256:'c'.repeat(64),bytes:Buffer.byteLength(content)},it=>it,ref);
  document.body.append(reader);
  const source = reader.querySelector('pre.wb-code') as HTMLPreElement;
  const action = (label:string) => [...reader.querySelectorAll('button')].find(button=>button.textContent===label)!;
  return {reader,source,action};
}

test('Shared file viewer highlights a chat position and preserves source, CRLF and clipboard text',()=>{
  const content = 'const item = "icon";\r\n\t🧭 map\r\n\r\n// <img src="local">\r\n';
  const {reader,source,action} = open('ui.ts',content,{line:2,column:3});
  assert.equal(source.querySelector('.wb-source-line.is-target')?.getAttribute('data-line'),'2');
  assert.equal(source.querySelector('mark')!.textContent,'🧭');
  assert.equal(source.querySelector('.wb-token-keyword')!.textContent,'const');
  assert.equal(source.querySelector('img'),null);
  const doc = reader.ownerDocument;
  const selection = doc.getSelection()!;
  selection.selectAllChildren(source);
  const copy = new doc.defaultView!.Event('copy',{cancelable:true,bubbles:true});
  let copied = '';
  Object.defineProperty(copy,'clipboardData',{value:{setData:(kind:string,value:string)=>{
    assert.equal(kind,'text/plain');copied=value;
  }}});
  source.dispatchEvent(copy);
  assert.equal(copied,content);
  action('A capo').click();
  assert.ok(source.classList.contains('is-wrapped'));
  const line = reader.querySelector('input')!;
  line.value='4';
  line.dispatchEvent(new doc.defaultView!.KeyboardEvent('keydown',{key:'Enter'}));
  assert.equal(source.querySelector('mark')!.textContent,'// <img src="local">');
  assert.equal(source.textContent,content);
});

test('Markdown preview uses the same inert renderer on both hosts and deep links show the source',()=>{
  const md = '# Example\n\n**one**\n\nA | B\n---|---\n1|2\n\n<script>alert(1)</script>\n\n![remote](https://example.org/a.png) [click](command:noop)';
  const {reader,source,action} = open('docs/README.md',md);
  assert.equal(reader.querySelector('article h2')!.textContent,'Example');
  assert.equal(reader.querySelectorAll('article td').length,2);
  assert.equal(reader.querySelector('script,img,a,iframe,object'),null);
  assert.equal(source.hidden,true);
  action('Sorgente').click();
  assert.equal(source.hidden,false);
  assert.equal(source.textContent,md);
  action('Anteprima').click();
  assert.equal(source.hidden,true);
  const linked = open('docs/README.md',md,{line:3});
  assert.equal(linked.source.hidden,false);
  assert.equal(linked.source.querySelector('mark')!.textContent,'**one**');
});

test('File viewer bounds large previews and navigates to the requested page with global line numbers',()=>{
  const {reader,source,action} = open('data.txt',Array.from({length:6082},(_,i)=>'line '+(i+1)).join('\n'),{line:5001});
  assert.equal(source.querySelector('mark')!.textContent,'line 5001');
  assert.equal(source.querySelectorAll('[data-line]').length,1000);
  action('Avanti').click();
  assert.equal(source.querySelector('[data-line]')!.getAttribute('data-line'),'6001');
  assert.equal(action('Avanti').disabled,true);
  action('Indietro').click();
  assert.equal(reader.querySelector('.wb-source-line')!.getAttribute('data-line'),'5001');
  assert.equal(open('blank.txt','').reader.querySelector('.wb-help')!.textContent,'Il file è vuoto.');
});
