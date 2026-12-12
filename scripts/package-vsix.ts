import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { chmod, copyFile, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { buildRoot as root, sourceRoot } from './build-root.ts';
import { compareDirectories, extensionFiles, readJson, regularFiles, verifyVsix } from './release-files.ts';
import { verifyRuntime } from '../src/runtime-identity.ts';

const require = createRequire(import.meta.url);
const binary = resolve(dirname(require.resolve('@vscode/vsce/package.json')), 'vsce');
const vscode = join(root, 'vscode');
const version = readJson(join(vscode, 'package.json')).version;
if (version !== readJson(join(sourceRoot, 'package.json')).version) throw new Error('VSIX and coordinator versions must match; rebuild the complete release.');
verifyRuntime(join(root, 'dist'), version);
compareDirectories(join(root, 'dist/web'), join(vscode, 'web'));

const artifacts = join(root, 'artifacts');
await mkdir(artifacts, { recursive: true });
const staging = await mkdtemp(join(artifacts, '.pack-'));
try {
    // vsce records file modes, local ZIP dates and sorted file names. Stage copies
    // to normalize these inputs without modifying the checkout or editor settings.
    const cwd = join(staging, 'vscode');
    for (const file of regularFiles(vscode, extensionFiles)) {
        const output = join(cwd, file);
        await mkdir(dirname(output), { recursive: true });
        await copyFile(join(vscode, file), output);
        await chmod(output, 0o644);
    }
    const filename = 'yed1z-' + version + '.vsix';
    const candidate = join(staging, filename);
    execFileSync(process.execPath, [binary, 'package', '--no-dependencies', '--no-rewrite-relative-links',
        '--allow-missing-repository', '--out', candidate], {
        cwd, stdio: 'inherit',
        env: { ...process.env, TZ: 'UTC', LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8', SOURCE_DATE_EPOCH: '946684800' }
    });
    await verifyVsix(root, candidate);
    await rename(candidate, join(artifacts, filename));
    process.stdout.write('Verified ' + join(artifacts, filename) + '\n');
} finally {
    await rm(staging, { recursive: true, force: true });
}
