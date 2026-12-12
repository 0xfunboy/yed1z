import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runtimeIdentity } from '../src/runtime-identity.ts';
import { sourceRoot } from '../scripts/build-root.ts';
import { checkDestination, inspectBuild, readJson, verifyVsix } from '../scripts/release-files.ts';
import { repositoryHashes, verifyReceipt, verifyRelease } from '../scripts/verify-release.ts';

function temporary(t: test.TestContext) {
    const dir = mkdtempSync(join(tmpdir(), 'yed1z-qualification-test-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

function receipt(build: Awaited<ReturnType<typeof inspectBuild>>, revision = 'a'.repeat(40), tree = 'b'.repeat(40)) {
    const tests = { tests: 3, pass: 3, fail: 0, skipped: 0, todo: 0, cancelled: 0 };
    const evidenceDirectory = 'release/evidence/fixture', detail = evidenceDirectory + '/validation.json';
    const manifest = {
        ...build, sourceRevision: revision, sourceTree: tree, revision, qualificationRevision: revision,
        sourceHistory: { head: revision }, buildManifest: 'dist/build.json', completeHashes: 'release/SHA256SUMS',
        artifactPublication: { sourceCommit: revision, runtimeArtifactDigest: build.runtimeArtifactDigest },
        validation: { tests, detail, smokePassed: true, vsixPackaged: true },
        qualificationScope: 'fixture', limits: ['Synthetic only'], evidenceDirectory, evidence: [detail], verification: detail,
        deployment: { status: 'qualified', verificationRecordedAfterPublication: false },
    };
    const report = {
        ...build, scope: 'fixture', sourceRevision: revision, sourceTree: tree, sourceTests: tests, qualifiedAt: new Date().toISOString(),
        smokePassed: true, vsixPackaged: true, declaredLimits: manifest.limits,
    };
    return { manifest, report };
}

test('release receipt binds the current artifacts, tests, observed service digests and live web providers', () => {
    const build = { runtimeArtifactDigest: 'a'.repeat(64), vsixSha256: 'b'.repeat(64), vsixBytes: 120,
        node: process.version, version: '1.0', runtimeFiles: 12, vsix: 'artifacts/demo.vsix' };
    const { manifest, report } = receipt(build);
    const validate = (changes = {}, proof = {}) => verifyReceipt({ ...manifest, ...changes }, { ...report, ...proof }, build, manifest.sourceTree);
    validate();
    for (const key of ['sourceRevision', 'sourceTree', 'runtimeArtifactDigest', 'vsixSha256', 'vsixBytes', 'sourceTests', 'smokePassed', 'vsixPackaged']) {
        assert.throws(() => validate({}, { [key]: 'obsolete' }));
    }
    const live = { deployment: { status: 'qualified-live', verificationRecordedAfterPublication: true } };
    const observation = { serviceActive: true, localHealthDigest: build.runtimeArtifactDigest, publicHealthDigest: build.runtimeArtifactDigest };
    assert.throws(() => validate(live), /service verification/);
    assert.throws(() => validate(live, { liveProductionVerification: { ...observation, publicHealthDigest: 'old' } }), /publicHealthDigest/);
    validate(live, { liveProductionVerification: observation });
    const web = { webQualification: {
        evidenceSourceRevision: manifest.revision, evidenceArtifactDigest: build.runtimeArtifactDigest,
        nativeQualifiedProviders: ['codex'], nativeQualifiedCount: 1, nativeRequestedCount: 1, liveRerunOnSuccessor: true,
    } };
    const check = { provider: 'codex', passed: true, mode: 'live', query: 'example', observedAt: report.qualifiedAt, sourceCount: 1 };
    assert.throws(() => validate(web), /Missing live web receipt/);
    assert.throws(() => validate(web, { nativeWebChecks: [{ ...check, mode: 'fixture' }] }), /Missing live web receipt/);
    validate(web, { nativeWebChecks: [check] });
});

test('unexpected files in a reused build destination are preserved and block publication', t => {
    const root = temporary(t);
    const original = join(root, 'dist/legacy.json');
    mkdirSync(join(root, 'dist'));
    mkdirSync(join(root, 'stage/dist'), { recursive: true });
    writeFileSync(original, 'preserve');
    assert.throws(() => checkDestination(join(root, 'stage'), root, ['dist']), /legacy\.json/);
    assert.equal(readFileSync(original, 'utf8'), 'preserve');
    symlinkSync(join(root, 'dist'), join(root, 'vscode'), 'dir');
    assert.throws(() => checkDestination(join(root, 'stage'), root, ['vscode/web']), /Unexpected output link/);
});

test('an isolated Git fixture verifies actual VSIX bytes, source tree, tracked inventory and receipt together', async t => {
    const dir = temporary(t), root = join(dir, 'fixture'), second = join(dir, 'repeat');
    mkdirSync(root);
    const git = (...args: string[]) => execFileSync('git', args, {
        cwd: root, encoding: 'utf8', env: { HOME: dir, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1' },
    }).trim();
    git('init', '--quiet');
    for (const name of ['dist/web', 'vscode/web', 'vscode/dist', 'release/evidence/fixture'])
        mkdirSync(join(root, name), { recursive: true });
    for (const name of ['package.json', '.vscodeignore', 'media', 'README.md', 'LICENSE.md'])
        cpSync(join(sourceRoot, 'vscode', name), join(root, 'vscode', name), { recursive: true });
    writeFileSync(join(root, 'package.json'), '{}');
    git('add', '-f', 'package.json', 'vscode');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Fixture');
    const revision = git('rev-parse', 'HEAD'), tree = git('rev-parse', 'HEAD^{tree}');
    writeFileSync(join(root, 'vscode/dist/extension.cjs'), 'module.exports = {};');
    for (const folder of ['dist/web', 'vscode/web']) {
        writeFileSync(join(root, folder, 'app.js'), 'fixture');
        cpSync(join(sourceRoot, 'web/logo.png'), join(root, folder, 'logo.png'));
    }
    const version = readJson(join(sourceRoot, 'package.json')).version;
    writeFileSync(join(root, 'dist/build.json'), JSON.stringify({ ...runtimeIdentity(join(root, 'dist')), version, node: process.version }));
    execFileSync(process.execPath, [join(sourceRoot, 'scripts/package-vsix.ts')], {
        cwd: dir, env: { ...process.env, YED1Z_BUILD_DIR: root }, stdio: 'pipe',
    });
    const build = await inspectBuild(root);
    const { manifest, report } = receipt(build, revision, tree);
    writeFileSync(join(root, 'release/manifest.json'), JSON.stringify(manifest));
    writeFileSync(join(root, manifest.verification), JSON.stringify(report));
    writeFileSync(join(root, 'release/SHA256SUMS'), '');
    git('add', '-f', '.');
    writeFileSync(join(root, 'release/SHA256SUMS'), repositoryHashes(root).sums);
    for (const name of ['artifacts', 'dist', 'vscode']) cpSync(join(root, name), join(second, name), { recursive: true });
    assert.equal((await verifyRelease(root, second)).sourceRevision, revision);
    writeFileSync(join(root, 'release/SHA256SUMS'), '');
    await assert.rejects(verifyRelease(root, second), /hashes differ/);
    writeFileSync(join(root, manifest.verification), JSON.stringify({ ...report, sourceRevision: '0'.repeat(40) }));
    await assert.rejects(verifyRelease(root, second), /Validation receipt: sourceRevision/);
    writeFileSync(join(second, 'vscode/web/app.js'), 'wrong!!');
    await assert.rejects(verifyVsix(second, join(second, build.vsix)), /Wrong VSIX bytes/);
});
