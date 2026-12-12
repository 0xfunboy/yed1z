import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { buffer } from 'node:stream/consumers';
import { verifyRuntime } from '../src/runtime-identity.ts';

export const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
export const readJson = (filename: string) => JSON.parse(readFileSync(filename, 'utf8'));
export const extensionFiles = ['package.json', '.vscodeignore', 'README.md', 'LICENSE.md', 'media', 'web', 'dist'];

export function regularFiles(root: string, names: string[] = ['.']): string[] {
    const files: string[] = [];
    function visit(name: string) {
        const path = join(root, name);
        const info = lstatSync(path);
        if (info.isDirectory()) {
            for (const child of readdirSync(path)) visit(name === '.' ? child : name + '/' + child);
        } else {
            assert(info.isFile(), 'Unexpected release entry: ' + path);
            files.push(name);
        }
    }
    names.forEach(visit);
    return files.sort();
}

// Never remove an existing output tree or silently carry yesterday's assets forward.
export function checkDestination(stage: string, destination: string, names: string[]) {
    for (const name of names) {
        let target = destination;
        for (const part of name.split('/')) {
            target = join(target, part);
            const info = lstatSync(target, { throwIfNoEntry: false });
            assert(!info?.isSymbolicLink(), 'Unexpected output link: ' + target);
        }
        if (!lstatSync(target, { throwIfNoEntry: false })) continue;
        const expected = new Set(regularFiles(stage, [name]));
        for (const file of regularFiles(destination, [name])) {
            assert(expected.has(file), 'Unexpected output ' + join(destination, file) + '. Choose a clean YED1Z_BUILD_DIR.');
        }
    }
}

export function compareDirectories(first: string, second: string) {
    const names = regularFiles(first);
    assert.deepEqual(regularFiles(second), names, 'Different inventories: ' + first + ' and ' + second);
    for (const name of names) {
        assert(readFileSync(join(first, name)).equals(readFileSync(join(second, name))), 'Different bytes: ' + name);
    }
}

type ZipEntry = { fileName: string; uncompressedSize: number };
type Archive = {
    eachEntry(): AsyncIterable<ZipEntry>;
    openReadStreamPromise(entry: ZipEntry): Promise<NodeJS.ReadableStream>;
    close(): void;
};
const { openPromise } = createRequire(import.meta.url)('yauzl') as { openPromise(path: string): Promise<Archive> };

export async function verifyVsix(root: string, archive: string) {
    const folder = join(root, 'vscode');
    const expected = new Map(regularFiles(folder, extensionFiles).filter(name => name !== '.vscodeignore')
        .map(name => ['extension/' + (name === 'README.md' ? 'readme.md' : name), name]));
    const metadata = new Set(['extension.vsixmanifest', '[Content_Types].xml']);
    const zip = await openPromise(archive);
    try {
        for await (const entry of zip.eachEntry()) {
            if (metadata.delete(entry.fileName)) {
                assert(entry.uncompressedSize > 0, 'Empty VSIX metadata: ' + entry.fileName);
                continue;
            }
            const file = expected.get(entry.fileName);
            assert(file, 'Unexpected or duplicate VSIX entry: ' + entry.fileName);
            const bytes = readFileSync(join(folder, file));
            assert.equal(entry.uncompressedSize, bytes.length, 'Wrong VSIX size: ' + file);
            assert(bytes.equals(await buffer(await zip.openReadStreamPromise(entry))), 'Wrong VSIX bytes: ' + file);
            expected.delete(entry.fileName);
        }
        assert.equal(expected.size + metadata.size, 0, 'Missing VSIX entries: ' + [...expected.keys(), ...metadata].join(', '));
    } finally { zip.close(); }
}

export async function inspectBuild(root: string) {
    const build = readJson(join(root, 'dist/build.json'));
    const runtimeArtifactDigest = verifyRuntime(join(root, 'dist'), build.version);
    const version = readJson(join(root, 'vscode/package.json')).version;
    assert.equal(build.version, version, 'Inconsistent extension and runtime versions');
    compareDirectories(join(root, 'dist/web'), join(root, 'vscode/web'));
    const vsix = 'artifacts/yed1z-' + version + '.vsix';
    await verifyVsix(root, join(root, vsix));
    const bytes = readFileSync(join(root, vsix));
    return {
        version, runtimeArtifactDigest, runtimeFiles: build.files.length, node: build.node,
        vsix, vsixBytes: bytes.length, vsixSha256: sha256(bytes),
    };
}
