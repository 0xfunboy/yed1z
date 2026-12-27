import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, createNativeApi } from '../web/api.ts';
import { isExplorerUpload } from '../web/transport-limits.ts';
import { droppedFiles, hasDraggedFiles } from '../web/workbench/file-drop.ts';
import { MAX_EXPLORER_UPLOAD_BYTES } from '../src/shared/explorer-upload.ts';
import { FixtureApi, setup, JSDOM } from './fixtures/control-room.ts';

const explorer = '#wb-activitybar [data-activity="explorer"]';
const folder = '/opt/project';
const sub = folder+'/assets';
const picker = '.wb-folder-header input[type=file]';

class UploadApi extends FixtureApi {
  uploads: Array<{parent:string;name:string;content:string}> = [];
  browseOnly = false;
  conflict = false;
  override async request<T>(method: string, path: string, body?: any): Promise<T> {
    const url = new URL(path,'https://fixture.test');
    if (url.pathname === '/api/projects/p1/files') {
      const current = url.searchParams.get('path') ? sub : folder;
      return {rootPath:folder,path:current,browseOnly:this.browseOnly,entries:[
        ...(current === folder ? [
          {kind:'directory',name:'assets',path:sub},
          {kind:'directory',name:'locked',path:folder+'/locked',browseOnly:true},
          {kind:'directory',name:'link',path:folder+'/link',restriction:'symlink'},
        ] : []),
        ...this.uploads.filter(file=>file.parent===current).map(file=>({name:file.name,path:current+'/'+file.name,kind:'file'})),
      ]} as T;
    }
    if (path === '/api/projects/p1/files/upload') {
      assert.equal(method,'POST');
      if (this.conflict) throw new ApiError('Duplicate',409,'FILE_EXISTS');
      this.uploads.push(body);
      return {path:body.parent+'/'+body.name,bytes:Buffer.from(body.content,'base64').length,sha256:'c'.repeat(64)} as T;
    }
    return super.request<T>(method,path,body);
  }
}

function drag(element: HTMLElement, files: File[], type = 'drop') {
  const dataTransfer = {types:['Files'],files,dropEffect:'none'};
  assert.ok(dispatchTransfer(element,type,dataTransfer));
  return dataTransfer.dropEffect;
}

function dispatchTransfer(element: Element, type: string, dataTransfer: object) {
  const event = new element.ownerDocument.defaultView!.Event(type,{bubbles:true,cancelable:true});
  Object.defineProperty(event,'dataTransfer',{value:dataTransfer});
  element.dispatchEvent(event);
  return event.defaultPrevented;
}

function pauseUpload(api: UploadApi, name: string) {
  const base = api.request.bind(api);
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  api.request = async <T>(method: string,path: string,body?: any) => {
    if (path.endsWith('/upload') && body.name === name) await wait;
    return base<T>(method,path,body);
  };
  return release;
}

// FileReader and the subsequent directory refresh finish independently of
// the initial render. Wait for the observable result even on a busy test host.
async function uploaded(f: Awaited<ReturnType<typeof setup>>, visible: () => boolean) {
  const deadline = Date.now() + 4000;
  while (!visible() && Date.now() < deadline) await f.flush();
  assert.ok(visible(), 'Explorer did not finish updating after the upload');
}

test('Explorer picker writes one binary file to the selected directory and refreshes the listing',async t=>{
  const api = new UploadApi();
  const f = await setup(t,api);
  f.setLanguage('en');
  f.click(explorer); await f.flush();
  f.click('.wb-folder-tile[data-path="'+sub+'"]'); await f.flush();
  const input = f.root.querySelector(picker)!;
  assert.equal(input.multiple,false);
  let picked = false;
  input.onclick = () => { picked = true; };
  f.click('.wb-upload[aria-label="Upload file"]');
  assert.ok(picked);
  Object.defineProperty(input,'files',{value:[new f.dom.window.File([new Uint8Array([0,255,42])],'image.bin')]});
  input.dispatchEvent(new f.dom.window.Event('change'));
  await uploaded(f, () => !!f.root.querySelector('.wb-folder-tile[data-path="'+sub+'/image.bin"]'));
  assert.deepEqual(api.uploads,[{parent:sub,name:'image.bin',content:'AP8q'}]);
  assert.ok(f.root.querySelector('.wb-folder-tile[data-path="'+sub+'/image.bin"]'));
  assert.match(f.root.querySelector('#toasts')!.textContent!,/File uploaded/);
});

test('Explorer drops target the current directory, a grid folder or a sidebar folder and preserve empty files',async t=>{
  const api = new UploadApi(), f = await setup(t,api);
  f.click(explorer); await f.flush();
  const file = (name:string) => new f.dom.window.File([],name);
  const target = f.root.querySelector('.wb-folder-tile[data-path="'+sub+'"]')!;
  assert.equal(drag(target,[], 'dragover'),'copy');
  assert.ok(target.classList.contains('wb-drop-target'));
  drag(target,[file('one'),file('two')]);
  await uploaded(f, () => !!f.root.querySelector('.wb-tree-row[data-path="'+sub+'/two"]'));
  assert.ok(f.root.querySelector('.wb-tree-row[data-path="'+sub+'/two"]'));
  drag(f.root.querySelector('.wb-tree-row[data-path="'+sub+'"] span')!,[file('three')]);
  await uploaded(f, () => api.uploads.length === 3 && !f.root.querySelector('.wb-upload')!.disabled);
  drag(f.root.querySelector('.wb-folder-content')!,[file('four')]);
  await uploaded(f, () => !!f.root.querySelector('.wb-folder-tile[data-path="'+folder+'/four"]'));
  assert.deepEqual(api.uploads,[
    {parent:sub,name:'one',content:''},{parent:sub,name:'two',content:''},
    {parent:sub,name:'three',content:''},{parent:folder,name:'four',content:''},
  ]);
  assert.match(f.root.querySelector('#toasts')!.textContent!,/File caricati 2\/2/);
});

test('Explorer prevents writes to restricted locations, stale selections, search results and oversized files',async t=>{
  const api = new UploadApi(), f = await setup(t,api);
  f.click(explorer); await f.flush();
  const file = new f.dom.window.File(['text'],'notes.txt');
  for (const name of ['locked','link']) {
    assert.equal(drag(f.root.querySelector('.wb-folder-tile[data-path="'+folder+'/'+name+'"]')!,[file]),'none');
  }
  drag(f.root.querySelector('.wb-folder-content')!,[new f.dom.window.File([new Uint8Array(MAX_EXPLORER_UPLOAD_BYTES+1)],'big')]);
  assert.match(f.root.querySelector('#toasts')!.textContent!,/5 MiB/);
  const input = f.root.querySelector(picker)!;
  f.click('.wb-upload');
  f.click('.wb-folder-tile[data-path="'+sub+'"]'); await f.flush();
  Object.defineProperty(input,'files',{value:[file]});
  input.dispatchEvent(new f.dom.window.Event('change'));
  const search = f.root.querySelector('.wb-folder-search')!;
  search.value = 'test';
  search.dispatchEvent(new f.dom.window.Event('input'));
  assert.equal(drag(f.root.querySelector('.wb-folder-content')!,[file]),'none');
  api.browseOnly = true;
  f.click('.wb-folder-header [aria-label="Aggiorna cartella"]');
  await f.flush();
  assert.equal(f.root.querySelector('.wb-upload')?.hidden,true);
  assert.equal(drag(f.root.querySelector('.wb-folder-content')!,[file]),'none');
  await f.flush();
  assert.deepEqual(api.uploads,[]);
});

test('Explorer explains conflicts and never retries or overwrites',async t=>{
  const api = new UploadApi(), f = await setup(t,api);
  api.conflict = true;
  f.click(explorer); await f.flush();
  drag(f.root.querySelector('.wb-folder-content')!,[new f.dom.window.File(['x'],'old.txt')]);
  await uploaded(f, () => !!f.root.querySelector('#toasts .error'));
  assert.match(f.root.querySelector('#toasts .error')!.textContent!,/old\.txt.*esiste già/);
  assert.deepEqual(api.uploads,[]);
});

test('only Explorer upload routes qualify for the larger JSON body in the native client',()=>{
  for (const route of ['/api/workbench/servers/configured%3Anear/upload','/api/workbench/servers/ssh_1/upload','/api/projects/p1/files/upload']) {
    assert.ok(isExplorerUpload('POST',route));
    assert.ok(!isExplorerUpload('PATCH',route));
    assert.ok(!isExplorerUpload('POST',route+'?path=x'));
    assert.ok(!isExplorerUpload('POST',route+'/file'));
  }
  assert.ok(!isExplorerUpload('POST','/api/workbench/servers/x%2Fy/upload'));
});

test('the editor client sends desktop uploads through the scoped file bridge',async t=>{
  const dom = new JSDOM();
  let payload:any;
  const api = createNativeApi(dom.window,{postMessage(message){ payload = message; }});
  t.after(()=>{ api.dispose?.(); dom.window.close(); });
  const target = {userId:'u1',choiceId:'choice',path:'C:\\project'};
  const result = api.desktopUpload!(target,'assets','icon.bin','AA==');
  assert.deepEqual(payload,{type:'desktopFiles',target,action:'upload',relativePath:'assets',name:'icon.bin',content:'AA==',id:'ui-1'});
  const data = {path:'C:\\project\\assets\\icon.bin',bytes:1,sha256:'d'.repeat(64)};
  dom.window.dispatchEvent(new dom.window.MessageEvent('message',{data:{type:'api.result',id:payload.id,ok:true,data}}));
  assert.deepEqual(await result,data);
});

test('Explorer continues past a duplicate but stops when a write cannot be confirmed',async t=>{
  const api = new UploadApi(), f = await setup(t,api);
  const base = api.request.bind(api);
  const attempts:string[] = [];
  api.request = async <T>(method:string,path:string,body?:any)=>{
    if (path.endsWith('/upload')) {
      attempts.push(body.name);
      if (body.name==='duplicate') throw new ApiError('Duplicate',409,'FILE_EXISTS');
      if (body.name==='uncertain') throw new ApiError('Unknown outcome',409,'UPLOAD_UNCERTAIN');
    }
    return base<T>(method,path,body);
  };
  f.click(explorer); await f.flush();
  drag(f.root.querySelector('.wb-folder-content')!,['duplicate','new','uncertain','later'].map(name=>new f.dom.window.File([],name)));
  await uploaded(f, () => !!f.root.querySelector('.wb-folder-tile[data-path="'+folder+'/new"]'));
  assert.deepEqual(attempts,['duplicate','new','uncertain']);
  assert.match(f.root.querySelector('#toasts .error')!.textContent!,/1\/4.*uncertain.*non confermato/);
  assert.ok(f.root.querySelector('.wb-folder-tile[data-path="'+folder+'/new"]'));
});

test('Explorer accepts item-only drops before nested controls consume the event and keeps other drags local',async t=>{
  const api = new UploadApi(), f = await setup(t,api);
  f.click(explorer); await f.flush();
  const tile = f.root.querySelector('.wb-folder-tile[data-path="'+sub+'"] span')!;
  const file = new f.dom.window.File(['hello'],'a.txt');
  const data = {types:[],files:[],items:[{kind:'file',getAsFile:()=>file}],dropEffect:'none'};
  tile.addEventListener('drop',(event:Event)=>event.stopPropagation());
  assert.equal(dispatchTransfer(tile,'dragenter',data),true);
  assert.equal(data.dropEffect,'copy');
  assert.equal(f.root.querySelector('.wb-drop-hint')?.textContent,'Rilascia in '+sub);
  dispatchTransfer(tile,'dragleave',{});
  assert.equal(f.root.querySelector('.wb-drop-hint'),null);
  assert.equal(dispatchTransfer(tile,'dragover',{types:['text/plain']}),false);
  assert.equal(dispatchTransfer(f.root.querySelector('#wb-activitybar')!,'drop',data),false);
  assert.equal(dispatchTransfer(tile,'drop',data),true);
  await uploaded(f,()=>!!f.root.querySelector('.wb-tree-row[data-path="'+sub+'/a.txt"]'));
  assert.deepEqual(api.uploads,[{parent:sub,name:'a.txt',content:'aGVsbG8='}]);
});

test('Explorer drops on a nested tree file write to its branch even when viewing the root',async t=>{
  const api = new UploadApi(), f = await setup(t,api);
  f.click(explorer); await f.flush();
  const file = (name:string) => new f.dom.window.File([],name);
  drag(f.root.querySelector('.wb-folder-tile[data-path="'+sub+'"]')!,[file('first')]);
  const selector = '.wb-tree-row[data-path="'+sub+'/first"] span';
  await uploaded(f,()=>!!f.root.querySelector(selector));
  assert.ok(f.root.querySelector('.wb-folder-tile[data-path="'+sub+'"]'));
  const target = f.root.querySelector(selector)!;
  assert.equal(drag(target,[], 'dragover'),'copy');
  assert.equal(f.root.querySelector('.wb-drop-hint')?.textContent,'Rilascia in '+sub);
  drag(target,[file('second')]);
  await uploaded(f,()=>!!f.root.querySelector('.wb-tree-row[data-path="'+sub+'/second"]'));
  assert.equal(api.uploads[1].parent,sub);
  assert.equal(f.root.querySelector('.wb-drop-hint'),null);
});

test('Explorer refuses mixed folder drops and unreadable items without uploading a partial batch',async t=>{
  const api = new UploadApi(), f = await setup(t,api);
  f.click(explorer); await f.flush();
  const target = f.root.querySelector('.wb-folder-content')!;
  const file = new f.dom.window.File([], 'file.txt');
  const item = {kind:'file',getAsFile:()=>file};
  for (const other of [
    {kind:'file',webkitGetAsEntry:()=>({isDirectory:true})},
    {kind:'file',getAsFile:()=>null},
  ]) {
    assert.ok(dispatchTransfer(target,'drop',{files:[file],items:[item,other]}));
  }
  await f.flush();
  assert.match(f.root.querySelector('#toasts')!.textContent!,/senza cartelle/);
  assert.deepEqual(api.uploads,[]);
  assert.equal(f.root.querySelector('.wb-upload-progress'),null);
});

test('native drop helpers also run standalone and never merge duplicate file sources',()=>{
  const check = Function('return ('+hasDraggedFiles.toString()+')')();
  const parse = Function('return ('+droppedFiles.toString()+')')();
  const file = new File([], 'empty.txt');
  const item = {kind:'file',getAsFile:()=>file};
  assert.ok(check({types:['application/x-moz-file']}));
  assert.ok(check({files:[file]}));
  assert.ok(check({items:[item]}));
  assert.ok(!check({types:['text/uri-list']}));
  assert.deepEqual(parse({files:[file],items:[item]}),[file]);
  assert.deepEqual(parse({files:[],items:[item]}),[file]);
  assert.equal(parse({files:[{webkitRelativePath:'dir/nested'}]}),undefined);
});

test('picker progress shows the file and destination until its receipt arrives',async t=>{
  const api = new UploadApi(), f = await setup(t,api);
  const release = pauseUpload(api,'single.txt');
  f.setLanguage('en');
  f.click(explorer); await f.flush();
  f.click('.wb-upload');
  const input = f.root.querySelector(picker)!;
  Object.defineProperty(input,'files',{value:[new f.dom.window.File(['123'],'single.txt')]});
  input.dispatchEvent(new f.dom.window.Event('change'));
  const box = f.root.querySelector('.wb-upload-progress[role="status"]')!;
  assert.match(box.textContent!,/Reading file.*single\.txt/);
  await uploaded(f,()=>box.textContent!.includes('awaiting confirmation'));
  assert.ok(box.textContent!.includes(folder));
  assert.equal(box.querySelector('progress')!.hasAttribute('value'),false);
  assert.equal(f.root.querySelector('.wb-upload')!.disabled,true);
  assert.equal(drag(f.root.querySelector('.wb-folder-content')!,[new f.dom.window.File([],'extra')]),'none');
  assert.deepEqual(api.uploads,[]);
  release();
  await uploaded(f,()=>!!f.root.querySelector('.wb-folder-tile[data-path="'+folder+'/single.txt"]'));
  assert.equal(f.root.querySelector('.wb-upload-progress'),null);
  assert.equal(f.root.querySelector('.wb-upload')!.disabled,false);
  assert.equal(api.uploads.length,1);
});

test('sidebar batch progress counts confirmed files and announces the active transfer',async t=>{
  const api = new UploadApi(), f = await setup(t,api);
  const release = pauseUpload(api,'two');
  f.click(explorer); await f.flush();
  drag(f.root.querySelector('.wb-tree-row[data-path="'+sub+'"]')!,['one','two','three'].map(name=>new f.dom.window.File([],name)));
  const box = f.root.querySelector('.wb-explorer-list .wb-upload-progress')!;
  const bar = box.querySelector('progress')!;
  assert.equal(bar.max,3);
  assert.equal(bar.value,0);
  await uploaded(f,()=>box.textContent!.includes('two') && box.textContent!.includes('in attesa di conferma'));
  assert.match(box.textContent!,/2\/3/);
  assert.equal(bar.value,1);
  assert.equal(bar.getAttribute('aria-valuetext'),'Confermati 1/3');
  release();
  await uploaded(f,()=>!!f.root.querySelector('.wb-tree-row[data-path="'+sub+'/three"]'));
  assert.equal(f.root.querySelector('.wb-upload-progress'),null);
  assert.match(f.root.querySelector('#toasts')!.textContent!,/File caricati 3\/3/);
});
