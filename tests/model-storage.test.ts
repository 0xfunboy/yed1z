import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.ts';
import type { ExecutionTarget } from '../src/execution/types.ts';
import { modelStoragePrompt, sharedModelRoot, storageAction } from '../src/orchestration/model-storage.ts';

const root = '/home/operator/MODELS';
const config = {modelRoots:{accelerator:root}};
const target: ExecutionTarget = {id:'cuda-node-home',nodeId:'accelerator',kind:'ssh',workspaceRoot:'/home/operator',commands:[]};
const download = {name:'download_file',description:'download',parameters:{properties:{}}};

test('operator model storage configuration requires a known execution node and an unambiguous absolute directory', async t=>{
    const directory = await mkdtemp(path.join(tmpdir(),'yed1z-model-roots-'));
    t.after(()=>rm(directory,{recursive:true,force:true}));
    const file = path.join(directory,'config.json');
    await writeFile(file,JSON.stringify(config));
    assert.deepEqual(loadConfig(file).modelRoots,config.modelRoots);
    const layout = {path:root,examples:['DEEPSEEK-V4.1-FLASH/IQ2_XXS','DEEPSEEK-V4.1-FLASH/PACK-MAYA']};
    await writeFile(file,JSON.stringify({modelRoots:{accelerator:layout}}));
    const configured = loadConfig(file);
    assert.equal(sharedModelRoot(configured,target),root);
    const prompt = modelStoragePrompt(configured,target,'INFERENCE/model',[download])!;
    for (const value of layout.examples) assert.ok(prompt.includes(value));
    for (const bad of ['../other','/absolute','.ssh','family\\variant','family//variant','family/control.sqlite']) {
        await writeFile(file,JSON.stringify({modelRoots:{accelerator:{path:root,examples:[bad]}}}));
        assert.throws(()=>loadConfig(file),/archivio modelli/i);
    }
    for (const invalid of ['MODELS','/','/home/../models','/home/.ssh','/home//models','/home/models/','/home/model\ns','/home/models\\foo','/home/credentials']) {
        await writeFile(file,JSON.stringify({modelRoots:{accelerator:invalid}}));
        assert.throws(()=>loadConfig(file),/archivio modelli/i);
    }
    await writeFile(file,JSON.stringify({modelRoots:{unknown:root}}));
    assert.throws(()=>loadConfig(file),/archivio modelli/i);
});

test('model storage follows execution node aliases, never an editor name or another machine', ()=>{
    assert.equal(sharedModelRoot(config,target),root);
    assert.equal(sharedModelRoot(config,{...target,id:'cuda-node',workspaceRoot:'/srv/engine'}),root);
    assert.equal(sharedModelRoot({},target),undefined);
    assert.equal(sharedModelRoot(config,undefined),undefined);
    assert.equal(sharedModelRoot(config,{...target,nodeId:'strix01'}),undefined);
    assert.equal(sharedModelRoot(config,{...target,kind:'editor',editorHost:'accelerator'}),undefined);
});

test('the prompt advertises only the model destinations offered in this turn', ()=>{
    const prompt = (folder:string) => modelStoragePrompt(config,target,folder,[download])!;
    const unavailable = prompt('INFERENCE/DS41F1214');
    assert.ok(unavailable.includes(root));
    assert.match(unavailable,/select an authorized model folder/);
    assert.doesNotMatch(unavailable,/destination="models"/);
    assert.match(prompt('MODELS-old'),/select an authorized model folder/);
    assert.match(prompt('MODELS/Maya'),/already in the model store/);
    assert.match(prompt('.'),/paths under "MODELS"/);
    const offered = {...download,parameters:{properties:{destination:{enum:['workspace','models']}}}};
    assert.match(modelStoragePrompt(config,target,'INFERENCE/DS41F1214',[offered])!,/destination="models".*relative to modelRoot/);
    assert.match(modelStoragePrompt(config,target,'MODELS',[])!,/unavailable here/);
});

test('storage actions pin model paths, recheck directory identity and reject invalid recovery intents', async ()=>{
    const ssh = {...target,workspaceDownloadHosts:['huggingface.co']};
    const model = {workspace:'MODELS',root,verify:async()=>identity};
    const workspace = 'INFERENCE/engine';
    const args = {path:'Family/weights.gguf',url:'https://huggingface.co/model/weights.gguf',destination:'models'};
    let identity = 'first';
    const plan = (input:Record<string,unknown>,name='download_file') =>
        storageAction(ssh,workspace,{arguments:JSON.stringify(input),name,id:'call'},input,model);
    const action = await plan(args);
    assert.ok(action?.verify);
    assert.equal(action.resource.path,root+'/'+args.path);
    assert.equal(action.workspace,'MODELS');
    assert.equal(action.download?.workspace,action.workspace);
    assert.deepEqual(JSON.parse(action.call.arguments),{path:args.path,url:args.url});
    const actor = {id:'owner'} as import('../src/contracts.ts').User;
    await action.verify(actor,AbortSignal.timeout(1000));
    identity = 'second';
    await assert.rejects(action.verify(actor,AbortSignal.timeout(1000)),/sostituita/);
    const create = await plan({path:'Family',destination:'models'},'create_directory');
    assert.ok(create?.verify);
    assert.equal(create.resource.path,root+'/Family');
    assert.equal(create.download,undefined);
    assert.deepEqual(JSON.parse(create.call.arguments),{path:'Family'});
    const selected = await plan({...args,destination:'workspace'});
    assert.equal(selected?.workspace,workspace);
    assert.equal(selected?.resource.path,'/home/operator/INFERENCE/engine/'+args.path);
    await assert.rejects(storageAction(ssh,workspace,action.call,args,undefined),/non autorizzata/);
    for (const invalid of ['../weights','/absolute','model/../other','folder\\file','family/.ssh','secrets.json','a//b']) {
        await assert.rejects(plan({...args,path:invalid}));
        await assert.rejects(plan({path:invalid,destination:'models'},'create_directory'));
    }
    for (const url of [args.url+'?token=redacted','https://user:pass@huggingface.co/model','https://example.com/weights.gguf'])
        await assert.rejects(plan({...args,url}));
});
