import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildVsix } from './vsix-writer.ts';
import { buildRoot as root, sourceRoot } from './build-root.ts';
import { compareDirectories, readJson, verifyVsix } from './release-files.ts';
import { verifyRuntime } from '../src/runtime-identity.ts';

const vscode = join(root, 'vscode');
const version = readJson(join(vscode, 'package.json')).version;
if (version !== readJson(join(sourceRoot, 'package.json')).version) throw new Error('VSIX and coordinator versions must match; rebuild the complete release.');
verifyRuntime(join(root, 'dist'), version);
compareDirectories(join(root, 'dist/web'), join(vscode, 'web'));

const bytes = buildVsix(vscode, 'product');
const notice = 'dist/THIRD_PARTY_NOTICES.md';
if (existsSync(join(root, 'dist/server.mjs')) || existsSync(join(root, notice))) {
    if (!existsSync(join(vscode, 'web/index.html'))) throw new Error('Missing extension UI.');
    if (!readFileSync(join(vscode, notice)).equals(readFileSync(join(root, notice))))
        throw new Error('VSIX notices differ from the verified runtime.');
}

const artifacts = join(root, 'artifacts');
await mkdir(artifacts, { recursive: true });
const staging = await mkdtemp(join(artifacts, '.pack-'));
try {
    const filename = 'yed1z-' + version + '.vsix';
    const candidate = join(staging, filename);
    await writeFile(candidate, bytes, { flag: 'wx', mode: 0o600 });
    await verifyVsix(root, candidate);
    await rename(candidate, join(artifacts, filename));
    process.stdout.write('Verified ' + join(artifacts, filename) + '\n');
} finally {
    await rm(staging, { recursive: true, force: true });
}
