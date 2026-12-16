import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureApi, JSDOM, setup } from './fixtures/control-room.ts';
import { renderMarkdown, renderWebMarkdown, updateStreamingMarkdown } from '../web/markdown.ts';
import { fileReference, type FileReference } from '../web/chat/file-links.ts';

test('chat file references preserve text and open only scoped paths in prose, links, tables and streams', () => {
  const {document} = new JSDOM().window;
  const opened: FileReference[] = [];
  const links = {root:'/home/user/demo', open:(ref:FileReference)=>opened.push(ref)};
  const text = [
    'Leggi **src/index.ts:2:3**, `assets/New City.png` e [note](docs/plan%20B.md#L7-L9).',
    '', 'File | Sorgente', '---|---', 'README.md | file:///home/user/demo/src/main.gd',
    '', 'https://example.test/x.ts e `https://example.test/help` e [`test.js`](https://example.test/).',
    '', '```ts','open("src/index.ts")','```',
    '', '![Copertina](assets/cover.png)',
    '', '[cmd](command:open) [other](file:///tmp/x.ts) `git diff src/x.ts` v1.2.3 [escape](..%2Fout.md)',
  ].join('\n');
  document.body.append(renderMarkdown(document,text,undefined,links));
  const buttons = () => [...document.querySelectorAll('button.chat-file-link')] as HTMLButtonElement[];
  assert.deepEqual(buttons().map(b=>b.textContent),['src/index.ts:2:3','assets/New City.png','note','README.md','file:///home/user/demo/src/main.gd','Copertina']);
  assert.ok(document.body.textContent.includes('src/index.ts:2:3, assets/New City.png e note.'));
  assert.equal(document.querySelectorAll('a[target="_blank"][rel="noopener noreferrer"]').length,3);
  assert.equal(document.querySelector('a button,pre button,a a,button a'),null);
  assert.equal(opened.length,0);
  for (const button of buttons()) button.click();
  assert.deepEqual(opened,[{path:'src/index.ts',line:2,column:3},{path:'assets/New City.png'},
    {path:'docs/plan B.md',line:7},{path:'README.md'},{path:'src/main.gd'},{path:'assets/cover.png'}]);
  document.body.replaceChildren(renderWebMarkdown(document,text));
  assert.equal(buttons().length,0);
  document.body.replaceChildren();
  assert.ok(updateStreamingMarkdown(document.body,'Apri `src/main.gd`\n\nPoi',links));
  const first = buttons()[0]!;
  assert.ok(updateStreamingMarkdown(document.body,'Apri `src/main.gd`\n\nPoi src/other.gd:42',links));
  assert.equal(buttons()[0],first);
  buttons()[1]!.click();
  assert.deepEqual(opened.at(-1),{path:'src/other.gd',line:42});
});

test('chat file references normalize Windows and POSIX locations without switching roots or schemes', () => {
  const win = 'C:\\Users\\Work Folder';
  assert.deepEqual(fileReference('c:\\users\\work folder\\src\\a.ts:6',win,'code'),{path:'src/a.ts',line:6});
  assert.deepEqual(fileReference('file:///C:/Users/Work%20Folder/a.js#L3C5',win),{path:'a.js',line:3,column:5});
  assert.deepEqual(fileReference('/opt/repo/a.md','/opt/repo/'),{path:'a.md'});
  for (const raw of ['../test.js','src/../file','%2e%2e%5cout.md','/tmp/project2/a.md','file://host/docs/x.md',
    'https://u:p@host/index.ts','command:x','javascript:alert(1)','vscode://file/home/1','//host/f.md',
    'C:\\other\\src.ts','src/a.ts:0','/tmp/project/%00.md','./../file.md','a/.. /foo.md']) {
    assert.equal(fileReference(raw,'/tmp/project','link'),undefined,raw);
  }
});

test('web chat opens the latest clicked file in Explorer at the requested line and keeps the draft', async t => {
  const api = new FixtureApi();
  api.state.conversations[0]!.messages[1]!.text = 'Apri src/slow.ts o [file](src/fast.ts:2:2).';
  const base = api.request.bind(api);
  let release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  const reads:string[] = [];
  api.request = async <T>(method:string,path:string,body?:unknown) => {
    if (path.includes('/file?')) {
      reads.push(path);
      if (path.includes('slow')) await slow;
      return {path,content:'first\nsecond\nthird',bytes:18,sha256:'a'.repeat(64)} as T;
    }
    if (path.includes('/files?')) return {rootPath:'/opt/project',path:'/opt/project',entries:[]} as T;
    return base<T>(method,path,body);
  };
  const {root,flush,buttonText} = await setup(t,api);
  const draft = root.querySelector<HTMLTextAreaElement>('#message-input')!;
  draft.value = 'conserva questa bozza';
  assert.deepEqual(reads,[]);
  buttonText('src/slow.ts').click();
  buttonText('file').click();
  await flush();
  assert.deepEqual(reads,['/api/projects/p1/file?path=src%2Fslow.ts','/api/projects/p1/file?path=src%2Ffast.ts']);
  assert.equal(root.querySelector('.wb-code mark')?.textContent,'e');
  assert.equal(root.querySelector('.wb-code')?.textContent,'first\nsecond\nthird');
  release();
  await flush();
  assert.equal(root.querySelector('#wb-document-tabs [aria-selected=true]')?.textContent?.trim(),'fast.ts');
  buttonText('Chat',root.querySelector('#wb-document-tabs')!).click();
  assert.equal(draft.value,'conserva questa bozza');
});
