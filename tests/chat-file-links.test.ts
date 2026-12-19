import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureApi, JSDOM, now, runFixture, setup } from './fixtures/control-room.ts';
import { renderMarkdown, renderWebMarkdown, updateStreamingMarkdown } from '../web/markdown.ts';
import { ApiError } from '../web/api.ts';
import { visitChatDestination } from '../web/workbench/chat-destination.ts';
import { fileLink, fileReference, type FileReference } from '../web/chat/file-links.ts';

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
    {path:'docs/plan B.md',line:7},{path:'README.md'},{path:'src/main.gd',exact:true},{path:'assets/cover.png'}]);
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
  assert.deepEqual(fileReference('c:\\users\\work folder\\src\\a.ts:6',win,'code'),{path:'src/a.ts',line:6,exact:true});
  assert.deepEqual(fileReference('file:///C:/Users/Work%20Folder/a.js#L3C5',win),{path:'a.js',line:3,column:5,exact:true});
  assert.deepEqual(fileReference('/opt/repo/a.md','/opt/repo/'),{path:'a.md',exact:true});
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
  assert.deepEqual(reads,['/api/projects/p1/file?path=src%2Fslow.ts&view=explorer','/api/projects/p1/file?path=src%2Ffast.ts&view=explorer']);
  assert.equal(root.querySelector('.wb-code mark')?.textContent,'e');
  assert.equal(root.querySelector('.wb-code')?.textContent,'first\nsecond\nthird');
  release();
  await flush();
  assert.equal(root.querySelector('#wb-document-tabs [aria-selected=true]')?.textContent?.trim(),'fast.ts');
  buttonText('Chat',root.querySelector('#wb-document-tabs')!).click();
  assert.equal(draft.value,'conserva questa bozza');
});

test('chat joins screenshot names to the folder and project in this answer only', () => {
  const {document} = new JSDOM().window;
  const opened: FileReference[] = [];
  const root = 'C:\\Users\\Work Folder';
  const links = {root,open:(ref:FileReference)=>opened.push(ref)};
  const reply = document.createElement('section');
  reply.className = 'message-body';
  document.body.append(reply);
  reply.append(renderMarkdown(document, [
    'Avvia `demo/Artifacts/build/demo.exe`.',
    '', 'Screenshot nella cartella `Artifacts/shots/`.',
    '', '- `hero_city02.png` — ritratto',
    '- kame_city02.png — città',
    '- [scena](Artifacts/shots/scene.png)',
    '- [radice](./other.png)',
  ].join('\n'),undefined,links));
  for (const link of reply.querySelectorAll<HTMLButtonElement>('.chat-file-link')) link.click();
  assert.deepEqual(opened,[
    {path:'demo/Artifacts/build/demo.exe'},
    {path:'Artifacts/shots',directory:true,suggestedPath:'demo/Artifacts/shots'},
    {path:'hero_city02.png',suggestedPath:'demo/Artifacts/shots/hero_city02.png'},
    {path:'kame_city02.png',suggestedPath:'demo/Artifacts/shots/kame_city02.png'},
    {path:'Artifacts/shots/scene.png',suggestedPath:'demo/Artifacts/shots/scene.png'},
    {path:'other.png',exact:true},
  ]);
  assert.deepEqual(fileReference('C:\\Users\\Work Folder\\foo\\',root,'code'),{path:'foo',directory:true,exact:true});
  for (const invalid of ['../','//host/','./','Artifacts/shots/:2','file:///D:/foo/','a/../b/']) {
    assert.equal(fileReference(invalid,root,'link'),undefined);
  }
  reply.replaceChildren(renderMarkdown(document,'a/img/a.png b/img/a.png [vista](img/b.png)',undefined,links));
  reply.querySelector<HTMLButtonElement>('.chat-file-link:last-child')!.click();
  assert.deepEqual(opened.at(-1),{path:'img/b.png'});
  reply.replaceChildren(renderMarkdown(document,'demo/src/b.ts [file](src/a.ts)',undefined,links));
  reply.querySelector<HTMLButtonElement>('.chat-file-link:last-child')!.click();
  assert.deepEqual(opened.at(-1),{path:'src/a.ts'});
});

test('a folded file receipt qualifies an abbreviated chat path before scanning unrelated repositories',async t=>{
  const api = new FixtureApi(), run = runFixture('succeeded'), chat = api.state.conversations[0]!;
  run.mode = 'chat';
  for (const msg of chat.messages) msg.runId = run.id;
  chat.messages[1]!.text = '## Cosa ho cambiato in `game/scenes/play_rig.gd:2` e `city.gd`';
  const file = 'demo/game/scenes/play_rig.gd';
  run.operations = [{id:'change',taskId:run.tasks[0]!.id,kind:'write',state:'succeeded',label:'write_file',digest:'digest',
    startedAt:now,evidenceId:'proof',fileChanges:[{path:file,kind:'modified'}]}];
  api.state.runs.push(run);
  const base = api.request.bind(api);
  const reads:string[] = [];
  api.request = async <T>(method:string,path:string,body?:unknown) => {
    const url = new URL(path,'http://fixture');
    if (url.pathname.endsWith('/files/find')) {
      reads.push('scan');
      return {rootPath:'/opt/project',truncated:true,entries:[]} as T;
    }
    if (url.pathname.endsWith('/file')) {
      const requested = url.searchParams.get('path')!;
      reads.push(requested);
      if (requested !== file) throw new ApiError('Assente',404,'PATH_NOT_FOUND');
      return {path:'/opt/project/'+file,content:'first\nsecond',bytes:12,sha256:'f'.repeat(64)} as T;
    }
    if (url.pathname.endsWith('/files')) return {rootPath:'/opt/project',path:'/opt/project',entries:[]} as T;
    return base<T>(method,path,body);
  };
  const {root,flush,buttonText} = await setup(t,api);
  const folded = root.querySelector<HTMLDetailsElement>('.turn-files')!;
  assert.equal(folded.open,false);
  assert.ok(folded.querySelector('.chat-file-link'));
  buttonText('game/scenes/play_rig.gd:2').click();
  await flush();
  assert.deepEqual(reads,[file]);
  assert.equal(root.querySelector('.wb-code mark')?.textContent,'second');
});

test('Windows shot links use the same cell and a unique project from receipts, never a folder from a previous row', () => {
  const {document} = new JSDOM().window;
  const opened: FileReference[] = [];
  const root = 'C:\\Users\\Work Folder';
  const links = {root,open:(ref:FileReference)=>opened.push(ref)};
  const article = document.createElement('article');
  article.className = 'message';
  const receipts = document.createElement('details');
  receipts.className = 'turn-files';
  const record = (path:string) => receipts.append(fileLink(document,links,fileReference(path,root,'record')!));
  const reply = document.createElement('section');
  reply.className = 'message-body';
  document.body.append(article);
  article.append(receipts,reply);
  record('Demo\\Game\\Scenes\\play_rig.gd');
  record('Demo/Game/City.gd');
  reply.append(renderMarkdown(document,[
    '## Codice `game/scenes/play_rig.gd` e `city.gd`',
    '', 'Prova | Esito', '---|---',
    'Test | `game/reports/report_33/`',
    'Schermate | `Artifacts/shots/start.png` e `orbit.png`',
    '', 'Riavvia `Artifacts\\build\\Game.exe`. [Radice](./city.gd)',
  ].join('\n'),undefined,links));
  for (const button of reply.querySelectorAll<HTMLButtonElement>('.chat-file-link')) button.click();
  assert.deepEqual(opened,[
    {path:'game/scenes/play_rig.gd',suggestedPath:'Demo/Game/Scenes/play_rig.gd'},
    {path:'city.gd',suggestedPath:'Demo/Game/City.gd'},
    {path:'game/reports/report_33',directory:true,fallbackPath:'Demo/game/reports/report_33'},
    {path:'Artifacts/shots/start.png',fallbackPath:'Demo/Artifacts/shots/start.png'},
    {path:'orbit.png',fallbackPath:'Demo/Artifacts/shots/orbit.png'},
    {path:'Artifacts/build/Game.exe',fallbackPath:'Demo/Artifacts/build/Game.exe'},
    {path:'city.gd',exact:true},
  ]);
  record('Second/game/scenes/play_rig.gd');
  record('Second/game/city.gd');
  for (const button of reply.querySelectorAll<HTMLButtonElement>('.chat-file-link')) button.click();
  assert.deepEqual(opened.slice(7,9),[{path:'game/scenes/play_rig.gd'},{path:'city.gd'}]);
  assert.deepEqual(opened.at(-2),{path:'Artifacts/build/Game.exe'});
  reply.replaceChildren(renderMarkdown(document,'Apri `./Source/` e poi `city.gd`.',undefined,links));
  reply.querySelector<HTMLButtonElement>('.chat-file-link:last-child')!.click();
  assert.deepEqual(opened.at(-1),{path:'city.gd',suggestedPath:'Source/city.gd'});
});

test('links in another table cell never override a sibling or introduce a following list',()=>{
  const {document} = new JSDOM().window;
  const opened:FileReference[] = [];
  const links = {root:'/work',open:(ref:FileReference)=>opened.push(ref)};
  const reply = document.createElement('section');
  reply.className = 'message-body';
  reply.append(renderMarkdown(document,[
    'Progetto | Immagini','---|---',
    'A | `A/shots/start.png` e `orbit.png`',
    'B | `B/shots/orbit.png` e `start.png`',
    'C | `start.png`',
    'Log | `B/reports/`',
    '', '- `intro.png`',
  ].join('\n'),undefined,links));
  for (const button of reply.querySelectorAll<HTMLButtonElement>('.chat-file-link')) button.click();
  assert.deepEqual(opened,[
    {path:'A/shots/start.png'},
    {path:'orbit.png',fallbackPath:'A/shots/orbit.png'},
    {path:'B/shots/orbit.png'},
    {path:'start.png',fallbackPath:'B/shots/start.png'},
    {path:'start.png'},
    {path:'B/reports',directory:true},
    {path:'intro.png'},
  ]);
  const article = document.createElement('article');
  article.className = 'message';
  const receipts = document.createElement('details');
  receipts.className = 'turn-files';
  receipts.append(fileLink(document,links,fileReference('B/shots/orbit.png',links.root,'record')!));
  article.append(receipts,reply);
  const orbit = reply.querySelector<HTMLButtonElement>('tbody tr:first-child .chat-file-link:last-child')!;
  orbit.click();
  assert.deepEqual(opened.at(-1),{path:'orbit.png',fallbackPath:'A/shots/orbit.png'});
});

test('a project prefix from a folded receipt also qualifies a folder’s listed screenshots',async()=>{
  const {document} = new JSDOM().window;
  const root = 'C:\\Repos';
  const opened:FileReference[] = [];
  const links = {root,open:(ref:FileReference)=>opened.push(ref)};
  const article = document.createElement('article');
  article.className = 'message';
  const receipts = document.createElement('details');
  receipts.className = 'turn-files';
  receipts.append(fileLink(document,links,fileReference('Project/Game/city.gd',root,'record')!));
  const reply = document.createElement('section');
  reply.className = 'message-body';
  article.append(receipts,reply);
  reply.append(renderMarkdown(document,[
    'Modifica a `game/city.gd`.',
    '', 'Screenshot in `Artifacts/shots/`',
    '', '- `orbit.png`',
  ].join('\n'),undefined,links));
  reply.querySelector<HTMLButtonElement>('li .chat-file-link')!.click();
  const found = 'Project/Artifacts/shots/orbit.png';
  const attempts:string[] = [];
  await visitChatDestination(opened[0]!,root,{
    current:()=>true,t:it=>it,
    open:async path=>{
      attempts.push(path);
      if (path!==found) throw new ApiError('Missing',404,'chat_file_missing');
    },
    find:async()=>assert.fail('The folder and listed file should share the same qualified spelling'),
    choose:async()=>assert.fail('Only one project'),
  });
  assert.equal(attempts.at(-1),found);
});

test('a trailing path separator ends an unquoted folder before prose and the next file',()=>{
  const {document} = new JSDOM().window;
  const opened:FileReference[] = [];
  const links = {root:'C:\\Repos',open:(ref:FileReference)=>opened.push(ref)};
  const reply = document.createElement('section');
  reply.className = 'message-body';
  const text = 'In C:\\Repos\\Work Folder\\art\\ trovi hero.png e shadow.png. In demo/assets/ trovi scena.jpg.';
  assert.ok(updateStreamingMarkdown(reply,text,links));
  assert.equal(reply.textContent,text);
  for (const button of reply.querySelectorAll<HTMLButtonElement>('.chat-file-link')) button.click();
  assert.deepEqual(opened,[
    {path:'Work Folder/art',directory:true,exact:true},
    {path:'hero.png',suggestedPath:'Work Folder/art/hero.png'},
    {path:'shadow.png',suggestedPath:'Work Folder/art/shadow.png'},
    {path:'demo/assets',directory:true},
    {path:'scena.jpg',suggestedPath:'demo/assets/scena.jpg'},
  ]);
  reply.replaceChildren(renderMarkdown(document,'Apri src/screens/[game]/index.tsx e poi src/screens/(player)/style.css.',undefined,links));
  assert.deepEqual([...reply.querySelectorAll('.chat-file-link')].map(b=>b.textContent),[
    'src/screens/[game]/index.tsx','src/screens/(player)/style.css',
  ]);
});

test('chat disambiguates only visible matches and never relocates absolute, stale or denied reads', async () => {
  const root = 'C:\\Repos';
  const opened:string[] = [];
  const file = (path:string)=>({name:'hero.png',kind:'file' as const,path});
  let current = true, scans = 0;
  const ctx: Parameters<typeof visitChatDestination>[2] = {
    t:it=>it,current:()=>current,
    async open(path) {
      opened.push(path);
      if (path === 'private/hero.png') throw new ApiError('Accesso negato',403,'chat_file_access');
      if (path !== 'B/HERO.png') throw new ApiError('File assente',404,'chat_file_missing');
    },
    async find() {
      scans++;
      return {rootPath:root,truncated:false,entries:[
        file(root+'\\B\\HERO.png'),file(root+'\\A\\hero.png'),file(root+'-2\\hero.png'),
        file(root+'\\..\\hero.png'),file(root+'\\other-hero.png'),
        {...file(root+'\\secret\\hero.png'),restriction:'protected'},
        {...file(root+'\\other\\hero.png'),restriction:'symlink'},
      ]};
    },
    async choose(paths,partial) {
      assert.deepEqual(paths,['A/hero.png','B/HERO.png']);
      assert.equal(partial,false);
      return paths[1];
    },
  };
  const fallbackPath = 'B/HERO.png';
  await assert.rejects(visitChatDestination({path:'private/hero.png',fallbackPath},root,ctx),/Accesso negato/);
  await assert.rejects(visitChatDestination({path:'hero.png',exact:true,fallbackPath},root,ctx),/Percorso non trovato/);
  await visitChatDestination({path:'hero.png',fallbackPath},root,ctx);
  assert.deepEqual(opened.slice(-2),['hero.png',fallbackPath]);
  await visitChatDestination({path:'B/HERO.png',fallbackPath:'private/hero.png'},root,ctx);
  assert.equal(opened.at(-1),fallbackPath);
  assert.equal(scans,0);
  await visitChatDestination({path:'hero.png'},root,ctx);
  assert.equal(scans,1);
  assert.equal(opened.at(-1),'B/HERO.png');
  await visitChatDestination({path:'hero.png'},root,{...ctx,choose:async paths=>{current=false;return paths[0];}});
  assert.equal(opened.at(-1),'hero.png');
});

test('a single exact name from a partial scan opens immediately and a stale path can be replaced', async () => {
  const rootPath = '/work';
  const opened:string[] = [];
  let previous = 'old/hero.png', scans = 0;
  const path = 'demo/Artifacts/shots/hero.png';
  for (let i=0;i<2;i++) {
    await visitChatDestination({path:'hero.png'},rootPath,{
      previous,t:it=>it,current:()=>true,
      async open(value) {
        opened.push(value);
        if (value !== path) throw new ApiError('File assente',404,'PATH_NOT_FOUND');
      },
      remember:value=>{previous=value;},
      async find(query) {
        ++scans;
        assert.equal(query,'hero.png');
        return {rootPath,truncated:true,entries:[{name:query,path:rootPath+'/'+path,kind:'file'}]};
      },
      async choose(){assert.fail('Only one exact match');},
    });
  }
  assert.equal(scans,1);
  assert.deepEqual(opened,['old/hero.png','hero.png',path,path]);
});

for (const role of ['admin','operator'] as const) test('web chat reveals a build binary within the Explorer access of '+role, async t => {
  const api = new FixtureApi();
  api.state.user.role=role;
  api.state.conversations[0]!.messages[1]!.text = 'Apri `build/demo.exe`.';
  const base = api.request.bind(api);
  const rootPath = '/opt/project';
  const folder = {name:'build',path:rootPath+'/build',kind:'directory'};
  const binary = {name:'demo.exe',path:folder.path+'/demo.exe',kind:'file'};
  const reads:string[] = [];
  api.request = async <T>(method:string,path:string,body?:unknown) => {
    const url = new URL(path,'http://fixture');
    if (url.pathname.endsWith('/files/find')) {
      reads.push('locate '+url.searchParams.get('locate'));
      return {rootPath,truncated:false,entries:[binary]} as T;
    }
    if (url.pathname.endsWith('/file')) reads.push('file');
    if (url.pathname.endsWith('/files')) {
      const key=url.searchParams.get('path');
      if (key) reads.push(key);
      if (key==='build') return {rootPath,path:folder.path,browseOnly:true,entries:[{...binary,browseOnly:true}]} as T;
      return {rootPath,path:rootPath,entries:[role==='admin' ? {...folder,browseOnly:true} : {...folder,restriction:'protected'}]} as T;
    }
    return base<T>(method,path,body);
  };
  const {root,flush,buttonText} = await setup(t,api);
  buttonText('build/demo.exe').click();
  await flush();
  assert.deepEqual(reads,[role==='admin' ? 'build' : 'locate exact']);
  assert.equal(root.querySelector('.wb-folder-tile[aria-current]')?.textContent,role==='admin' ? binary.name : folder.name);
  assert.match(root.querySelector('.wb-file-location')!.textContent!,/demo\.exe/);
});

test('web chat resolves an ambiguous name inline and opens the choice again without scanning or showing a dialog', async t => {
  const api = new FixtureApi();
  api.state.conversations[0]!.messages[1]!.text = 'Apri `scene.gd:2`.';
  const base = api.request.bind(api);
  let scans=0;
  const reads:string[] = [];
  const rootPath = '/opt/project';
  api.request = async <T>(method:string,path:string,body?:unknown) => {
    const url = new URL(path,'http://fixture');
    if (url.pathname.endsWith('/files/find')) {
      scans++;
      assert.equal(url.searchParams.get('locate'),'1');
      return {rootPath,truncated:true,entries:['A','B'].map(key=>({kind:'file',name:'scene.gd',path:rootPath+'/'+key+'/scene.gd'}))} as T;
    }
    if (url.pathname.endsWith('/file')) {
      const file = url.searchParams.get('path')!;
      reads.push(file);
      if (file==='scene.gd') throw new ApiError('Assente',404,'PATH_NOT_FOUND');
      return {path:rootPath+'/'+file,content:'first\nsecond',bytes:12,sha256:'f'.repeat(64)} as T;
    }
    if (url.pathname.endsWith('/files')) return {rootPath,path:rootPath,entries:[]} as T;
    return base<T>(method,path,body);
  };
  const {root,flush,buttonText} = await setup(t,api);
  const open = buttonText('scene.gd:2');
  open.click();
  await flush();
  assert.equal(root.querySelector('dialog[open]'),null);
  const choices = root.querySelector('.message-body .wb-file-choices')!;
  assert.ok(choices);
  buttonText('B/scene.gd',choices).click();
  await flush();
  assert.equal(root.querySelector('.wb-file-choices'),null);
  assert.equal(root.querySelector('.wb-code mark')?.textContent,'second');
  buttonText('Chat',root.querySelector('#wb-document-tabs')!).click();
  await flush();
  buttonText('scene.gd:2').click();
  await flush();
  assert.equal(scans,1);
  assert.deepEqual(reads,['scene.gd','B/scene.gd','B/scene.gd']);
  assert.equal(root.querySelector('dialog[open]'),null);
});

test('Windows chat links keep complete paths with spaces, punctuation and literal separators while streaming',()=>{
  const {document}=new JSDOM().window;
  const opened:FileReference[]=[];
  const root='C:\\Users\\Work Folder';
  const links={root,open:(ref:FileReference)=>opened.push(ref)};
  const text=[
    'Apri '+root+'\\Giochi\\Lume di Marea\\main.gd:42:2 e guida.md.',
    'Vedi "'+root+'\\Giochi\\_assets\\Hero (2).png" e «art/Lume di Marea.png».',
    'Verifica '+root+'\\.gitignore.'
  ].join(' ');
  assert.ok(updateStreamingMarkdown(document.body,text,links));
  assert.equal(document.body.textContent,text);
  for(const button of document.body.querySelectorAll('button.chat-file-link')) button.click();
  assert.deepEqual(opened,[
    {path:'Giochi/Lume di Marea/main.gd',line:42,column:2,exact:true},
    {path:'guida.md'},
    {path:'Giochi/_assets/Hero (2).png',exact:true},
    {path:'art/Lume di Marea.png'},
    {path:'.gitignore',exact:true}
  ]);
  document.body.replaceChildren(renderMarkdown(document,
    'C:\\Users\\Other Folder\\scene.gd, "D:\\Game 2\\Hero (2).png", \\\\server\\Game 3\\shot.png e /other/project 4/out.ts.',undefined,links));
  assert.equal(document.body.querySelector('.chat-file-link'),null);
});

test('web opens the complete spaced path directly without searching for a shorter name',async t=>{
  const api=new FixtureApi();
  api.state.projects[0]!.workspace='/opt/project';
  api.state.conversations[0]!.messages[1]!.text='Leggi /opt/project/Source files/Main (2).gd:2.';
  const requests:string[]=[];
  const base=api.request.bind(api);
  api.request=async<T>(method:string,path:string,body?:unknown)=>{
    const url=new URL(path,'http://fixture');
    if(url.pathname.endsWith('/files/find')) requests.push('search');
    if(url.pathname.endsWith('/file')) {
      requests.push(url.searchParams.get('path')!);
      return {path,content:'first\nsecond',bytes:12,sha256:'f'.repeat(64)} as T;
    }
    if(url.pathname.endsWith('/files')) return {rootPath:'/opt/project',path:'/opt/project',entries:[]} as T;
    return base<T>(method,path,body);
  };
  const {root,flush,buttonText}=await setup(t,api);
  buttonText('/opt/project/Source files/Main (2).gd:2').click();
  await flush();
  assert.deepEqual(requests,['Source files/Main (2).gd']);
  assert.equal(root.querySelector('.wb-code mark')?.textContent,'second');
});

test('abbreviated build links require a verified leaf and reauthorize the full path', async () => {
  const calls:string[] = [];
  await visitChatDestination({path:'Artifacts/build/game.exe'},'C:\\Repos',{
    current:()=>true,t:it=>it,
    open:async path=>{
      calls.push(path);
      if (path==='Artifacts/build/game.exe') throw new ApiError('Missing',404,'chat_file_missing');
    },
    find:async query=>{
      assert.equal(query,'Artifacts/build/game.exe');
      return {rootPath:'C:\\Repos',truncated:true,entries:[
        {kind:'directory',path:'C:\\Repos\\Other\\Artifacts',name:'Artifacts'},
        {kind:'file',path:'C:\\Repos\\Game\\Artifacts\\build\\game.exe',name:'game.exe'},
        {kind:'directory',path:'C:\\Repos\\Denied\\Artifacts',name:'Artifacts',restriction:'protected'},
      ]};
    },
    choose:async()=>assert.fail('Only one visible candidate'),
  });
  assert.deepEqual(calls,['Artifacts/build/game.exe','Game/Artifacts/build/game.exe']);
});

test('Windows links with doubled separators stay inside the selected drive and keep their line',()=>{
  const root=String.raw`C:\Users\Work\Repos`;
  assert.deepEqual(fileReference(String.raw`C:\\Users\\Work\\Repos\\game\\city.gd:22`,root,'code'),{path:'game/city.gd',line:22,exact:true});
  assert.deepEqual(fileReference(String.raw`Artifacts\\build\\Game.exe`,root,'code'),{path:'Artifacts/build/Game.exe'});
  for(const raw of [String.raw`\\host\\game\\x.exe`,String.raw`D:\\team\\x.exe`,String.raw`path\\..\\x.exe`])
    assert.equal(fileReference(raw,root,'code'),undefined);
});

test('a generated filename introduced by a folder can find the verified output under a project root',async()=>{
  const opened:string[]=[];
  await visitChatDestination({path:'game.exe',suggestedPath:'Artifacts/build/game.exe'},'/work',{
    current:()=>true,t:it=>it,
    open:async path=>{
      if(!path.startsWith('App/'))throw new ApiError('Missing',404,'PATH_NOT_FOUND');
      opened.push(path);
    },
    find:async query=>{
      assert.equal(query,'Artifacts/build/game.exe');
      return {rootPath:'/work',truncated:false,entries:[{kind:'file',name:'game.exe',path:'/work/App/'+query}]};
    },
    choose:async()=>assert.fail('Only one file'),
  });
  assert.deepEqual(opened,['App/Artifacts/build/game.exe']);
});
