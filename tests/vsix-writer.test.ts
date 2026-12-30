import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { inflateRawSync } from 'node:zlib';
import { sourceRoot } from '../scripts/build-root.ts';
import { readJson, verifyVsix } from '../scripts/release-files.ts';
import { buildVsix } from '../scripts/vsix-writer.ts';

function fixture(t: TestContext, probe = false) {
    const root = mkdtempSync(join(tmpdir(), 'yed1z-vsix-'));
    t.after(() => rmSync(root, { force: true, recursive: true }));
    const dir = join(root, 'vscode');
    mkdirSync(dir);
    const put = (file: string, value: string) => writeFileSync(join(dir, file), value);
    put('LICENSE.md', 'License');
    put('README.md', 'Extension readme');
    if (probe) {
        put('package.json', JSON.stringify({
            name: 'rc4-workspace-probe', version: '0.0.1', publisher: 'yed1z-qa', description: 'Offline probe',
            main: './extension.cjs', engines: { vscode: '^1.95.0' }, activationEvents: ['onStartupFinished', '*'],
            extensionKind: ['workspace'], capabilities: { untrustedWorkspaces: { supported: true }, virtualWorkspaces: { supported: true } },
        }));
        put('extension.cjs', 'module.exports = {};');
    } else {
        for (const name of ['dist', 'media', 'web']) mkdirSync(join(dir, name));
        for (const name of ['.vscodeignore', 'package.json']) copyFileSync(join(sourceRoot, 'vscode', name), join(dir, name));
        for (const name of ['dist/extension.cjs', 'dist/THIRD_PARTY_NOTICES.md', 'web/app.js', 'web/logo.png', 'media/icon.svg']) put(name, name);
    }
    return { root, dir, put };
}

// Generated XML has inline sizes. Read it directly and check the fixed header.
function metadata(bytes: Buffer) {
    let at = 0;
    return ['[Content_Types].xml', 'extension.vsixmanifest'].map(expected => {
        assert.equal(bytes.readUInt32LE(at), 0x04034b50);
        assert.equal(bytes.readUInt16LE(at + 6), 0x800);
        assert.equal(bytes.readUInt32LE(at + 10), 0x28210000);
        const size = bytes.readUInt32LE(at + 18);
        const name = bytes.readUInt16LE(at + 26);
        assert.equal(bytes.subarray(at + 30, at + 30 + name).toString(), expected);
        at += 30 + name + size;
        return inflateRawSync(bytes.subarray(at - size, at)).toString();
    });
}

test('product ZIP is reproducible and preserves payload bytes, notices and escaped metadata', async t => {
    const { root, dir, put } = fixture(t);
    const pkg = readJson(join(dir, 'package.json'));
    put('package.json', JSON.stringify({ ...pkg, description: 'Text <ordered> & "safe"', version: '2.1.0-rc.3' }));
    const first = buildVsix(dir, 'product');
    chmodSync(join(dir, 'LICENSE.md'), 0o600);
    assert.deepEqual(buildVsix(dir, 'product'), first);
    const archive = join(root, 'fixture.vsix');
    writeFileSync(archive, first);
    await verifyVsix(root, archive);
    const [types, manifest] = metadata(first);
    assert.match(types, /Extension="\.cjs" ContentType="application\/octet-stream"/);
    assert.match(manifest, /Id="haloforge" Version="2.1.0-rc.3" Publisher="funboy"/);
    assert.match(manifest, /Text &lt;ordered&gt; &amp; &quot;safe&quot;/);
    assert.match(manifest, /<Icon>extension\/web\/logo.png<\/Icon>/);
});

test('workspace probe retains a separate identity and needs no product assets', t => {
    const { dir } = fixture(t, true);
    const [types, manifest] = metadata(buildVsix(dir, 'probe'));
    assert.match(manifest, /Id="rc4-workspace-probe" Version="0.0.1" Publisher="yed1z-qa"/);
    assert.match(manifest, /ExtensionKind" Value="workspace"/);
    assert.doesNotMatch(manifest, /<Icon>|haloforge/);
    assert.doesNotMatch(types, /image\//);
    assert.throws(() => buildVsix(dir, 'product'));
});

test('extension packaging rejects unsupported execution settings, missing notices and unlisted files', t => {
    const { dir, put } = fixture(t);
    const pkg = readJson(join(dir, 'package.json'));
    for (const change of [{ main: '../other.js' }, { scripts: {} }, { version: '../bad' }, { description: 'bad\u0000xml' },
        { publisher: 'unknown' }, { icon: 'https://example.invalid/icon.png' }, { activationEvents: ['*'] }]) {
        put('package.json', JSON.stringify({ ...pkg, ...change }));
        assert.throws(() => buildVsix(dir, 'product'));
    }
    put('package.json', JSON.stringify(pkg));
    put('web/unlisted.js', 'other');
    assert.throws(() => buildVsix(dir, 'product'), /Unsupported VSIX member/);
    rmSync(join(dir, 'web/unlisted.js'));
    rmSync(join(dir, 'dist/THIRD_PARTY_NOTICES.md'));
    put('web/index.html', 'index');
    assert.throws(() => buildVsix(dir, 'product'), /third-party notices/);
});

test('extension packaging rejects file aliases', { skip: process.platform === 'win32' }, t => {
    const { dir } = fixture(t, true);
    rmSync(join(dir, 'README.md'));
    symlinkSync('LICENSE.md', join(dir, 'README.md'));
    assert.throws(() => buildVsix(dir, 'probe'), /Invalid VSIX input/);
});
