import { runtimeIdentity } from '../src/runtime-identity.ts';
import { build as bundle, type BuildOptions } from 'esbuild';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { checkDestination, extensionFiles } from './release-files.ts';
import { buildRoot as outputRoot, sourceRoot as root } from './build-root.ts';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Keep dependency module names relative to the checkout. Resolving a shared
// node_modules symlink would embed the build machine's directory layout in
// the runtime and VSIX, changing both digests for identical sources.
const build = (options: BuildOptions) => bundle({ ...options, preserveSymlinks: true });

const buildRoot = await mkdtemp(path.join(tmpdir(), 'yed1z-build-'));
try {
await mkdir(path.join(buildRoot,'dist/web'),{recursive:true});await mkdir(path.join(buildRoot,'vscode/dist'),{recursive:true});
await cp(path.join(root,'static'),path.join(buildRoot,'dist/classic'),{recursive:true});
// Index the same API contracts that ship with the repository. Plain data keeps
// the reference accessible inside a VS Code webview with network access disabled.
const manualApi = new Map<string, { description: string; rc2: boolean }>();
for (const file of ['RIFERIMENTO-FUNZIONI.md', 'WORKSPACE-GIT.md', 'WORKBENCH-SERVER-2026-11-30.md', 'API.md']) {
  const markdown = await readFile(path.join(root, 'docs', file), 'utf8');
  const content = file === 'API.md' ? markdown.split('## Nuove API RC2')[1] ?? '' : markdown;
  for (const line of content.split('\n')) {
    const row = /^\| `?((?:GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS) [^|]+?)`? \| (.+?) \|$/.exec(line);
    if (row) manualApi.set(row[1].replaceAll('`', ''), { description: row[2].replaceAll('`', ''), rc2: file === 'API.md' });
  }
}
await Promise.all([
  ...['studio3d','studioshot'].map(tool=>build({absWorkingDir:root,entryPoints:[path.join(root,'ops',tool,'main.ts')],outfile:path.join(buildRoot,'dist',tool+'.mjs'),bundle:true,platform:'node',format:'esm',target:'node24'})),
  build({absWorkingDir:root,entryPoints:[path.join(root,'scripts/update-native-runtimes.ts')],outfile:path.join(buildRoot,'dist/update-native-runtimes.mjs'),bundle:true,platform:'node',format:'esm',target:'node22'}),
  build({absWorkingDir:root,entryPoints:[path.join(root,'web/classic-hud.ts')],outfile:path.join(buildRoot,'dist/classic/hud.js'),bundle:true,platform:'browser',format:'iife',globalName:'ClassicHud',target:'es2022'}),
  build({absWorkingDir:root,entryPoints:[path.join(root,'src/node-bridge.ts')],outfile:path.join(buildRoot,'dist/node-bridge.mjs'),bundle:true,platform:'node',format:'esm',target:'node24',sourcemap:false}),
  build({absWorkingDir:root,entryPoints:[path.join(root,'web/cockpit.ts')],outfile:path.join(buildRoot,'dist/web/cockpit.js'),bundle:true,platform:'browser',format:'iife',target:'es2022'}),
  build({absWorkingDir:root,entryPoints:[path.join(root,'src/execution/typescript-worker.ts')],outfile:path.join(buildRoot,'dist/typescript-worker.cjs'),bundle:true,minify:true,platform:'node',format:'cjs',target:'node24',sourcemap:false}),
  build({absWorkingDir:root,entryPoints:[path.join(root,'src/server.ts')],outfile:path.join(buildRoot,'dist/server.mjs'),bundle:true,platform:'node',format:'esm',target:'node24',sourcemap:false}),
  build({absWorkingDir:root,entryPoints:[path.join(root,'src/cli.ts')],outfile:path.join(buildRoot,'dist/cli.mjs'),bundle:true,platform:'node',format:'esm',target:'node24',sourcemap:false}),
  build({absWorkingDir:root,entryPoints:[path.join(root,'src/execution/runner-entry.ts')],outfile:path.join(buildRoot,'dist/runner.mjs'),bundle:true,platform:'node',format:'esm',target:'node24',sourcemap:false}),
  build({absWorkingDir:root,entryPoints:[path.join(root,'web/app.ts')],define:{__YED1Z_MANUAL_API__:JSON.stringify(Object.fromEntries(manualApi))},outfile:path.join(buildRoot,'dist/web/app.js'),bundle:true,platform:'browser',format:'iife',target:'es2022',sourcemap:false}),
  build({absWorkingDir:root,entryPoints:[path.join(root,'vscode/src/extension.ts')],outfile:path.join(buildRoot,'vscode/dist/extension.cjs'),bundle:true,platform:'node',format:'cjs',target:'node20',external:['vscode'],sourcemap:false})
]);
await mkdir(path.join(buildRoot,'dist/native-http'),{recursive:true});
for (const file of ['legacy_entry.py','yed1z_native_ingress.py'])
  await cp(path.join(root,'integrations/native-http',file),path.join(buildRoot,'dist/native-http',file));
await mkdir(path.join(buildRoot,'dist/typescript-libs'),{recursive:true});
const typescriptPackage=path.join(path.dirname(fileURLToPath(import.meta.resolve('typescript'))),'..');
for(const file of ['lib/lib.es5.d.ts','LICENSE.txt','ThirdPartyNoticeText.txt'])
  await cp(path.join(typescriptPackage,file),path.join(buildRoot,'dist/typescript-libs',path.basename(file)));
for(const file of ['index.html','style.css','favicon.svg','logo.png','cockpit.html','cockpit.css'])await cp(path.join(root,'web',file),path.join(buildRoot,'dist/web',file));
const styles = await Promise.all([
    'style.css', 'manual.css', 'workspace-git.css', 'control-room.css', 'composer-shortcuts.css',
    'project-shell.css', 'project-pages.css', 'project-journey.css', 'chat/status-dialog.css', 'workbench/folder-view.css',
    'workbench/image-preview.css', 'workbench/source-view.css', 'settings-tools.css', 'settings.css'
].map(file => readFile(path.join(root, 'web', file), 'utf8')));
const logoVersion = createHash('sha256').update(await readFile(path.join(buildRoot, 'dist/web/logo.png'))).digest('hex').slice(0, 16);
await writeFile(path.join(buildRoot, 'dist/web/style.css'), styles.join('\n').replaceAll("url('./logo.png')", `url('./logo.png?v=${logoVersion}')`));
await cp(path.join(root, 'web/manual-images'), path.join(buildRoot, 'dist/web'), { recursive: true });
// Browsers and the CDN cache each JS/CSS URL independently of its HTML page.
for (const page of ['web/index.html', 'web/cockpit.html', 'classic/index.html']) {
  const filename = path.join(buildRoot, 'dist', page);
  let html = (await readFile(filename, 'utf8')).replaceAll('="/assets/logo.png"', `="/assets/logo.png?v=${logoVersion}"`);
  const assets = html.matchAll(/(href|src)="(\/(?:assets|static)\/([\w.-]+\.(?:js|css)))(?:\?[^"]*)?"/g);
  for (const [reference, attribute, url, name] of assets) {
    const bytes = await readFile(path.join(path.dirname(filename), name));
    const version = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
    html = html.replace(reference, `${attribute}="${url}?v=${version}"`);
  }
  await writeFile(filename, html);
}
await cp(path.join(root,'examples/vscode-local-models.json'),path.join(buildRoot,'dist/vscode-local-models.json'));
await cp(path.join(buildRoot,'dist/web'),path.join(buildRoot,'vscode/web'),{recursive:true});
for (const file of ['package.json', 'README.md', '.vscodeignore', 'media'])
  await cp(path.join(root, 'vscode', file), path.join(buildRoot, 'vscode', file), { recursive: true });
await cp(path.join(root,'LICENSE.md'),path.join(buildRoot,'vscode/LICENSE.md'));
await cp(path.join(root,'THIRD_PARTY_NOTICES.md'),path.join(buildRoot,'dist/THIRD_PARTY_NOTICES.md'));
await cp(path.join(root,'THIRD_PARTY_NOTICES.md'),path.join(buildRoot,'vscode/dist/THIRD_PARTY_NOTICES.md'));
const manifest=JSON.parse(await readFile(path.join(root,'package.json'),'utf8'));
await writeFile(path.join(buildRoot,'dist/build.json'),JSON.stringify({...runtimeIdentity(path.join(buildRoot,'dist')),version:manifest.version,node:process.version,language:'TypeScript',entrypoints:['server.mjs','cli.mjs','runner.mjs','node-bridge.mjs','typescript-worker.cjs']},null,2)+'\n');
const inPlace = path.resolve(root) === outputRoot;
const names = ['dist', ...(inPlace ? ['dist', 'web', 'LICENSE.md'] : extensionFiles).map(name => 'vscode/' + name)];
checkDestination(buildRoot, outputRoot, names);
for (const name of names) await cp(path.join(buildRoot, name), path.join(outputRoot, name), { recursive: true });
if (inPlace) await cp(path.join(buildRoot, 'dist/classic/hud.js'), path.join(root, 'static/hud.js'));
} finally {
  await rm(buildRoot, {recursive:true, force:true});
}
process.stdout.write('Build server, CLI, runner SSH, web e VS Code completata.\n');
