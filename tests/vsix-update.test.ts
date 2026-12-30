import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buffer } from 'node:stream/consumers';
import { ZipFile } from 'yazl';
import { checkForUpdate, type UpdateHost } from '../vscode/src/vsix-update.ts';
import { automaticUpdates, registerUpdates } from '../vscode/src/updates.ts';

const version = '1.0.0-rc.6';
const pkg = { name:'haloforge', publisher:'funboy', version, extensionKind:['workspace'], main:'./dist/extension.cjs' };
const sha = (bytes:Buffer) => createHash('sha256').update(bytes).digest('hex');
const source = 'https://raw.githubusercontent.com/0xfunboy/yed1z/';
const commit = 'a'.repeat(40), revision = 'b'.repeat(40), runtime = 'd'.repeat(64);
const url = source + commit + '/artifacts/yed1z-' + version + '.vsix';

async function vsix(description: Record<string,unknown> = pkg, key = 'package.json') {
  const zip = new ZipFile();
  zip.addBuffer(Buffer.from('<xml/>'), 'extension.vsixmanifest');
  zip.addBuffer(Buffer.from('host'), 'extension/dist/extension.cjs');
  zip.addBuffer(Buffer.from(JSON.stringify(description)), 'extension/' + key);
  zip.addBuffer(Buffer.from('new'), 'extension/web/app.js');
  const bytes = buffer(zip.outputStream);
  zip.end();
  return bytes;
}

async function fixture(t:test.TestContext, content = 'old') {
  const base = await mkdtemp(join(tmpdir(), 'yed1z-vsix-'));
  t.after(() => rm(base,{recursive:true,force:true}));
  const folder = join(base,'extension'), storage = join(base,'private storage');
  await mkdir(join(folder,'dist'),{recursive:true});
  await mkdir(join(folder,'web'));
  await writeFile(join(folder,'package.json'),JSON.stringify({__metadata:{installedTimestamp:1},...pkg}));
  await writeFile(join(folder,'dist','extension.cjs'),'host');
  await writeFile(join(folder,'web','app.js'), content);
  const bytes = await vsix();
  const data = {
    editorProduct:'YED1Z', schema:3, repository:'https://github.com/0xfunboy/yed1z', branch:'main',
    generatedAt:new Date(Date.now() - 10_000).toISOString(),version,
    sourceRevision:revision,runtimeArtifactDigest:runtime,
    vsix:'artifacts/yed1z-' + version + '.vsix',vsixBytes:bytes.length, vsixSha256:sha(bytes),
    deployment:{status:'qualified-live',verificationRecordedAfterPublication:true},
    ci:{status:'success',commit},artifactPublication:{status:'qualified',commit,sourceCommit:revision,runtimeArtifactDigest:runtime}
  };
  const online = {ok:true,version,artifactDigest:runtime};
  const calls:string[] = [], installs:string[] = [];
  const host:UpdateHost = {folder,storage,version,signal:new AbortController().signal,permitted:()=>true,
    async install(file) {
      installs.push(file);
      assert.ok(file.startsWith(storage));
      assert.deepEqual(await readFile(file),bytes);
    }};
  const all = {host, calls, installs, data, online, bytes};
  t.mock.method(globalThis,'fetch',async(address:string, init:RequestInit)=>{
    calls.push(address);
    assert.equal(init.redirect,'error');
    assert.equal(init.credentials,'omit');
    assert.equal(init.headers,undefined);
    assert.equal(init.body,undefined);
    if (address===source+'main/release/manifest.json') return Response.json(data);
    if (address===url) return new Response(all.bytes);
    if (address==='https://portal.example.invalid/health') return Response.json(online);
    assert.fail(address);
  });
  return all;
}

test('VSIX checks the pinned live build, detects a web-only RC change and avoids reinstalling across windows', async t=>{
  const {host,calls,installs} = await fixture(t);
  const outcomes = await Promise.all([checkForUpdate(host,false), checkForUpdate(host,false)]);
  assert.deepEqual(outcomes.sort(),['busy','installed']);
  assert.deepEqual(calls,[source+'main/release/manifest.json',url,'https://portal.example.invalid/health']);
  assert.equal(installs.length,1);
  assert.deepEqual(await readdir(host.storage),['release.json']);
  assert.equal(await checkForUpdate(host,false),'pending');
  await writeFile(join(host.folder,'web','app.js'),'new');
  assert.equal(await checkForUpdate(host,true),'current');
  assert.equal(installs.length,1);
});

test('VSIX compares actual installed bytes excluding generated host metadata and rejects replays', async t=>{
  const {host,calls,installs,data} = await fixture(t,'new');
  assert.equal(await checkForUpdate(host,false),'current');
  assert.equal(calls.length,2);
  assert.equal(await checkForUpdate(host,false),'current');
  assert.equal(calls.length,3);
  data.generatedAt = new Date(Date.now()-1000000).toISOString();
  assert.equal(await checkForUpdate(host,true),'unavailable');
  assert.deepEqual(installs,[]);
});

test('VSIX never automatically replaces a more recently installed candidate during rollout',async t=>{
  const {host,installs,data} = await fixture(t);
  await writeFile(join(host.folder,'package.json'),JSON.stringify({...pkg,__metadata:{installedTimestamp:Date.now()-1_000}}));
  assert.equal(await checkForUpdate(host,false),'unavailable');
  assert.equal(installs.length,0);
  data.generatedAt=new Date().toISOString();
  assert.equal(await checkForUpdate(host,false),'installed');
  assert.equal(installs.length,1);
});

test('VSIX refuses incomplete CI, staging, mismatched live service and older versions',async t=>{
  const {host,data,calls,online,installs} = await fixture(t);
  data.deployment.status='qualified';
  assert.equal(await checkForUpdate(host,false),'unavailable');
  data.deployment.status='qualified-live';
  data.ci.status='pending';
  assert.equal(await checkForUpdate(host,true),'unavailable');
  data.ci.status='success';
  host.version='1.0.0';
  assert.equal(await checkForUpdate(host,true),'unavailable');
  assert.equal(calls.length,3);
  host.version=version;
  online.artifactDigest='e'.repeat(64);
  assert.equal(await checkForUpdate(host,true),'unavailable');
  assert.deepEqual(installs,[]);
});

test('VSIX rejects unrelated revisions, named destinations, invalid sizes, checksums and wrong publisher',async t=>{
  const f = await fixture(t);
  const original = structuredClone(f.data);
  for (const fields of [
    {vsix:'https://unrelated.example/test.vsix'},
    {vsixBytes:2**40}, {vsixBytes:f.bytes.length-1}, {vsixSha256:'0'.repeat(64)},
    {ci:{status:'success',commit:revision}},
    {artifactPublication:{...original.artifactPublication,sourceCommit:commit}},
  ]) {
    Object.assign(f.data,original,fields);
    await assert.rejects(checkForUpdate(f.host,false));
  }
  Object.assign(f.data,original);
  for (const content of [await vsix({...pkg,publisher:'other'}),await vsix({...pkg,name:'other'}),
    await vsix({...pkg,extensionKind:['ui']}),await vsix({...pkg,version:'1.0.0'}),await vsix(pkg,'PACKAGE.JSON')]) {
    f.bytes=content;
    f.data.vsixSha256=sha(content);
    f.data.vsixBytes=content.length;
    await assert.rejects(checkForUpdate(f.host,false));
  }
  assert.deepEqual(f.installs,[]);
  assert.deepEqual(await readdir(f.host.storage),[]);
  assert.ok(f.calls.every(call=>call===url||call===source+'main/release/manifest.json'));
});

test('VSIX checks trust again before installing and avoids repeated failed installations',async t=>{
  const {host,installs,calls} = await fixture(t);
  host.permitted=()=>false;
  assert.equal(await checkForUpdate(host,false),'disabled');
  assert.equal(calls.length,0);
  host.permitted=()=>calls.length<3;
  assert.equal(await checkForUpdate(host,false),'disabled');
  assert.equal(installs.length,0);
  host.permitted=()=>true;
  const install=host.install;
  host.install=async file=>{await install(file);throw new Error('not confirmed');};
  assert.equal(await checkForUpdate(host,false),'failed');
  assert.equal(await checkForUpdate(host,false),'pending');
  assert.equal(installs.length,1);
  host.install=install;
  assert.equal(await checkForUpdate(host,true),'installed');
  assert.equal(installs.length,2);
});

test('VSIX can resume after the host stops before handoff, but never repeats an unconfirmed install',async t=>{
  const {host,installs} = await fixture(t);
  host.permitted=()=>!existsSync(join(host.storage,'release.json'));
  assert.equal(await checkForUpdate(host,false),'disabled');
  assert.equal(installs.length,0);
  assert.deepEqual(await readdir(host.storage),[]);
  host.permitted=()=>true;
  const install=host.install;
  host.install=async file=>{await install(file);return false;};
  assert.equal(await checkForUpdate(host,false),'failed');
  assert.equal(await checkForUpdate(host,false),'pending');
  assert.equal(installs.length,1);
});

test('VSIX uses the active Remote SSH extension host and reloads only when explicitly selected',async t=>{
  const {host,calls,installs} = await fixture(t);
  const settings = {autoUpdate:'on' as unknown,autoCheckUpdates:true};
  let flag: boolean|undefined = false;
  const warnings:string[] = [],commands:string[] = [];
  let invoke:()=>Promise<void>;
  const disposable = {dispose(){}};
  const context = {
    extension:{id:'funboy.haloforge',packageJSON:pkg,extensionKind:2},
    extensionMode:1,extensionPath:host.folder,subscriptions:[] as {dispose():void}[],
    globalStorageUri:{scheme:'vscode-userdata',fsPath:host.storage},
  };
  const code = {
    ExtensionMode:{Production:1},ExtensionKind:{Workspace:2},UIKind:{Desktop:1},
    env:{uiKind:1,remoteName:'ssh-remote'},Uri:{file:(file:string)=>({scheme:'file',fsPath:file})},
    workspace:{
      isTrusted:true,onDidChangeConfiguration:()=>disposable,onDidGrantWorkspaceTrust:()=>disposable,
      getConfiguration:()=>({get:(key:keyof typeof settings)=>settings[key],inspect:()=>({globalValue:flag,workspaceValue:true})}),
    },
    commands:{
      registerCommand:(id:string,run:()=>Promise<void>)=>{assert.equal(id,'yed1z.update');invoke=run;return disposable;},
      executeCommand:async(id:string,arg?:{fsPath:string})=>{commands.push(id);if(arg) await host.install(arg.fsPath);},
    },
    window:{showInformationMessage:async()=>undefined,showWarningMessage:(text:string)=>{warnings.push(text);}},
  };
  registerUpdates(code as never,context as never);
  t.after(()=>context.subscriptions.forEach(d=>d.dispose()));
  assert.equal(automaticUpdates(code as never),false);
  flag=undefined;
  assert.equal(automaticUpdates(code as never),true);
  settings.autoUpdate='off';
  assert.equal(automaticUpdates(code as never),false);
  settings.autoUpdate=true;
  settings.autoCheckUpdates=false;
  assert.equal(automaticUpdates(code as never),false);
  code.workspace.isTrusted=false;
  await invoke!();
  code.workspace.isTrusted=true;
  context.extension.extensionKind=1;
  await invoke!();
  assert.equal(warnings.length,2);
  assert.equal(calls.length,0);
  context.extension.extensionKind=2;
  await invoke!();
  assert.deepEqual(commands,['workbench.extensions.installExtension']);
  assert.equal(installs.length,1);
});
