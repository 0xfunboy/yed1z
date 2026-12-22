import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { execute, artifactManifest, stageArtifact, quoteRemote } from '../src/execution/index.ts';
import { Workspace, sha256, workspaceDigest } from '../src/execution/workspace.ts';
import { canonicalWorkspaceResource, assertWorkspaceNotQuarantined } from '../src/resource-quarantine.ts';
import { RunnerJournal } from '../src/execution/runner-journal.ts';
import type { ExecutionTarget, Operation, ExecutionResult, WorkspaceRevision } from '../src/execution/types.ts';
import type { Run } from '../src/contracts.ts';

async function fixture(t: test.TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'yed1z-execution-rc2-')), workspace = path.join(root, 'workspace'), production = path.join(root, 'production'), state = path.join(root, 'node-state');
  await mkdir(workspace); await mkdir(production);
  t.after(() => rm(root, { recursive: true, force: true }));
  const target: ExecutionTarget = { id: 'target', nodeId: 'physical-node', kind: 'local', workspaceRoot: workspace, runnerStateDirectory: state, commands: [
    { id: 'verify', label: 'Fixture check', verification: true, argv: [process.execPath, '-e', 'console.log("verified")'] },
    { id: 'publish', label: 'Publish copied artifact', controllerOnly: true, argv: [process.execPath, '-e', 'const f=require("fs"),p=require("path"),d=process.argv[1]; f.copyFileSync("dist/app.js",p.join(d,"app.js")); f.writeFileSync(p.join(d,"identity"),process.env.YED1Z_ARTIFACT_DIGEST)', production] },
    { id: 'rollback', label: 'Restore previous identity', controllerOnly: true, argv: [process.execPath, '-e', 'require("fs").writeFileSync(require("path").join(process.argv[1],"identity"),process.env.YED1Z_PREVIOUS_ARTIFACT_DIGEST)', production] },
    { id: 'append', label: 'Non-idempotent append', argv: [process.execPath, '-e', 'require("fs").appendFileSync("effects.txt","effect\\n")'] },
  ] };
  const config = path.join(root, 'node.json');
  const save = async () => writeFile(config, JSON.stringify({ targets: [target] })); await save();
  const run = (operation: Operation, approve = async () => true) => execute({ target, operation, signal: new AbortController().signal, approve });
  return { root, workspace, production, state, target, config, save, run };
}
async function healthy(t: test.TestContext, f: Awaited<ReturnType<typeof fixture>>, wrongVersion = false) {
  const server = createServer(async (_req, res) => {
    const digest = await readFile(path.join(f.production, 'identity'), 'utf8').catch(() => '0'.repeat(64));
    res.setHeader('X-Yed1z-Artifact', wrongVersion && digest !== '0'.repeat(64) ? 'f'.repeat(64) : digest); res.end('healthy');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  f.target.deployments = [{ id: 'production', label: 'Fixture production', verify: ['verify'], steps: ['publish'], rollback: ['rollback'], artifact: { mode: 'snapshot' }, health: { url: `http://127.0.0.1:${address.port}`, attempts: 1, version: { header: 'X-Yed1z-Artifact' } } }];
  await mkdir(path.join(f.workspace, 'dist')); await writeFile(path.join(f.workspace, 'dist/app.js'), 'approved-v1');
}

function runner(f: Awaited<ReturnType<typeof fixture>>, operation: Operation, operationId: string, options: { legacy?: boolean; generation?: number; approve?: boolean; workspace?:string } = {}) {
  const child = spawn(process.execPath, ['src/execution/runner-entry.ts', '--config', f.config, '--target', f.target.id], { cwd: path.resolve(import.meta.dirname, '..'), stdio: ['pipe', 'pipe', 'pipe'] });
  let buffer = '', stderr = '', result: ExecutionResult | undefined, error: { code?: string; error: string } | undefined; const frames: Record<string, unknown>[] = [];
  const start = () => child.stdin.write(JSON.stringify({ type: 'start', ...(options.legacy ? {} : { protocol: 2, operationId }), workspace: options.workspace??'.', operation }) + '\n');
  const completed = new Promise<{ result?: ExecutionResult; error?: { code?: string; error: string }; code: number | null; frames: Record<string, unknown>[] }>((resolve, reject) => {
    child.on('error', reject); child.stderr.on('data', data => { stderr += data; });
    child.stdout.on('data', data => {
      buffer += data.toString(); let newline: number;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const frame = JSON.parse(buffer.slice(0, newline)); buffer = buffer.slice(newline + 1); frames.push(frame);
        if (frame.type === 'hello') start();
        else if (frame.type === 'approval') child.stdin.write(JSON.stringify({ type: 'approval', id: frame.id, approved: options.approve !== false }) + '\n');
        else if (frame.type === 'result') { result = frame.result; child.stdin.end(); }
        else if (frame.type === 'error') { error = frame; child.stdin.end(); }
      }
    });
    child.on('close', code => { if (code && !error && code !== null) error = { error: stderr }; resolve({ result, error, code, frames }); });
  });
  if (options.legacy) start(); else child.stdin.write(JSON.stringify({ type: 'hello', protocol: 2, generation: options.generation ?? 1 }) + '\n');
  return { child, completed };
}

test('SSH transport negotiates and executes terminal inspection in the node workspace', {skip:process.platform === 'win32'}, async t => {
  const f = await fixture(t);
  await mkdir(path.join(f.workspace,'child'));
  const bin = path.join(f.root,'bin');
  await mkdir(bin);
  const entry = path.resolve(import.meta.dirname,'../src/execution/runner-entry.ts');
  const peer = [process.execPath,entry,'--config',f.config,'--target',f.target.id].map(quoteRemote).join(' ');
  await writeFile(path.join(bin,'ssh'),`#!/bin/sh\nexec ${peer}\n`,{mode:0o700});
  const oldPath = process.env.PATH;
  process.env.PATH = [bin,oldPath].filter(Boolean).join(path.delimiter);
  t.after(() => { if (oldPath === undefined) delete process.env.PATH; else process.env.PATH = oldPath; });
  let authorized = false;
  const observed = await execute({target:{...f.target,kind:'ssh',sshHost:'terminal-fixture'},workspace:'child',
    operation:{kind:'inspect-terminal',inspection:'directory'}, signal:AbortSignal.timeout(5000),
    assertReadable:() => { authorized = true; }, approve:async()=>assert.fail('read-only terminal operation asked for approval')});
  assert.equal(authorized,true);
  assert.equal(observed.ok,true);
  assert.match(observed.evidence[0]?.terminal?.command ?? '',/\/(?:usr\/)?bin\/pwd$/u);
  assert.equal(observed.evidence[0]?.terminal?.cwd,path.join(f.workspace,'child'));
  assert.equal(observed.output.trim(),path.join(f.workspace,'child'));
});

test('a snapshot deadline between opening and reading a file rejects without an unhandled stream error', async t => {
  const f = await fixture(t);
  const body = Buffer.alloc(300_001, 65);
  await writeFile(path.join(f.workspace, 'sample.txt'), body);
  const deadline = new AbortController(), expired = new DOMException('Snapshot expired', 'TimeoutError');
  const files = new Map<string, string>();
  const snapshot = workspaceDigest(new Workspace(f.workspace, deadline.signal), files, {
    // At this point open and stat have completed and the first read is about to start.
    canRememberText() { deadline.abort(expired); return true; },
    rememberText() { assert.fail('an incomplete preview was retained'); },
  });
  await assert.rejects(snapshot, error => error === expired);
  assert.equal(files.size, 0);

  const fresh = new Workspace(f.workspace, new AbortController().signal);
  const digest = await workspaceDigest(fresh, files);
  assert.equal(files.get('sample.txt'), sha256(body));
  let preview: Buffer | undefined;
  assert.equal(await workspaceDigest(fresh, undefined, {
    canRememberText: () => true, rememberText: (_, content) => { preview = content; },
  }), digest);
  assert.deepEqual(preview, body);
});

test('artifact identity covers dist, build and .next while the source identity stays distinct', async t => {
  const f = await fixture(t); await writeFile(path.join(f.workspace, 'source.ts'), 'source');
  for (const folder of ['dist', 'build', '.next']) { await mkdir(path.join(f.workspace, folder)); await writeFile(path.join(f.workspace, folder, 'compiled.js'), 'version-one'); }
  const before = (await f.run({ kind: 'snapshot' })).data as WorkspaceRevision;
  for (const folder of ['dist', 'build', '.next']) {
    await writeFile(path.join(f.workspace, folder, 'compiled.js'), 'tampered');
    const after = (await f.run({ kind: 'snapshot' })).data as WorkspaceRevision;
    assert.equal(after.digest, before.digest); assert.notEqual(after.artifactDigest, before.artifactDigest);
    await writeFile(path.join(f.workspace, folder, 'compiled.js'), 'version-one');
  }
});

test('artifact staging excludes credentials, includes generated output and is isolated from later edits', async t => {
  const f = await fixture(t); await mkdir(path.join(f.workspace, '.next')); await writeFile(path.join(f.workspace, '.next/server.js'), 'bundle'); await writeFile(path.join(f.workspace, '.env'), 'secret');
  const artifact = await stageArtifact(f.workspace, new AbortController().signal);
  try {
    assert.ok(artifact.manifest.entries.some(entry => entry.path === '.next/server.js')); assert.ok(!artifact.manifest.entries.some(entry => entry.path === '.env'));
    await writeFile(path.join(f.workspace, '.next/server.js'), 'later-edit');
    assert.equal(await readFile(path.join(artifact.root, '.next/server.js'), 'utf8'), 'bundle');
    assert.equal((await artifactManifest(artifact.root, new AbortController().signal)).digest, artifact.manifest.digest);
  } finally { await artifact.dispose(); }
});

test('a compiled bundle changed before release or during approval cannot be published', async t => {
  const f = await fixture(t); await healthy(t, f);
  const revision = (await f.run({ kind: 'snapshot' })).data as WorkspaceRevision;
  await writeFile(path.join(f.workspace, 'dist/app.js'), 'tampered');
  const request: Operation = { kind: 'deploy', recipeId: 'production', expectedWorkspaceDigest: revision.digest, expectedArtifactDigest: revision.artifactDigest };
  let approvals = 0;
  assert.equal((await f.run(request, async () => { approvals++; return true; })).ok, false); assert.equal(approvals, 0);
  await writeFile(path.join(f.workspace, 'dist/app.js'), 'approved-v1');
  assert.equal((await f.run(request, async () => { approvals++; await writeFile(path.join(f.workspace, 'dist/app.js'), 'changed-during-approval'); return true; })).ok, false);
  assert.equal(approvals, 1); await assert.rejects(readFile(path.join(f.production, 'app.js')));
});

test('deployment consumes the staged approved bytes even if the original checkout changes during publication', async t => {
  const f = await fixture(t); await healthy(t, f);
  f.target.commands.find(item => item.id === 'publish')!.cwd = 'dist';
  f.target.commands.find(item => item.id === 'publish')!.argv = [process.execPath, '-e', 'const f=require("fs"),p=require("path");f.writeFileSync(process.argv[2],"concurrent-original-edit");f.copyFileSync("app.js",p.join(process.argv[1],"app.js"));f.writeFileSync(p.join(process.argv[1],"identity"),process.env.YED1Z_ARTIFACT_DIGEST)', f.production, path.join(f.workspace, 'dist/app.js')];
  const revision = (await f.run({ kind: 'snapshot' })).data as WorkspaceRevision;
  const released = await f.run({ kind: 'deploy', recipeId: 'production', expectedWorkspaceDigest: revision.digest, expectedArtifactDigest: revision.artifactDigest });
  assert.equal(released.ok, true, released.output);
  assert.equal(await readFile(path.join(f.production, 'app.js'), 'utf8'), 'approved-v1');
  assert.equal(await readFile(path.join(f.workspace, 'dist/app.js'), 'utf8'), 'concurrent-original-edit');
  assert.equal(released.evidence.at(-1)?.healthArtifactDigest, revision.artifactDigest);
});

test('HTTP 200 reporting a different artifact fails and rollback attests the previous identity', async t => {
  const f = await fixture(t); await healthy(t, f, true);
  const released = await f.run({ kind: 'deploy', recipeId: 'production' });
  assert.equal(released.ok, false); assert.match(released.output, /artifact identity absent or different/);
  assert.equal(released.evidence.at(-1)?.rollback, 'succeeded'); assert.equal(released.evidence.at(-1)?.rollbackArtifactDigest, '0'.repeat(64));
});

test('legacy status-only deployment and source-only approval fail before publication', async t => {
  const f = await fixture(t); await healthy(t, f);
  delete f.target.deployments![0].health.version;
  await assert.rejects(f.run({ kind: 'deploy', recipeId: 'production' }), /version/);
  f.target.deployments![0].health.version = { header: 'X-Yed1z-Artifact' };
  await assert.rejects(f.run({ kind: 'deploy', recipeId: 'production', expectedWorkspaceDigest: 'a'.repeat(64) }), /no artifact identity/);
  await assert.rejects(readFile(path.join(f.production, 'app.js')));
});

test('journal-derived quarantine covers aliases, parent/child and removed directories, keeping other workspaces usable', async t => {
  const f = await fixture(t); await mkdir(path.join(f.workspace, 'a')); await mkdir(path.join(f.workspace, 'b'));
  const resource = await canonicalWorkspaceResource(f.target, 'a');
  const run = { id: 'run-a', spec: { targetId: f.target.id, workspace: 'a', resource }, operations: [{ id: 'op-a', state: 'uncertain', resource }] } as Run;
  const aliasRoot = path.join(f.root, 'alias'); await symlink(f.workspace, aliasRoot);
  const alias = { ...f.target, id: 'target-alias', workspaceRoot: aliasRoot };
  const check = (target: ExecutionTarget, workspace: string) => assertWorkspaceNotQuarantined(target, workspace, [run], id => id === f.target.id ? f.target : undefined);
  for (const [target, workspace] of [[f.target, '.'], [f.target, 'a'], [alias, 'a/subdirectory']] as const) await assert.rejects(check(target, workspace), { code: 'RESOURCE_QUARANTINED' });
  await check(f.target, 'b'); await rm(path.join(f.workspace, 'a'), { recursive: true }); await assert.rejects(check(alias, 'a/new'), { code: 'RESOURCE_QUARANTINED' });
  run.operations![0].state = 'reconciled'; await check(alias, 'a/new');
});

test('a quarantine appearing during approval is checked again before the write', async t => {
  const f = await fixture(t); let blocked = false;
  await assert.rejects(execute({ target: f.target, operation: { kind: 'write', path: 'new.txt', content: 'must-not-appear' }, signal: new AbortController().signal,
    assertWritable: async () => { if (blocked) throw Object.assign(new Error('quarantine'), { code: 'RESOURCE_QUARANTINED' }); },
    approve: async () => { blocked = true; return true; },
  }), { code: 'RESOURCE_QUARANTINED' });
  await assert.rejects(readFile(path.join(f.workspace, 'new.txt')));
});

test('node runner refuses file hashing without protocol 2 and never journals a read as a mutation', async t => {
  const f=await fixture(t),operation={kind:'hash-file' as const,path:'sample.bin'};
  await writeFile(path.join(f.workspace,operation.path),Buffer.from([0,1]));
  const legacy=await runner(f,operation,'no-negotiation',{legacy:true}).completed;
  assert.equal(legacy.error?.code,'RUNNER_PROTOCOL_REQUIRED');
  assert.equal(legacy.frames.length,1);
  const current=await runner(f,operation,'inspection-only').completed;
  assert.ok(current.result?.ok,current.error?.error);
  const receipt=await runner(f,{kind:'receipt',operationId:'inspection-only'},'check-read').completed;
  assert.equal(receipt.result?.ok,false);
  assert.equal(receipt.result?.data,null);
});

test('node runner refuses legacy mutation before effect and returns a durable completed receipt without re-execution', async t => {
  const f = await fixture(t);
  const legacy = await runner(f, { kind: 'command', recipeId: 'append' }, 'legacy', { legacy: true }).completed;
  assert.equal(legacy.error?.code, 'RUNNER_PROTOCOL_REQUIRED'); await assert.rejects(readFile(path.join(f.workspace, 'effects.txt')));
  const first = await runner(f, { kind: 'command', recipeId: 'append' }, 'append-once').completed;
  assert.equal(first.result?.ok, true, first.error?.error);
  const repeated = await runner(f, { kind: 'command', recipeId: 'append' }, 'append-once').completed;
  assert.equal(repeated.result?.ok, true); assert.equal(repeated.frames.some(frame => frame.type === 'approval'), false);
  assert.equal(await readFile(path.join(f.workspace, 'effects.txt'), 'utf8'), 'effect\n');
  const query = await runner(f, { kind: 'receipt', operationId: 'append-once' }, 'query').completed;
  assert.equal((query.result?.data as { state: string }).state, 'succeeded');
  const attested = await runner(f, { kind: 'reconcile_receipt', operationId: 'append-once', outcome: 'applied', executorStopped: true, actorId: 'operator', note: 'Recovered completed receipt after the coordinator lost its reply' }, 'attest-completion').completed;
  assert.equal(attested.result?.ok, true, attested.error?.error);
  assert.equal((attested.result?.data as { state: string }).state, 'succeeded');
  const conflict = await runner(f, { kind: 'write', path: 'different.txt', content: 'no' }, 'append-once').completed;
  assert.equal(conflict.error?.code, 'RUNNER_ID_CONFLICT'); await assert.rejects(readFile(path.join(f.workspace, 'different.txt')));
});

test('lost runner result preserves resource admission across processes until termination is reconciled', async t => {
  const f = await fixture(t);
  f.target.commands.push({ id: 'slow', label: 'Write then wait', argv: [process.execPath, '-e', 'require("fs").appendFileSync("effects.txt","once\\n");setInterval(()=>{},1000)'] }); await f.save();
  const active = runner(f, { kind: 'command', recipeId: 'slow' }, 'interrupted');
  const deadline = Date.now() + 5000;
  while (!await readFile(path.join(f.workspace, 'effects.txt'), 'utf8').then(() => true).catch(() => false)) { if (Date.now() > deadline) throw new Error('Runner did not enter the fixture.'); await new Promise(resolve => setTimeout(resolve, 10)); }
  const blocked = await runner(f, { kind: 'command', recipeId: 'append' }, 'other-run').completed;
  assert.equal(blocked.error?.code, 'RESOURCE_QUARANTINED');
  const stillLive = await runner(f, { kind: 'reconcile_receipt', operationId: 'interrupted', outcome: 'applied', note: 'I inspected the local fixture', executorStopped: true, actorId: 'operator' }, 'reconcile-live').completed;
  assert.equal(stillLive.error?.code, 'RUNNER_STILL_RUNNING');
  active.child.kill('SIGTERM'); await active.completed;
  const query = await runner(f, { kind: 'receipt', operationId: 'interrupted' }, 'inspect').completed;
  assert.equal((query.result?.data as { state: string }).state, 'uncertain');
  const afterRestart = await runner(f, { kind: 'command', recipeId: 'append' }, 'after-restart').completed;
  assert.equal(afterRestart.error?.code, 'RESOURCE_QUARANTINED');
  const reconciled = await runner(f, { kind: 'reconcile_receipt', operationId: 'interrupted', outcome: 'applied', note: 'Inspected effects.txt and confirmed runner and child process group stopped', executorStopped: true, actorId: 'operator' }, 'reconcile-stopped').completed;
  assert.equal(reconciled.result?.ok, true, reconciled.error?.error);
  assert.equal((await runner(f, { kind: 'command', recipeId: 'append' }, 'new-authorized-operation').completed).result?.ok, true);
  assert.equal(await readFile(path.join(f.workspace, 'effects.txt'), 'utf8'), 'once\neffect\n');
});

test('node fencing prevents an old controller generation from dispatching another operation', async t => {
  const f = await fixture(t), journal = new RunnerJournal(f.state, [f.workspace]);
  try {
    const resource = await canonicalWorkspaceResource(f.target, '.');
    journal.fence(2);
    assert.throws(() => journal.admit('old-controller', f.target, '.', { kind: 'command', recipeId: 'append' }, resource, 1), { code: 'RUNNER_FENCED' });
    assert.equal(journal.get('old-controller'), undefined);
  } finally { journal.close(); }
});

test('explicit server browsing roots permit narrow projects while protecting the same persistent journal',async t=>{
  const f=await fixture(t);f.target.workspaceRoot=f.root;f.target.workspaceSubdirectoriesOnly=true;await f.save();
  const browse=await runner(f,{kind:'browse-directory'},'browse-home').completed;
  assert.equal(browse.result?.ok,true,browse.error?.error);
  assert.ok(!(browse.result!.data as {entries:{name:string}[]}).entries.some(e=>e.name==='node-state'));
  const inspectJournal=await runner(f,{kind:'browse-directory',path:'node-state'},'inspect-journal').completed;
  assert.equal(inspectJournal.error?.code,'RUNNER_STATE_PROTECTED');
  assert.throws(()=>new RunnerJournal(f.state,[f.root]),/outside every editable/u,'Existing strict root guard remains the default');
  await mkdir(path.join(f.state,'child'));await symlink(f.state,path.join(f.root,'state-alias'));
  for(const workspace of ['.','node-state','node-state/child','state-alias']) {
    const result=await runner(f,{kind:'command',recipeId:'append'},'reject-'+workspace.replace(/[^a-z0-9_-]/gu,'-'),{workspace}).completed;
    assert.ok(['WORKSPACE_SCOPE','RUNNER_STATE_PROTECTED'].includes(result.error?.code||''),JSON.stringify(result));
    assert.ok(!result.frames.some(frame=>frame.type==='approval'));
  }
  const saved=await runner(f,{kind:'write',boundedPath:true,path:'README-workbench.md',content:'ready'},'bounded-file').completed;
  assert.equal(saved.result?.ok,true,JSON.stringify(saved.error));
  assert.equal(await readFile(path.join(f.root,'README-workbench.md'),'utf8'),'ready');
  const folder=await runner(f,{kind:'create-directory',boundedPath:true,path:'new-folder'},'bounded-directory').completed;
  assert.equal(folder.result?.ok,true,JSON.stringify(folder.error));
  for (const [index,file] of ['node-state/private.txt','.local/secret','../sibling'].entries()) {
    const denied=await runner(f,{kind:'write',boundedPath:true,path:file,content:'forbidden'},'protected-'+index).completed;
    assert.ok(denied.error);assert.ok(!denied.frames.some(frame=>frame.type==='approval'));
  }
  const normal=await runner(f,{kind:'command',recipeId:'append'},'narrow-project',{workspace:'workspace'}).completed;
  assert.equal(normal.result?.ok,true,normal.error?.error);assert.equal(await readFile(path.join(f.workspace,'effects.txt'),'utf8'),'effect\n');
  const receipt=await runner(f,{kind:'receipt',operationId:'narrow-project'},'inspect-narrow').completed;
  assert.equal((receipt.result?.data as {resource:{path:string}}).resource.path,f.workspace);
  await assert.rejects(execute({target:f.target,workspace:'.',operation:{kind:'prepare'},signal:new AbortController().signal,approve:async()=>true}),{code:'WORKSPACE_SCOPE'});
});

test('runner SIGKILL cannot release a recorded child process group through a false stop confirmation', async t => {
  const f = await fixture(t);
  f.target.commands.push({ id: 'survivor', label: 'Child survives transport process', argv: [process.execPath, '-e', 'require("fs").writeFileSync("started.txt","yes");setInterval(()=>{},1000)'] }); await f.save();
  const active = runner(f, { kind: 'command', recipeId: 'survivor' }, 'killed-runner'); let group: number | undefined;
  t.after(() => { active.child.kill('SIGKILL'); if (group) try { process.kill(-group, 'SIGKILL'); } catch {} });
  const deadline = Date.now() + 5000;
  while (!await readFile(path.join(f.workspace, 'started.txt'), 'utf8').then(() => true).catch(() => false)) { if (Date.now() > deadline) throw new Error('Fixture did not start.'); await new Promise(resolve => setTimeout(resolve, 10)); }
  const queried = await runner(f, { kind: 'receipt', operationId: 'killed-runner' }, 'inspect-before-kill').completed;
  group = (queried.result?.data as { processes: { pid: number }[] }).processes[0].pid;
  assert.ok(group); active.child.kill('SIGKILL'); await active.completed;
  const rejected = await runner(f, { kind: 'reconcile_receipt', operationId: 'killed-runner', outcome: 'applied', executorStopped: true, actorId: 'operator', note: 'Runner alone has exited; child still alive' }, 'false-termination').completed;
  assert.equal(rejected.error?.code, 'RUNNER_STILL_RUNNING');
  process.kill(-group, 'SIGKILL');
  const reconciled = await runner(f, { kind: 'reconcile_receipt', operationId: 'killed-runner', outcome: 'applied', executorStopped: true, actorId: 'operator', note: 'Runner and recorded child process group both stopped; file inspected' }, 'true-termination').completed;
  assert.equal(reconciled.result?.ok, true, reconciled.error?.error);
});

test('node release persists each step intent/result and the artifact identity before returning', async t => {
  const f = await fixture(t); await healthy(t, f); await f.save();
  const deployed = await runner(f, { kind: 'deploy', recipeId: 'production' }, 'journalled-release').completed;
  assert.equal(deployed.result?.ok, true, deployed.error?.error);
  const query = await runner(f, { kind: 'receipt', operationId: 'journalled-release' }, 'inspect-release').completed;
  const receipt = query.result?.data as { state: string; steps: { id: string; state: string; startedAt: string; finishedAt: string }[]; result: ExecutionResult; processes: { pid: number; closedAt?: string }[] };
  assert.equal(receipt.state, 'succeeded'); assert.equal(receipt.steps.length, 1); assert.equal(receipt.steps[0].id, 'deploy:0:publish'); assert.equal(receipt.steps[0].state, 'succeeded');
  assert.ok(receipt.steps[0].startedAt <= receipt.steps[0].finishedAt);
  assert.ok(receipt.processes.length >= 2); assert.ok(receipt.processes.every(item => item.closedAt));
  assert.equal(receipt.result.evidence.at(-1)?.artifactDigest, receipt.result.evidence.at(-1)?.healthArtifactDigest);
});

test('SSH process recovery requires a dead launcher, matching gate and no child, including closed children', {skip:process.platform!=='linux'}, async t=>{
  const f=await fixture(t),resource=await canonicalWorkspaceResource(f.target,'.');
  const journal=new RunnerJournal(f.state,[f.workspace]);
  t.after(()=>journal.close());
  const op={kind:'process' as const,executable:'bash',args:['-c','echo hello']};
  const key='lost-before-gate';
  const inspect=()=>journal.inspectProcess(key,f.target.id,'.',resource,1);
  assert.equal(inspect(),false);
  const {receipt}=journal.admit(key,f.target,'.',op,resource,1);
  assert.equal(inspect(),false,'live writer');
  const dead={...receipt,runnerPid:2_147_483_647};
  const save=(value:typeof receipt)=>journal.db.prepare('UPDATE receipts SET body=? WHERE operation_id=?').run(JSON.stringify(value),key);
  save({...dead,processGate:undefined});
  assert.equal(inspect(),false,'legacy receipt has no gate');
  save({...dead,processes:[{pid:2_147_483_646,startedAt:receipt.startedAt,closedAt:receipt.startedAt}]});
  assert.equal(inspect(),false,'even a finished process could have changed the workspace');
  save(dead);
  assert.equal(journal.inspectProcess(key,'other','.',resource,1),false);
  assert.equal(journal.inspectProcess(key,f.target.id,'child',resource,1),false);
  assert.equal(journal.inspectProcess(key,f.target.id,'.',{...resource,machineId:'other'},1),false);
  assert.equal(journal.get(key)?.state,'running');
  const control={kind:'inspect_process' as const,operationId:key,resource};
  const legacy=await runner(f,control,'recovery',{legacy:true}).completed;
  assert.equal(legacy.error?.code,'RUNNER_PROTOCOL_REQUIRED');
  assert.equal((await runner(f,control,'recovery').completed).result?.ok,true);
  assert.equal(journal.get(key)?.reconciliation?.outcome,'not_applied');
  assert.equal(inspect(),true,'idempotent inspection');
  assert.throws(()=>journal.admit(key,f.target,'.',op,resource,1),{code:'REMOTE_UNCERTAIN'});
  assert.equal(journal.admit('different-operation',f.target,'.',op,resource,1).replay,false);
});

test('SSH timeout receipt requires a specific closed sandbox child and never claims rollback', {skip:process.platform!=='linux'},async t=>{
  const f=await fixture(t),resource=await canonicalWorkspaceResource(f.target,'.');
  const journal=new RunnerJournal(f.state,[f.workspace]);
  t.after(()=>journal.close());
  const id='stopped-command',task={kind:'process' as const,executable:'pnpm',args:['run','test']};
  const {receipt}=journal.admit(id,f.target,'.',task,resource,1);
  const startedAt=receipt.startedAt;
  const terminal={command:'pnpm run test',cwd:'.',exitCode:null,outputTruncated:false};
  const result:ExecutionResult={ok:false,output:'partial',data:{sandbox:'linux-bwrap-v1'},evidence:[{
    kind:'process',targetId:f.target.id,workspace:'.',startedAt,finishedAt:startedAt,timedOut:true,
    operationId:id,sandboxStopConfirmed:true,signal:'SIGTERM',exitCode:null,terminal}]};
  const save=(value:typeof receipt)=>journal.db.prepare('UPDATE receipts SET body=? WHERE operation_id=?').run(JSON.stringify(value),id);
  const child={pid:2_147_483_646,identity:'fixture',startedAt,closedAt:startedAt};
  const dead={...receipt,runnerPid:2_147_483_647,processes:[child]};
  save({...dead,processes:[{...child,closedAt:undefined}]});
  assert.equal(journal.finish(id,result).state,'uncertain');
  save(dead);
  const finished=journal.finish(id,result);
  assert.equal(finished.state,'failed');
  assert.ok(finished.stopVerifiedAt);
  const inspect=()=>journal.stoppedProcess(id,f.target.id,'.',resource,1);
  assert.equal(await journal.stoppedProcess(id,'another','.',resource,1),undefined);
  assert.equal(await journal.stoppedProcess(id,f.target.id,'other',resource,1),undefined);
  assert.equal(await journal.stoppedProcess(id,f.target.id,'.',{...resource,path:'other'},1),undefined);
  save({...finished,processes:[]});
  assert.equal(await inspect(),undefined);
  save({...finished,processes:[{...child,pid:process.pid,identity:receipt.processIdentity}]});
  assert.equal(await inspect(),undefined);
  save({...finished,result:{...result,evidence:[{...result.evidence[0],operationId:'different'}]}});
  assert.equal(await inspect(),undefined);
  save(finished);
  assert.deepEqual(await inspect(),result);
  const control={kind:'inspect_process' as const,operationId:id,resource,includeStopped:true};
  const reply=await runner(f,control,'check-stopped').completed;
  assert.equal(reply.result?.ok,true,reply.error?.error);
  assert.deepEqual(reply.result?.data,{operationId:id,generation:1,targetId:f.target.id,workspace:'.',resource,notStarted:false,stopped:result});
  assert.equal(journal.get(id)?.reconciliation,undefined);
  assert.equal(journal.admit(id,f.target,'.',task,resource,1).replay,true);
});

test('SSH link loss before process launch sends one receipt check and never resends the command', {skip:process.platform!=='linux'},async t=>{
  const f=await fixture(t);
  f.target.resourceMachineId='fixture-machine';
  await f.save();
  const bin=path.join(f.root,'bin'),hook=path.join(f.root,'disconnect.mts'),log=path.join(f.root,'dispatches');
  await mkdir(bin);
  // Exit after the admission commit, before any command or approval can run.
  await writeFile(hook,`
    import {appendFileSync} from 'node:fs';
    import {RunnerJournal} from ${JSON.stringify(new URL('../src/execution/runner-journal.ts',import.meta.url).href)};
    const admit=RunnerJournal.prototype.admit;
    RunnerJournal.prototype.admit=function(...args){
      const value=admit.apply(this,args);
      appendFileSync(${JSON.stringify(log)},args[3].kind+'\\n');
      process.exit(1);
    };
  `);
  const peer=[process.execPath,'--import',hook,path.resolve(import.meta.dirname,'../src/execution/runner-entry.ts'),
    '--config',f.config,'--target',f.target.id].map(quoteRemote).join(' ');
  await writeFile(path.join(bin,'ssh'),`#!/bin/sh\nexec ${peer}\n`,{mode:0o700});
  const old=process.env.PATH;
  process.env.PATH=bin+path.delimiter+old;
  t.after(()=>{process.env.PATH=old;});
  const response=await execute({target:{...f.target,kind:'ssh',sshHost:'fixture'},operationId:'lost-channel',
    operation:{kind:'process',executable:'bash',args:['-c','exit 42']},signal:AbortSignal.timeout(10000),
    approve:async()=>assert.fail('never reached')});
  assert.equal(response.ok,false);
  assert.deepEqual(response.data,{notStarted:true,reason:'runner_stopped'});
  assert.equal(await readFile(log,'utf8'),'process\n');
  const journal=new RunnerJournal(f.state,[f.workspace]);
  try {assert.equal(journal.get('lost-channel')?.reconciliation?.outcome,'not_applied');}
  finally {journal.close();}
});
