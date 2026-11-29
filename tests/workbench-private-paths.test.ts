import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { executeLocal } from '../src/execution/local.ts';
import type { ExecutionTarget } from '../src/execution/types.ts';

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
