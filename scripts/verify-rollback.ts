import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { buildRoot, sourceRoot } from './build-root.ts';
import { readJson } from './release-files.ts';
import { verifyRuntime } from '../src/runtime-identity.ts';

// At the source commit dist/ still holds the previous published build. Run only
// bundled CLIs and only with throwaway state. No services or live data required.
const manifest = readJson(join(sourceRoot, 'release/manifest.json'));
const revision = process.argv[2] ?? manifest.sourceRevision;
assert.match(revision, /^(?:HEAD|[0-9a-f]{40})$/);
const git = (...args: string[]) => execFileSync('git', args, { cwd: sourceRoot, maxBuffer: 32 << 20 });
const previous = JSON.parse(git('show', revision + ':release/manifest.json').toString());
if (!process.argv[2]) assert.equal(previous.runtimeArtifactDigest, manifest.deployment.previousDigest, 'Wrong rollback revision');
const temp = mkdtempSync(join(tmpdir(), 'yed1z-rollback-'));
const state = join(temp, 'state'), restored = join(temp, 'restored'), workspace = join(temp, 'workspace');
const cli = (root: string, dir: string, ...args: string[]) => execFileSync(process.execPath,
    [join(root, 'dist/cli.mjs'), ...args, '--state', dir], {
        cwd: temp, env: { HOME: temp, PATH: process.env.PATH }, timeout: 30000, stdio: 'pipe'
    });

function database(dir: string, run: (db: DatabaseSync) => void) {
    const db = new DatabaseSync(join(dir, 'control.sqlite'));
    try {
        assert.equal(db.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
        run(db);
    } finally { db.close(); }
}

try {
    for (const name of git('ls-tree', '--name-only', '-rz', revision, '--', 'dist').toString().split('\0').filter(Boolean)) {
        const path = join(temp, name);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, git('show', revision + ':' + name));
    }
    const previousArtifactDigest = verifyRuntime(join(temp, 'dist'), previous.version, previous.runtimeArtifactDigest);
    const runtimeArtifactDigest = verifyRuntime(join(buildRoot, 'dist'), readJson(join(sourceRoot, 'package.json')).version);
    mkdirSync(workspace);
    mkdirSync(restored);
    cli(temp, state, 'init', '--name', 'Rollback fixture', '--workspace', workspace);
    const stamp = new Date().toISOString();
    const conversation = 'rollback-conversation', receipt = 'rollback-receipt';
    const rows = new Map<string, string>();
    const persist = (db: DatabaseSync, kind: string, id: string, fields: object) => {
        const project = db.prepare("SELECT id, owner FROM entities WHERE kind='project'").get()!;
        const data = JSON.stringify({ id, projectId: project.id, ownerId: project.owner, createdAt: stamp, ...fields });
        db.prepare('INSERT INTO entities(id,kind,owner,project,data,updated) VALUES(?,?,?,?,?,?)')
            .run(id, kind, project.owner, project.id, data, stamp);
        rows.set(id, data);
    };
    const check = (db: DatabaseSync) => {
        for (const [id, data] of rows) assert.equal(db.prepare('SELECT data FROM entities WHERE id=?').get(id)?.data, data, id);
    };
    database(state, db => persist(db, 'conversation', conversation, {
        title: 'Synthetic history', updatedAt: stamp,
        messages: [{ id: 'm1', role: 'user', text: 'Before upgrade', createdAt: stamp }],
    }));
    cli(buildRoot, state, 'init');
    database(state, db => {
        check(db);
        // The rollback must retain a receipt created *after* the upgrade.
        persist(db, 'file-operation', receipt, {
            targetId: 'coordinator', workspace: '.', generation: 1, resource: workspace, path: 'example.txt', status: 'uncertain',
        });
    });
    cli(buildRoot, state, 'backup', '--out', join(restored, 'control.sqlite'));
    for (const file of ['config.json', 'master.key']) copyFileSync(join(state, file), join(restored, file));
    cli(temp, restored, 'init');
    database(restored, check);
    process.stdout.write(JSON.stringify({
        kind: 'synthetic-cli-sqlite-restore', previousArtifactDigest, runtimeArtifactDigest,
        historyPreserved: true, uncertainReceiptPreserved: true, integrityCheck: 'ok',
    }, null, 2) + '\n');
} finally {
    rmSync(temp, { recursive: true, force: true });
}
