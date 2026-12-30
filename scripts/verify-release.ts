import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { sourceRoot, buildRoot } from './build-root.ts';
import { compareDirectories, inspectBuild, readJson, sha256 } from './release-files.ts';

type Build = Awaited<ReturnType<typeof inspectBuild>>;
type RecordFile = ReturnType<typeof readJson>;
const completeHashes = 'release/SHA256SUMS';
const git = (root: string, ...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 8 << 20 });

export function repositoryHashes(root: string) {
    const files = git(root, 'ls-files', '-z').split('\0').filter(name => name && name !== completeHashes);
    const lines = files.map(name => {
        assert(!/[\r\n\\]/.test(name) && lstatSync(join(root, name)).isFile(), 'Invalid release entry: ' + name);
        return sha256(readFileSync(join(root, name))) + '  ' + name + '\n';
    });
    return { files, sums: lines.join('') };
}

export function verifyReceipt(manifest: RecordFile, report: RecordFile, build: Build, tree: string) {
    const revision = manifest.sourceRevision;
    assert.match(revision, /^[0-9a-f]{40}$/);
    assert.match(tree, /^[0-9a-f]{40}$/);
    for (const key of ['revision', 'qualificationRevision']) assert.equal(manifest[key], revision, 'Manifest: ' + key);
    assert.equal(manifest.sourceTree, tree, 'Manifest source tree');
    assert.equal(manifest.sourceHistory.head, revision, 'Git source history');
    assert.equal(manifest.artifactPublication.sourceCommit, revision, 'Publication source');
    assert.equal(manifest.artifactPublication.runtimeArtifactDigest, build.runtimeArtifactDigest, 'Publication digest');
    assert.equal(manifest.buildManifest, 'dist/build.json');
    assert.equal(manifest.completeHashes, completeHashes);
    for (const [key, value] of Object.entries(build)) assert.equal(manifest[key], value, 'Manifest: ' + key);
    const { runtimeArtifactDigest, vsixSha256, vsixBytes } = build;
    for (const [key, value] of Object.entries({ sourceRevision: revision, sourceTree: tree, runtimeArtifactDigest, vsixSha256, vsixBytes }))
        assert.equal(report[key], value, 'Validation receipt: ' + key);
    assert.equal(report.scope, manifest.qualificationScope, 'Qualification scope');
    assert(typeof report.scope === 'string' && report.scope.trim().length && Number.isFinite(Date.parse(report.qualifiedAt)), 'Incomplete qualification receipt');
    assert.deepEqual(report.declaredLimits, manifest.limits, 'Declared limits');
    assert(Array.isArray(manifest.limits), 'Missing qualification limits');
    const tests = report.sourceTests;
    assert.deepEqual(tests, manifest.validation.tests, 'Test counts');
    assert(Number.isSafeInteger(tests.tests) && tests.tests > 0 && tests.pass === tests.tests, 'Incomplete tests');
    for (const key of ['fail', 'cancelled', 'skipped', 'todo']) assert.equal(tests[key], 0, 'Tests: ' + key);
    for (const key of ['smokePassed', 'vsixPackaged']) {
        assert.equal(report[key], true, 'Validation receipt: ' + key);
        assert.equal(manifest.validation[key], true, 'Manifest: ' + key);
    }
    if (report.previousArtifactDigest !== undefined)
        assert.equal(report.previousArtifactDigest, manifest.deployment.previousDigest, 'Rollback digest');
    const live = manifest.deployment.status === 'qualified-live';
    assert(live || manifest.deployment.status === 'qualified', 'Unknown deployment status');
    assert.equal(manifest.deployment.verificationRecordedAfterPublication, live, 'Deployment evidence status');
    if (live) {
        const observed = report.liveProductionVerification;
        assert.equal(observed?.serviceActive, true, 'Live service verification missing');
        for (const key of ['localHealthDigest', 'publicHealthDigest'])
            assert.equal(observed[key], runtimeArtifactDigest, 'Live digest: ' + key);
    }
    const web = manifest.webQualification;
    if (web) {
        assert.equal(web.evidenceSourceRevision, revision, 'Web source revision');
        assert.equal(web.evidenceArtifactDigest, runtimeArtifactDigest, 'Web digest');
        const providers = new Set<string>(web.nativeQualifiedProviders);
        assert(Array.isArray(web.nativeQualifiedProviders) && providers.size === web.nativeQualifiedProviders.length, 'Duplicate web providers');
        assert.equal(web.nativeQualifiedCount, providers.size, 'Web provider count');
        assert(web.nativeRequestedCount >= providers.size, 'Web requested count');
        assert.equal(web.liveRerunOnSuccessor, providers.size > 0, 'Live web rerun');
        for (const provider of providers) {
            assert(report.nativeWebChecks?.some((check: RecordFile) =>
                check.provider === provider && check.passed === true && check.mode === 'live' &&
                typeof check.query === 'string' && check.query.trim() && Number.isFinite(Date.parse(check.observedAt)) &&
                Number.isSafeInteger(check.sourceCount) && check.sourceCount >= 0),
            'Missing live web receipt: ' + provider);
        }
        if (web.javascript === 'qualified-isolated-chromium') {
            assert.equal(report.isolatedBrowserQualification?.passed, true, 'Browser qualification missing');
            assert.equal(report.isolatedBrowserQualification.actualJavascriptExecuted, true, 'JavaScript not verified');
        }
    }
}

export async function compareBuilds(first: string, second: string) {
    const build = await inspectBuild(first);
    assert.deepEqual(await inspectBuild(second), build, 'Different build or VSIX identity');
    for (const name of ['dist', 'vscode/web', 'vscode/dist'])
        compareDirectories(join(first, name), join(second, name));
    return build;
}

export async function verifyRelease(root: string, candidate: string) {
    const manifest = readJson(join(root, 'release/manifest.json'));
    const detail = manifest.validation.detail;
    assert.match(detail, /^release\/evidence\/[a-zA-Z0-9_-]+\/validation\.json$/);
    assert.equal(manifest.verification, detail, 'Current verification');
    assert.equal(manifest.evidenceDirectory, posix.dirname(detail), 'Evidence directory');
    assert(Array.isArray(manifest.evidence) && manifest.evidence.includes(detail), 'Current evidence missing');
    const revision = manifest.sourceRevision;
    assert.match(revision, /^[a-f0-9]{40}$/);
    const tree = git(root, 'rev-parse', '--verify', revision + '^{tree}').trim();
    git(root, 'merge-base', '--is-ancestor', revision, 'HEAD');
    const changed = git(root, 'diff', '--name-only', revision, '--', 'src', 'scripts', 'tests', 'web', 'ops', 'vscode/src', 'vscode/media',
        'vscode/package.json', 'vscode/.vscodeignore', 'vscode/README.md', 'integrations', 'examples', 'package.json',
        'package-lock.json', 'tsconfig.json', 'LICENSE.md', 'THIRD_PARTY_NOTICES.md', 'static', ':!static/hud.js',
        'docs/API.md', 'docs/RIFERIMENTO-FUNZIONI.md', 'docs/WORKSPACE-GIT.md', 'docs/WORKBENCH-SERVER-2026-11-30.md');
    assert.equal(changed, '', 'Source changes after qualification: ' + changed.trim());
    const build = await compareBuilds(root, candidate);
    const report = readJson(join(root, detail));
    verifyReceipt(manifest, report, build, tree);
    const { files, sums } = repositoryHashes(root);
    for (const name of [detail, 'release/manifest.json', ...manifest.evidence, build.vsix, 'dist/build.json'])
        assert(files.includes(name), 'Untracked release file: ' + name);
    if (sums !== readFileSync(join(root, completeHashes), 'utf8')) throw new Error('Tracked file hashes differ from release/SHA256SUMS');
    return { ...build, sourceRevision: revision, validation: detail, hashedFiles: files.length };
}

if (import.meta.main) {
    if (process.argv[2] === '--hashes') {
        const { sums, files } = repositoryHashes(sourceRoot);
        writeFileSync(join(sourceRoot, completeHashes), sums);
        process.stdout.write('Hashed ' + files.length + ' files from the Git inventory.\n');
    } else {
        const result = await verifyRelease(sourceRoot, buildRoot);
        process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    }
}
