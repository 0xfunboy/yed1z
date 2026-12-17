import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureApi, setup } from './fixtures/control-room.ts';
import { ApiError } from '../web/api.ts';
import { visitChatDestination } from '../web/workbench/chat-destination.ts';

test('a folder link can skip a homonymous regular file but never an inaccessible directory', async () => {
  const opened:string[] = [];
  let lookups=0;
  const rootPath='/work';
  const visit = (status:number) => visitChatDestination({path:'reports',directory:true},rootPath,{
    current:()=>true,t:it=>it,
    open:async path=>{
      opened.push(path);
      if (path==='reports') throw new ApiError('Not a directory',status,'DIRECTORY');
    },
    find:async () => {
      lookups++;
      return {rootPath,entries:[
        {name:'reports',kind:'file',path:'/work/reports'},
        {name:'reports',kind:'directory',path:'/work/game/reports'},
      ],truncated:false};
    },
    choose:async()=>assert.fail('Only one directory'),
  });
  await visit(400);
  assert.deepEqual(opened,['reports','game/reports']);
  await assert.rejects(visit(403),/Not a directory/);
  assert.equal(lookups,1);
});

test('a chat link reveals a newly created file even if an old Explorer page arrives last', async t => {
  const api = new FixtureApi();
  api.state.conversations[0]!.messages[1]!.text = 'Apri `scenes/city.gd:2`.';
  const base = api.request.bind(api);
  const old = Promise.withResolvers<unknown>();
  const rootPath = '/opt/project';
  const folder = {name:'scenes',path:rootPath+'/scenes',kind:'directory'};
  const file = {name:'city.gd',path:folder.path+'/city.gd',kind:'file'};
  let rootReads=0;
  api.request = async <T>(method:string,path:string,body?:unknown) => {
    const url = new URL(path,'http://fixture');
    if (url.pathname.endsWith('/file')) {
      assert.equal(url.searchParams.get('path'),'scenes/city.gd');
      return {path:file.path,content:'extends Node\n# City',bytes:19,sha256:'f'.repeat(64)} as T;
    }
    if (url.pathname.endsWith('/files')) {
      if (url.searchParams.get('path')==='scenes') return {rootPath,path:folder.path,entries:[file]} as T;
      if (++rootReads===1) return await old.promise as T;
      return {rootPath,path:rootPath,entries:[folder]} as T;
    }
    return base<T>(method,path,body);
  };
  const {root,click,flush,buttonText} = await setup(t,api);
  click('#wb-activitybar [data-activity="explorer"]');
  await flush();
  assert.equal(rootReads,1);
  click('#wb-activitybar [data-activity="conversations"]');
  buttonText('scenes/city.gd:2').click();
  await flush();
  old.resolve({rootPath,path:rootPath,entries:[]});
  await flush();
  assert.equal(root.querySelector('.wb-code mark')?.textContent,'# City');
  assert.equal(root.querySelector('.wb-file-tree [aria-selected=true]')?.getAttribute('data-path'),file.path);
  assert.equal(rootReads,2);
});
