import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { cp, mkdtemp, mkdir, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildRoot } from './build-root.ts';

// Exercise the shipped entrypoints, without loading source modules, node_modules,
// external providers, or an existing user's state. Also covers symlink releases.
const repository = await realpath(buildRoot);
const temporary = await mkdtemp(path.join(tmpdir(), 'yed1z-release-smoke-'));
const state = path.join(temporary, 'state');
const workspace = path.join(temporary, 'projects');
const release = path.join(temporary, 'current');
const payload = path.join(temporary, 'payload');
let server: ChildProcess | undefined;
let exited: Promise<number | null> | undefined;
try {
  await mkdir(workspace);
  await mkdir(payload);
  await cp(path.join(repository, 'dist'), path.join(payload, 'dist'), { recursive: true });
  const tsWorker=new Worker(path.join(payload,'dist/typescript-worker.cjs'),{workerData:{
    query:{file:'fixture.ts',mode:'diagnostics'},
    sources:[{path:'fixture.ts',text:'const a: number = "wrong";',sha256:createHash('sha256').update('const a: number = "wrong";').digest('hex')}],
    standardLibrary:await readFile(path.join(payload,'dist/typescript-libs/lib.es5.d.ts'),'utf8')
  },env:{}});
  try {
    const reply=await new Promise<{ok:boolean;data:{matches:Array<{code:number}>}}>((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(new Error('Bundled TypeScript worker timed out')),6000);
      tsWorker.once('message',value=>{clearTimeout(timeout);resolve(value);});
      tsWorker.once('error',error=>{clearTimeout(timeout);reject(error);});
    });
    assert.ok(reply.ok && reply.data.matches.some(d=>d.code===2322),'Standalone TS workspace diagnostics');
  } finally {await tsWorker.terminate();}

  await symlink(payload, release, 'dir');
  const cli = path.join(release, 'dist/cli.mjs');
  const init = spawnSync(process.execPath, [cli, 'init', '--name', 'Release smoke', '--state', state, '--workspace', workspace], { encoding: 'utf8' });
  assert.equal(init.status, 0, 'Bundled init must exit successfully.');
  const token = init.stdout.match(/Chiave di accesso[^\n]*: ([A-Za-z0-9_-]+)/)?.[1];
  assert.ok(token, 'Setup must return an initial key.');
  const repeated = spawnSync(process.execPath, [cli, 'init', '--state', state], { encoding: 'utf8' });
  assert.equal(repeated.status, 0);
  assert.match(repeated.stdout, /Chiave e dati preservati/);
  const configPath = path.join(state, 'config.json');
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  config.port = 0;
  config.telemetryIntervalMs = 300000;
  await writeFile(configPath, JSON.stringify(config), { mode: 0o600 });
  server = spawn(process.execPath, [path.join(release, 'dist/server.mjs')], {
    cwd: payload,
    env: { ...process.env, YED1Z_STATE_DIR: state },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  exited = new Promise(resolve => server!.once('exit', code => resolve(code)));
  let output = '';
  server.stderr?.resume();
  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Bundled server startup timed out.')), 10000);
    server!.once('error', error => { clearTimeout(timer); reject(error); });
    server!.once('exit', () => { clearTimeout(timer); reject(new Error('Bundled server exited before readiness.')); });
    server!.stdout!.on('data', data => {
      output += String(data);
      const match = output.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
  });
  const manifest=JSON.parse(await readFile(path.join(payload,'dist/build.json'),'utf8'));
  const health=await fetch(url+'/health');
  assert.match(manifest.artifactDigest,/^[a-f0-9]{64}$/);
  assert.equal(health.headers.get('x-yed1z-artifact'),manifest.artifactDigest);
  assert.equal((await health.json()).artifactDigest,manifest.artifactDigest);
  const dashboard = await fetch(url);
  assert.equal(dashboard.status, 200);
  const dashboardHtml = await dashboard.text();
  assert.match(dashboardHtml, /DUAL_STRIX_HALO_WORKSTATION_HUD/);
  assert.match(dashboardHtml, /href="\/control"/);
  assert.match(dashboardHtml, /src="\/static\/app\.js/);
  assert.match(dashboard.headers.get('content-security-policy') ?? '', /script-src 'self' 'unsafe-inline'/);
  for (const alias of ['/index.html', '/cockpit/classic']) {
    const response = await fetch(url + alias);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), dashboardHtml);
  }
  for (const route of ['/control', '/control/', '/control/index.html']) {
    const response = await fetch(url + route);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-security-policy') ?? '', /script-src 'self';/);
    assert.match(await response.text(), /src="\/assets\/app\.js\?v=[a-f0-9]{16}"/);
  }
  const sharedLogo = await readFile(path.join(repository, 'vscode/web/logo.png'));
  const logoVersion = createHash('sha256').update(sharedLogo).digest('hex').slice(0, 16);
  assert.equal(sharedLogo[25], 6, 'The shared PNG must carry an alpha channel');
  for (const page of ['/', '/control', '/cockpit']) {
    const html = await (await fetch(url + page)).text();
    assert.match(html, /<title>[^<]*OMNIREIN/, `OMNIREIN title on ${page}`);
    const favicon = html.match(/href="\/assets\/logo\.png\?v=([a-f0-9]{16})"/)?.[1];
    assert.equal(favicon, logoVersion, `Shared favicon on ${page}`);
    const assets = [...html.matchAll(/(?:src|href)="(\/(?:assets|static)\/[\w.-]+\.(?:js|css)\?v=([a-f0-9]{16}))"/g)];
    assert.equal(assets.length, page === '/' ? 3 : 2, `Versioned JS and CSS on ${page}`);
    for (const [, asset, version] of assets) {
      const response = await fetch(url + asset);
      assert.equal(response.status, 200);
      const bytes = Buffer.from(await response.arrayBuffer());
      assert.equal(createHash('sha256').update(bytes).digest('hex').slice(0, 16), version);
    }
  }
  const logo = await fetch(url + '/assets/logo.png');
  assert.equal(logo.status, 200);
  assert.equal(logo.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await logo.arrayBuffer()), sharedLogo);
  const head = await fetch(url, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal((await head.arrayBuffer()).byteLength, 0);
  for (const page of ['/cockpit','/assets/cockpit.js','/static/style.css','/static/app.js','/static/assets/strix_halo_dual_cluster.jpg','/static/assets/strix_halo_die_schematic.jpg']) {
    const response = await fetch(url+page); assert.equal(response.status,200,page); await response.arrayBuffer();
  }
  const downloadPath = '/downloads/chatLanguageModels.json';
  const download = await fetch(url + downloadPath);
  assert.equal(download.status, 200);
  assert.match(download.headers.get('content-type') ?? '', /^application\/json/);
  assert.equal(download.headers.get('content-disposition'), 'attachment; filename="chatLanguageModels.json"');
  const [editorGroup] = await download.json();
  assert.equal(editorGroup.vendor, 'customendpoint');
  assert.equal(Object.hasOwn(editorGroup,'apiKey'), false);
  const exampleGroups = await (await fetch(url + '/examples/vscode-local-models.json')).json();
  assert.deepEqual(editorGroup.models, exampleGroups.flatMap((group: {models: unknown[]}) => group.models));
  assert.deepEqual(new Set(editorGroup.models.map((m: {id: string}) => m.id)), new Set([
    'qwen38-uncensored-gufo','ds41-abliterated-q2-imatrix','qwen38-strata-100tps','ds41-strata-cuda',
    'glm-5.3-flash','glm-5.3-flash-abliterated'
  ]));
  const headDownload = await fetch(url + downloadPath, { method: 'HEAD' });
  assert.equal(headDownload.status, 200);
  assert.equal(headDownload.headers.get('content-disposition'), download.headers.get('content-disposition'));
  assert.equal((await headDownload.arrayBuffer()).byteLength, 0);
  const asset = await fetch(url + '/assets/app.js');
  assert.equal(asset.status, 200);
  assert.ok((await asset.text()).length > 10000);
  assert.equal((await fetch(url + '/api/health')).status, 200);
  const guest = await fetch(url + '/api/bootstrap');
  assert.equal(guest.status, 200);
  const guestState = await guest.json();
  assert.equal(guestState.user.id, 'guest');
  assert.deepEqual(guestState.accounts, []);
  assert.deepEqual(guestState.conversations, []);
  assert.equal((await fetch(url + '/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Unauthorized' }) })).status, 401);
  const login = await fetch(url + '/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify({ token })
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie);
  const bootstrap = await fetch(url + '/api/bootstrap', { headers: { Cookie: cookie } });
  assert.equal(bootstrap.status, 200);
  const initial = await bootstrap.json();
  assert.equal(initial.user.name, 'Release smoke');
  const folder = initial.projects[0].workspace;
  assert.ok(folder.startsWith('yed1z-lab/workspaces/'+initial.user.id+'/'));
  assert.equal((await stat(path.join(workspace,folder))).isDirectory(),true);
  assert.equal(initial.workspaces[0].ownerId,initial.user.id);
  const project = await fetch(url + '/api/projects', {
    method: 'POST', headers: { Cookie: cookie, Origin: url, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Prepared through bundled server', targetId: 'coordinator', workspace: 'smoke-project' })
  });
  assert.equal(project.status, 201);
  assert.equal((await stat(path.join(workspace, 'smoke-project'))).isDirectory(), true);
  server.kill('SIGTERM');
  const closeTimer = setTimeout(() => server?.kill('SIGKILL'), 5000);
  try { assert.equal(await exited, 0, 'Bundled server must shut down cleanly.'); }
  finally { clearTimeout(closeTimer); }
  server = undefined;
  process.stdout.write('Release smoke PASS: bundled CLI + symlink startup + setup preservation + HTTP/CSP/assets + cookie login + authorization + project workspace + graceful shutdown.\n');
} finally {
  if (server) { server.kill('SIGKILL'); await exited; }
  await rm(temporary, { recursive: true, force: true });
}
