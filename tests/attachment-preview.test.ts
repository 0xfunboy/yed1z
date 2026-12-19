import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureApi, setup } from './fixtures/control-room.ts';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Uyy0oUAAAAASUVORK5CYII=';
const preview = '.attachment-preview-dialog[open]';
const open = '#attachments-preview .attachment-open';

for (const native of [false,true]) test((native?'VS Code':'Web')+' opens library, draft, sent and edit attachments independently of removing or submitting',async t=>{
  const api = new FixtureApi();
  api.native = native;
  api.state.workbenchFeatures = {messageEditing:true};
  const [user,reply] = api.state.conversations[0]!.messages;
  user!.attachmentIds = reply!.attachmentIds = ['doc1'];
  const {root,click,flush,dom,buttonText} = await setup(t,api);
  const close = async()=>{
    await flush();
    assert.match(root.querySelector(preview+' .attachment-preview-content .message-body')!.textContent!,/^Metodo.*Usare le verifiche/s);
    click(preview+' button[aria-label="Chiudi"]');
    assert.equal(root.querySelector(preview),null);
  };
  click('#attach-file');
  click('.attachment-library-row .attachment-open');
  await close();
  assert.equal(root.querySelector(open),null);
  buttonText('Metodo.md',root.querySelector('dialog')!).click();
  const opener = root.querySelector<HTMLButtonElement>(open)!;
  assert.equal(opener.getAttribute('aria-label'),'Apri Metodo.md');
  opener.focus();
  opener.click();
  await close();
  assert.equal(dom.window.document.activeElement,opener);
  for (const role of ['user','assistant']) {
    click('.'+role+' .message-attachments .attachment-open');
    await close();
  }
  click('.chat-message-edit');
  click('.rewrite-attachments .attachment-open');
  await close();
  assert.equal(root.querySelector('.rewrite-attachments .attachment-open')?.textContent,'Metodo.md');
  click('.rewrite-remove');
  assert.equal(root.querySelector('.rewrite-attachments .attachment-open'),null);
  root.querySelector<HTMLDialogElement>('.message-rewrite-dialog')!.close();
  assert.equal(root.querySelector(open)?.textContent,'Metodo.md');
  click('#attachments-preview .attachment-remove');
  assert.equal(root.querySelector(open),null);
  assert.deepEqual(api.downloads,[]);
});

class PreviewApi extends FixtureApi {
  invalid = false;
  suspended?:Promise<void>;
  override async request<T>(method:string,path:string,body?:unknown):Promise<T> {
    if (!path.startsWith('/api/artifacts/doc1')) return super.request<T>(method,path,body);
    this.calls.push({method,path});
    const file = this.state.artifacts[0]!;
    await this.suspended;
    if (path.endsWith('/text')) return this.invalid ? {...file,content:'BASE64'} as T :
      {...file,representation:'extracted',content:'<script>original</script>'} as T;
    return {...file,content:png,id:this.invalid?'other':file.id} as T;
  }
}

for (const [name,mime] of [['doc.pdf','application/pdf'],['doc.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document']] as const)
test(name+' uses authorized extracted text, refuses legacy base64 and downloads the unchanged original',async t=>{
  const api = new PreviewApi();
  Object.assign(api.state.artifacts[0]!,{name,mime,textAvailability:'extracted',encoding:'base64'});
  api.invalid = true;
  const {click,buttonText,root,flush} = await setup(t,api);
  click('#attach-file'); buttonText(name,root.querySelector('dialog')!).click();
  click(open); await flush();
  const dialog=root.querySelector(preview)!;
  assert.doesNotMatch(dialog.textContent!,/BASE64/);
  api.invalid = false;
  buttonText('Riprova',dialog).click(); await flush();
  assert.equal(dialog.querySelector('pre')?.textContent,'<script>original</script>');
  assert.equal(dialog.querySelector('script'),null);
  assert.equal(api.calls.filter(c=>c.method==='GET' && c.path==='/api/artifacts/doc1/text').length,2);
  click(preview+' .attachment-download');
  await flush();
  assert.deepEqual(api.downloads,[['/api/artifacts/doc1/download',name]]);
});

test('image preview loads on demand, rejects a different file and disappears on lost access',async t=>{
  const api = new PreviewApi();
  Object.assign(api.state.artifacts[0]!,{name:'photo.png',mime:'image/png',bytes:Buffer.from(png,'base64').length,encoding:'base64'});
  const {root,click,buttonText,flush,app} = await setup(t,api);
  click('#attach-file'); buttonText('photo.png',root.querySelector('dialog')!).click();
  assert(!api.calls.some(c=>c.path==='/api/artifacts/doc1'));
  api.invalid = true;
  click(open); await flush();
  assert.equal(root.querySelector(preview+' img'),null);
  api.invalid = false;
  buttonText('Riprova',root.querySelector(preview)!).click(); await flush();
  assert.equal(root.querySelector('.message-image-dialog img')?.getAttribute('src'),'data:image/png;base64,'+png);
  api.state.artifacts = [];
  await app.refresh(); await flush();
  assert.equal(root.querySelector(preview),null);
});

test('closing a pending preview does not reopen it or expose a late reply',async t=>{
  const api = new PreviewApi();
  let resolve!:()=>void;
  api.suspended = new Promise<void>(done=>{resolve=done;});
  const {root,click,buttonText,flush} = await setup(t,api);
  click('#attach-file'); buttonText('Metodo.md',root.querySelector('dialog')!).click();
  click(open);
  const dialog = root.querySelector<HTMLDialogElement>(preview)!;
  dialog.close();
  resolve(); await flush();
  assert.equal(root.querySelector(preview),null);
  assert.doesNotMatch(dialog.textContent!,/iVBOR/);
});
