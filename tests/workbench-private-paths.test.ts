import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { executeLocal } from '../src/execution/local.ts';
import type { ExecutionTarget } from '../src/execution/types.ts';
import { Workspace } from '../src/execution/workspace.ts';

test('home explorer excludes native client state and cannot attest or read it as a project',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'yed1z-private-explorer-'));t.after(()=>rm(root,{recursive:true,force:true}));
  for(const name of ['project','.copilot','.antigravity-ide-server']) {await mkdir(path.join(root,name));await writeFile(path.join(root,name,'state.txt'),'fixture-private-marker');}
  const target:ExecutionTarget={id:'home',nodeId:'local',kind:'local',workspaceRoot:root,commands:[]};
  const request={target,workspace:'.',signal:AbortSignal.timeout(5000),approve:async()=>false};
  const tree=await executeLocal({...request,operation:{kind:'browse-directory'}});
  assert.deepEqual((tree.data as {entries:Array<{name:string}>}).entries.map(item=>item.name),['project']);
  for(const directory of ['.copilot','.antigravity-ide-server']) {
    await assert.rejects(executeLocal({...request,operation:{kind:'attest-workspace',path:directory}}),{code:'PROTECTED_PATH'});
    await assert.rejects(executeLocal({...request,operation:{kind:'inspect-file',path:directory+'/state.txt'}}),{code:'PROTECTED_PATH'});
  }
});

test('legacy gateway keys and their backups stay outside the shared workbench and project tools',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'yed1z-shared-explorer-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const retired=['api_keys.json','api_keys.json.bak-20261029'];
  for(const name of [...retired,'api_keys.json.example']) await writeFile(path.join(root,name),'fixture');
  const target:ExecutionTarget={id:'shared',nodeId:'local',kind:'local',workspaceRoot:root,commands:[]};
  const signal=AbortSignal.timeout(5000), workspace=new Workspace(root,signal);
  const request={target,workspace:'.',signal,approve:async()=>false};
  const tree=await executeLocal({...request,operation:{kind:'browse-directory'}});
  assert.deepEqual((tree.data as {entries:Array<{name:string}>}).entries.map(item=>item.name),['api_keys.json.example']);
  for(const name of retired) {
    await assert.rejects(executeLocal({...request,operation:{kind:'inspect-file',path:name}}),{code:'PROTECTED_PATH'});
    await assert.rejects(workspace.read(name),/protected credentials/);
  }
  assert.equal(await workspace.read('api_keys.json.example'),'fixture');
});
