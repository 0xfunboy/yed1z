import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, readlink, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { bindAntigravityProfile, privateRuntimeDirectory } from '../src/adapters/antigravity-profile.ts';
import { NATIVE_CLIENT_INFO } from '../src/adapters/client-info.ts';
import { codexArgs, confirmCodexProfile } from '../src/adapters/vendor/backends/codex-profile.ts';
import { JsonRpcProcess, record, RpcMethodError } from '../src/adapters/vendor/backends/rpc.ts';
import { runtimeEnvironment } from '../src/adapters/vendor/environment.ts';
import type { Profile } from '../src/adapters/vendor/core/types.ts';

const exec = promisify(execFile);
const tools = ['codex', 'agy'] as const;
type Tool = typeof tools[number];
const root = path.resolve(process.env.YED1Z_CLI_ROOT ?? path.join(homedir(), '.local/share/yed1z-runtime-tools/managed'));
const dashboard = new URL(process.env.YED1Z_CLI_IDLE_URL ?? 'http://127.0.0.1:8081/api/dashboard');
if (dashboard.protocol !== 'http:' || dashboard.hostname !== '127.0.0.1' || dashboard.pathname !== '/api/dashboard' ||
    dashboard.username || dashboard.password || dashboard.search || dashboard.hash) throw new Error('Expected the local coordinator dashboard.');
const environment = { ...runtimeEnvironment(), AGY_CLI_DISABLE_AUTO_UPDATE: 'true' };
const stable = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;
const report = (tool: Tool, event: string, version?: string) =>
  console.log(JSON.stringify({ at: new Date().toISOString(), tool, event, ...(version && {version}) }));

async function fileExists(file: string) {
  try { await lstat(file); return true; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error; }
}

async function linkAtomically(destination: string, target: string, scratch: string) {
  const temp = path.join(scratch, path.basename(destination) + '.link');
  await symlink(target, temp);
  await rename(temp, destination);
}

async function commandVersion(binary: string) {
  const { stdout } = await exec(binary, ['--version'], { env: environment, timeout: 8000, maxBuffer: 8192 });
  const value = stdout.trim().match(/^(?:codex-cli |agy )?(\d{1,6}\.\d{1,6}\.\d{1,6})$/)?.[1];
  if (!value) throw new Error('The launcher did not report a stable version.');
  return value;
}

function isNewer(candidate: string, current: string) {
  const a = candidate.split('.').map(Number), b = current.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return false;
}

async function get(url: URL | string, timeout = 15000) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout), redirect: 'error' });
  if (!response.ok) throw new Error('Request failed with HTTP ' + response.status);
  return response;
}

async function coordinatorIdle() {
  const activity = record(record(record(await (await get(dashboard, 5000)).json()).stats).activity);
  if (record(activity.api).inFlight !== 0 || record(activity.harness).activeRuns !== 0) return false;
  // Metadata and official login processes can be active without a chat or mission.
  // Read only executable names, never process environments or arguments.
  const { stdout } = await exec('systemctl', ['--user','show','yed1z-control-room.service','--property=ControlGroup','--value'], {timeout:3000});
  const group = stdout.trim();
  if (!group.startsWith('/') || path.normalize(group) !== group || !group.endsWith('/yed1z-control-room.service')) return false;
  for (const pid of (await readFile(path.join('/sys/fs/cgroup',group,'cgroup.procs'),'utf8')).split('\n')) {
    if (!/^\d+$/.test(pid)) continue;
    const exe = await readlink('/proc/' + pid + '/exe').catch(() => '');
    if (tools.includes(path.basename(exe.replace(/ \(deleted\)$/, '')) as Tool)) return false;
  }
  return true;
}

async function validate(tool: Tool, binary: string, version: string, scratch: string) {
  if (await commandVersion(binary) !== version) throw new Error('Candidate version mismatch.');
  const directory = privateRuntimeDirectory(path.join(scratch, 'probe'));
  const signal = AbortSignal.timeout(18000);
  const codex = tool === 'codex';
  const profile: Profile = { id:'codex',name:'Runtime probe',kind:'codex',model:'',accountId:'probe',command:binary,env:{ CODEX_HOME:directory } };
  const antigravity = codex ? undefined : bindAntigravityProfile({ id:'agy',kind:'antigravity',label:'Runtime probe',command:binary,env:{AGY_CLI_DISABLE_AUTO_UPDATE:'true'} }, directory);
  const rpc = new JsonRpcProcess({
    label:tool + ' update compatibility probe', command:binary, args:codex ? codexArgs(profile) : antigravity!.args!,
    cwd:directory, env:codex ? profile.env : antigravity!.env, omitJsonRpcVersion:codex, requestTimeoutMs:12000,
    onNotification:()=>{}, onRequest:async()=>{ throw new RpcMethodError('Runtime probe does not authorize actions.'); }
  });
  try {
    const initialized = await rpc.request('initialize', codex ? {clientInfo:NATIVE_CLIENT_INFO,capabilities:{experimentalApi:false,requestAttestation:false}}
      : {protocolVersion:1,clientInfo:NATIVE_CLIENT_INFO,clientCapabilities:{fs:{readTextFile:false,writeTextFile:false},terminal:false,auth:{terminal:true}}}, {signal});
    if (codex) {
      rpc.notify('initialized');
      await confirmCodexProfile(rpc, initialized, directory, signal);
      const models = record(await rpc.request('model/list', {limit:1,includeHidden:false}, {signal}));
      if (!Array.isArray(models.data)) throw new Error('Codex did not negotiate model/list.');
    } else if (record(initialized).protocolVersion !== 1) {
      throw new Error('Antigravity did not negotiate ACP v1.');
    }
  } finally { rpc.dispose(); }
}

async function prepareCodex(directory: string, version: string, integrity: string) {
  try {
    await exec('npm', ['install','--prefix',directory,'--cache',path.join(directory,'cache'),'--userconfig','/dev/null',
      '--globalconfig',path.join(directory,'global.npmrc'),'--registry','https://registry.npmjs.org/','--ignore-scripts','--no-audit','--no-fund',
      '--save-exact','@openai/codex@' + version], { cwd:directory, env:environment, timeout:150000, maxBuffer:65536 });
  } catch {
    throw new Error('npm could not stage the official Codex release.');
  }
  const lock = record(JSON.parse(await readFile(path.join(directory,'package-lock.json'),'utf8')));
  if (record(record(lock.packages)['node_modules/@openai/codex']).integrity !== integrity) throw new Error('Codex npm integrity mismatch.');
  const arch = process.arch === 'x64' ? 'x86_64' : 'aarch64';
  const installed = path.join(directory,'node_modules/@openai/codex-linux-' + process.arch,'vendor',arch + '-unknown-linux-musl');
  await rename(installed,path.join(directory,'runtime'));
  return 'bin/codex';
}

async function prepareAntigravity(directory: string, url: URL, checksum: string) {
  const archive = path.join(directory, 'release.tar.gz'), runtime = path.join(directory,'runtime');
  const response = await get(url, 150000);
  if (!response.body) throw new Error('Missing Antigravity archive.');
  let bytes = 0;
  const hash = createHash('sha512');
  const limit = new Transform({transform(chunk:Buffer,_encoding,callback) {
    bytes += chunk.length;
    if (bytes > 512 * 1024 * 1024) return callback(new Error('Antigravity download exceeds size limit.'));
    hash.update(chunk); callback(null, chunk);
  }});
  const body = response.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>;
  await pipeline(Readable.fromWeb(body), limit, createWriteStream(archive, {mode:0o600}));
  if (hash.digest('hex') !== checksum) throw new Error('Antigravity archive checksum mismatch.');
  await mkdir(runtime, {mode:0o700});
  // Extract only the expected binary to stdout. Archive paths and links are never installed.
  const extracted = await exec('tar',['-xOzf',archive,'--','antigravity'],{encoding:'buffer',timeout:45000,maxBuffer:512*1024*1024});
  await writeFile(path.join(runtime,'agy'),extracted.stdout,{mode:0o500,flag:'wx'});
  return 'agy';
}

async function stage(tool: Tool, current: string, directory: string) {
  if (tool === 'codex') {
    const release = record(await (await get('https://registry.npmjs.org/@openai%2fcodex/latest')).json());
    const version = String(release.version ?? ''), integrity = String(record(release.dist).integrity ?? '');
    if (release.name !== '@openai/codex' || !stable.test(version) || !/^sha512-[A-Za-z0-9+/=]+$/.test(integrity)) throw new Error('Invalid Codex stable release metadata.');
    if (!isNewer(version, current)) return;
    return {version,binary:await prepareCodex(directory,version,integrity)};
  }
  const arch = process.arch === 'x64' ? 'amd64' : 'arm64';
  const musl = await fileExists(path.join('/lib','libc.musl-' + (arch === 'amd64' ? 'x86_64' : 'aarch64') + '.so.1'));
  const manifest = 'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/linux_' + arch + (musl ? '_musl' : '') + '.json';
  const release = record(await (await get(manifest)).json());
  const version = String(release.version ?? ''), sha512 = String(release.sha512 ?? '');
  const url = new URL(String(release.url ?? ''));
  if (!stable.test(version) || !/^[a-f0-9]{128}$/.test(sha512) || url.origin !== 'https://storage.googleapis.com' || url.username || url.password ||
      !url.pathname.startsWith('/antigravity-public/antigravity-cli/' + version + '-') || !url.pathname.endsWith('.tar.gz')) throw new Error('Invalid Antigravity stable release metadata.');
  if (!isNewer(version, current)) return;
  return {version,binary:await prepareAntigravity(directory,url,sha512)};
}

async function update(tool: Tool, scratch: string) {
  const active = path.join(root,'bin',tool), previous = path.join(root,'previous',tool);
  const original = await realpath(active);
  const version = await commandVersion(original);
  if (await fileExists(path.join(root,tool + '.paused'))) { report(tool,'paused',version); return; }
  const candidate = await stage(tool,version,scratch);
  if (!candidate) { report(tool,'current',version); return; }
  await validate(tool,path.join(scratch,'runtime',candidate.binary),candidate.version,scratch);
  if (!await coordinatorIdle()) { report(tool,'deferred-busy',version); return; }
  const release = path.join(root,'releases',tool + '-' + candidate.version + '-' + path.basename(scratch));
  await rename(path.join(scratch,'runtime'),release);
  try {
    await linkAtomically(previous,original,scratch);
    await linkAtomically(active,path.join(release,candidate.binary),scratch);
  } catch (error) {
    await rm(release,{recursive:true,force:true});
    throw error;
  }
  report(tool,'updated',candidate.version);
}

if (process.platform !== 'linux' || !['x64','arm64'].includes(process.arch)) throw new Error('Managed CLI updates require 64-bit Linux.');
privateRuntimeDirectory(root);
for (const name of ['bin','previous','releases']) privateRuntimeDirectory(path.join(root,name));
const [operation = 'update', selected] = process.argv.slice(2);
if (!['update','status','rollback','resume'].includes(operation) || (selected && !tools.includes(selected as Tool)) ||
    (['rollback','resume'].includes(operation) && !selected) || process.argv.length > 4) throw new Error('Use update|status [codex|agy], or rollback|resume codex|agy.');
for (const tool of selected ? [selected as Tool] : tools) {
  const scratch = await mkdtemp(path.join(root,'.stage-'));
  try {
    const active = path.join(root,'bin',tool), paused = path.join(root,tool + '.paused');
    if (operation === 'status') report(tool,await fileExists(paused) ? 'paused' : 'active',await commandVersion(await realpath(active)));
    else if (operation === 'resume') { await rm(paused,{force:true}); report(tool,'resumed'); }
    else if (operation === 'rollback') {
      const prior = await realpath(path.join(root,'previous',tool));
      const version = await commandVersion(prior);
      if (!await coordinatorIdle()) throw new Error('Coordinator busy. Retry when current work finishes.');
      await writeFile(paused,'paused\n',{mode:0o600});
      await linkAtomically(active,prior,scratch);
      report(tool,'rolled-back',version);
    } else await update(tool,scratch);
  } catch (error) {
    // execFile errors can contain arbitrary CLI stderr. Only surface our own
    // metadata/validation errors and fixed stage context.
    const message = (error as {code?:unknown}).code ? 'Launcher or filesystem operation failed.' : (error as Error).message;
    console.error(JSON.stringify({tool,event:'failed',message}));
    process.exitCode = 1;
  } finally { await rm(scratch,{recursive:true,force:true}); }
}
