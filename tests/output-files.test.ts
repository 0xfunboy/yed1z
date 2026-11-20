import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, writeFile, readFile, rm, link, symlink } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';
import { candidateOutput } from '../src/delivery.ts';
import { executeTool } from '../src/execution/index.ts';
import type { ExecutionTarget } from '../src/execution/types.ts';
import { classifyRequest } from '../src/intent.ts';
import { Knowledge } from '../src/knowledge.ts';
import type { Project, Run } from '../src/contracts.ts';
import { Store } from '../src/store.ts';
import { hash, now } from '../src/util.ts';

async function setup(t: test.TestContext) {
    const root = await mkdtemp(path.join(os.tmpdir(), 'yed1z-mixed-'));
    const store = new Store(path.join(root, 'state'));
    t.after(async () => { store.close(); await rm(root, {recursive:true, force:true}); });
    const work = path.join(root, 'work');
    await mkdir(work);
    const knowledge = new Knowledge(store);
    const owner = store.createUser('Fixture operator','operator').user;
    const peer = store.createUser('Peer','operator').user;
    const project: Project = {id:'project', ownerId:owner.id, name:'Mixed files', description:'', memberIds:[peer.id], routes:{}, verifyRecipeIds:[], createdAt:now(), updatedAt:now()};
    store.put('project',project);
    const target: ExecutionTarget = {id:'machine', kind:'local', nodeId:'fixture', workspaceRoot:work, commands:[]};
    const signal = AbortSignal.timeout(20000);
    return {root, store, work, knowledge, owner, peer, project, target, signal};
}

test('document requests route to a workspace and collection questions stay deterministic', () => {
    for (const goal of ['Prepara un PDF', 'Preparami una guida PDF e una relazione DOCX','Redigi le relazioni', 'Prepare two documents', 'Esporta una presentazione PPTX','Scrivi una relazione in Markdown']) {
        assert.equal(classifyRequest(goal).mode, 'mission', goal);
    }
    assert.equal(classifyRequest('Scrivi qui in chat una relazione').mode, 'chat');
    for (const goal of ['Dammi tutti i documenti della conversazione', 'Show me all the files from this conversation']) {
        assert.equal(classifyRequest(goal).service, 'delivery', goal);
    }
});

test('an approved recipe delivers every byte and both paths, excluding unchanged inputs and prior uploads', async t => {
    const f = await setup(t);
    const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(1_500_000, 0xff), Buffer.from('\n%%EOF')]);
    const original = Buffer.from('\ufeffGuida di prova\r\n','utf8');
    await writeFile(path.join(f.work,'input.txt'),'existing input');
    await mkdir(path.join(f.work,'a')); await mkdir(path.join(f.work,'b'));
    const fixture = `const fs=require('node:fs'); fs.writeFileSync('a/guida.md',Buffer.from('${original.toString('base64')}','base64')); fs.writeFileSync('b/guida.md','altra guida'); fs.writeFileSync('rapporto.pdf', Buffer.concat([Buffer.from('%PDF-1.4\\n'),Buffer.alloc(1500000,255),Buffer.from('\\n%%EOF')]));`;
    f.target.commands.push({id:'make-docs',label:'Produce documents',argv:[process.execPath,'-e',fixture]});
    const output = await executeTool({name:'run_command',arguments:{recipeId:'make-docs'}},{target:f.target,workspace:'.',captureOutputs:true,signal:f.signal,approve:async()=>true}, false);
    assert.equal(output.ok,true);
    assert.deepEqual(output.changedFiles?.sort(), ['a/guida.md','b/guida.md','rapporto.pdf']);
    f.store.put('evidence',{id:'e1',ownerId:f.owner.id,projectId:f.project.id,runId:'r',ok:true,details:output.data});
    const run = {id:'r',goal:'Prepara i file a/guida.md, b/guida.md e rapporto.pdf',tasks:[{role:'coder',evidenceIds:['e1']}]} as Run;
    const outputs = await candidateOutput(f.target, '.', run, f.store, f.signal);
    assert.deepEqual(outputs.map(o=>o.path), output.changedFiles);
    assert.equal(outputs.find(o=>o.path==='rapporto.pdf')?.encoding,'base64');
    assert.equal(outputs.find(o=>o.path==='a/guida.md')?.encoding,undefined);
    const saved = f.knowledge.addOutputFiles(f.owner,f.project.id,run.id,outputs);
    assert.equal(saved.length,3);
    assert.deepEqual(f.knowledge.addOutputFiles(f.owner,f.project.id,run.id,outputs),saved);
    for (const receipt of saved) {
        const {artifact,bytes} = f.knowledge.artifactBytes(f.owner,receipt.artifactId);
        assert.equal(artifact.path,receipt.path); assert.equal(artifact.name,path.basename(receipt.path));
        assert.deepEqual(bytes,await readFile(path.join(f.work,receipt.path)));
        assert.throws(()=>f.knowledge.artifactBytes(f.peer,receipt.artifactId), /disponibile/);
    }
    const pdfId = saved.find(a=>a.path==='rapporto.pdf')!.artifactId;
    assert.equal(f.knowledge.artifactBytes(f.owner,pdfId).artifact.mime,'application/pdf');
    assert.deepEqual(f.knowledge.artifactBytes(f.owner,pdfId).bytes,pdf);
    assert.throws(()=>f.knowledge.artifact(f.owner,pdfId),/binario/);
    assert.equal(f.store.db.prepare('SELECT COUNT(*) AS n FROM chunks WHERE document=?').get(pdfId)?.n,0);
    const blobsBefore = await readdir(f.knowledge.blobDir);
    assert.throws(()=>f.knowledge.addOutputFiles(f.owner,f.project.id,'different',[
        {path:'new.txt',content:'new blob',sha256:hash('new blob')},
        {path:'bad.bin',encoding:'base64',content:'//==',sha256:hash(Buffer.from([255]))},
    ]),/binaria/);
    assert.deepEqual(await readdir(f.knowledge.blobDir),blobsBefore);
    assert.equal(f.knowledge.artifacts(f.owner,f.project.id).length,3);
    await assert.rejects(candidateOutput(f.target,'.',{...run,goal:'Prepara i file a/guida.md e assente.pdf'},f.store,f.signal),/assente.pdf/);
    await assert.rejects(candidateOutput(f.target,'.',{...run,goal:'Prepara una guida PDF e un report DOCX'},f.store,f.signal),/docx/);
    await assert.rejects(candidateOutput(f.target,'.',{...run,goal:'Prepara i file dist/prova.pdf'},f.store,f.signal),/dist\/prova.pdf/);
    await writeFile(path.join(f.work,'fake.docx'),'Promessa testuale proposta come documento Word');
    await assert.rejects(candidateOutput(f.target,'.',{...run,worktree:{changedFiles:['fake.docx']} as Run['worktree']},f.store,f.signal), /firma del formato/);
    const empty = {...run,goal:'Esegui la revisione',tasks:[]};
    assert.deepEqual(await candidateOutput(f.target,'.',empty,f.store,f.signal,false),[]);
});

test('a verified candidate rejects symlinks, hard links, oversized and changed files', async t => {
    const f=await setup(t);
    await writeFile(path.join(f.work,'input.bin'),Buffer.from([0,255]));
    await symlink('input.bin',path.join(f.work,'alias.bin'));
    const run = {id:'sample',goal:'Produce a document',tasks:[],worktree:{changedFiles:['alias.bin']}} as unknown as Run;
    const get = (name:string) => candidateOutput(f.target,'.',{...run,worktree:{...run.worktree!,changedFiles:[name]}},f.store,f.signal);
    await assert.rejects(get('alias.bin'),/Impossibile consegnare/);
    await link(path.join(f.work,'input.bin'),path.join(f.work,'hard.bin'));
    await assert.rejects(get('hard.bin'),/Impossibile consegnare/);
    await writeFile(path.join(f.work,'big.bin'),Buffer.alloc(8*1024*1024+1));
    await assert.rejects(get('big.bin'),/8 MiB/);
    f.store.put('evidence',{id:'e2',runId:'sample',ok:true,details:{fileChanges:[{path:'replaced.txt',beforeSha256:null,sha256:hash('original')}] }});
    await writeFile(path.join(f.work,'replaced.txt'),'replacement');
    await assert.rejects(candidateOutput(f.target,'.',{...run,worktree:undefined,tasks:[{role:'coder',evidenceIds:['e2']}] as Run['tasks']},f.store,f.signal),/cambiato/);
});
