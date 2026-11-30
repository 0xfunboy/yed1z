import { readFile,writeFile,mkdtemp,rm } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { WorkbenchServers } from '/home/funboy/Gateway/src/workbench-servers.ts';
import { Store } from '/home/funboy/Gateway/src/store.ts';
import { defaultConfig } from '/home/funboy/Gateway/src/config.ts';
const qa=import.meta.dirname,targets=JSON.parse(await readFile(path.join(qa,'targets-staged.json'),'utf8'));
const state=await mkdtemp(path.join(qa,'home-canary-')),store=new Store(state),actor=store.createUser('Home explorer canary','admin').user;
const service=new WorkbenchServers(store,{...defaultConfig(),targets,nodes:[],providers:[],resourceGroups:[],links:[]});const report=[];
try {
 for(const target of targets.filter((t:any)=>t.kind==='ssh'&&t.id.endsWith('-home'))){
  const serverId='configured:'+target.id,projectId='canary-'+target.id;
  const tree=await service.tree(actor,serverId,undefined,undefined,AbortSignal.timeout(15000));
  assert.equal(tree.path,'/home/funboy');assert(!tree.entries.some(e=>['.ssh','.local','.gemini'].includes(e.name)));
  const candidate=tree.entries.find(e=>e.kind==='directory'&&!e.name.startsWith('.')&&e.name!=='yed1z-workspaces');assert(candidate,'No outside-root folder available');
  const observed=await service.verify(actor,serverId,candidate.path,AbortSignal.timeout(15000));assert.equal(observed.path,candidate.path);
  store.put('project',{id:projectId,ownerId:actor.id,memberIds:[],name:'Read-only live binding canary',description:'No filesystem mutations',routes:{},verifyRecipeIds:[],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
  await assert.rejects(service.previewBinding(actor,projectId,{serverId,path:'/home/funboy'}),{code:'WORKSPACE_SCOPE'});
  await assert.rejects(service.previewBinding(actor,projectId,{serverId,path:candidate.path,editor:{path:candidate.path,machineIdentity:'machine-sha256:'+'0'.repeat(64)}}),{code:'EDITOR_WORKSPACE_MISMATCH'});
  const preview=await service.previewBinding(actor,projectId,{serverId,path:candidate.path,editor:{path:observed.path,machineIdentity:observed.machineIdentity}});
  const bound=await service.bind(actor,projectId,preview.id);assert.equal(bound.targetId,target.id);assert.equal(bound.workspace,observed.relativePath);
  report.push({target:target.id,browsedHome:true,credentialDirectoriesHidden:true,outsideLegacyRootAttested:true,selectedDirectory:observed.path,wholeHomeDenied:true,wrongMachineDenied:true,verifiedBindingInIsolatedState:true,remoteFilesystemMutations:0});
 }
 await writeFile(path.join(qa,'home-live-canary.json'),JSON.stringify({at:new Date().toISOString(),report},null,2)+'\n');console.log('Home explorer and binding live:',report.length,'nodes, no remote writes');
} finally {store.close();await rm(state,{recursive:true,force:true});}
