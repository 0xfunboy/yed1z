import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, link, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { executeTool, type ExecutionTarget } from '../src/execution/index.ts';
import { MAX_FILE_BYTES, sha256, Workspace } from '../src/execution/workspace.ts';

async function fixture(t: test.TestContext) {
    const root = await mkdtemp(path.join(tmpdir(), 'yed1z-read-boundary-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const workspaceRoot = path.join(root, 'workspace'); await mkdir(workspaceRoot);
    const target: ExecutionTarget = { id: 'local', nodeId: 'local', kind: 'local', workspaceRoot, commands: [] };
    const request = { target, signal: new AbortController().signal, approve: async () => false };
    return { root, workspaceRoot, request, workspace: new Workspace(workspaceRoot, request.signal) };
}

test('ordinary read_file and search_files cannot reveal an outside file through a workspace hardlink', async t => {
    const f = await fixture(t);
    await writeFile(path.join(f.root, 'outside-private.txt'), 'SYNTHETIC_OUTSIDE_MARKER');
    await link(path.join(f.root, 'outside-private.txt'), path.join(f.workspaceRoot, 'innocent.txt'));
    await assert.rejects(executeTool({ name: 'read_file', arguments: { path: 'innocent.txt' } }, f.request, true), /hard links|hard-linked/i);
    const search = await executeTool({ name: 'search_files', arguments: { query: 'SYNTHETIC_OUTSIDE_MARKER' } }, f.request, true);
    assert.equal((search.data as { matches: number }).matches, 0);
    assert(!search.output.includes('SYNTHETIC_OUTSIDE_MARKER'));
});

test('editor model search uses its attached host and excludes private files and paths', async t => {
    const f = await fixture(t);
    const {executeEditorJob, selectedDirectory} = await import('../src/execution/editor-files.ts');
    const {editorOperation} = await import('../src/editor-workspace-protocol.ts');
    const mount = {...await selectedDirectory(f.workspaceRoot),host:'test host',device:'test',platform:'linux' as const,keyDigest:'test'};
    await writeFile(path.join(f.workspaceRoot,'.npmrc'),'marker: private value');
    await writeFile(path.join(f.workspaceRoot,'source.ts'),'marker: public value');
    const request = {...f.request, target:{...f.request.target, kind:'editor' as const, workspaceRoot:'/unrelated', editorPath:f.workspaceRoot,
        editorExecute:async (job: import('../src/execution/types.ts').ExecutionRequest) => {
            assert(editorOperation(job.operation));
            const response = await executeEditorJob(mount,'project',{id:'job',operation:job.operation,expiresAt:Date.now()+5000},
                job.signal,async()=>assert.fail('read-only search'));
            if ('error' in response) throw new Error(response.error);
            return response.result;
        }}};
    const result = await executeTool({name:'search_files',arguments:{query:'marker'}},request,true,true);
    assert.equal(result.output,'source.ts:1: marker: public value');
    await assert.rejects(executeTool({name:'search_files',arguments:{query:'marker',directory:'../'}},request,true,true), /outside/);
});

test('text reads reject invalid UTF-8 instead of hashing replacement characters as source bytes', async t => {
    const f = await fixture(t);
    await writeFile(path.join(f.workspaceRoot, 'broken.ts'), Buffer.from([0x61, 0xc3, 0x28]));
    await assert.rejects(executeTool({ name: 'read_file', arguments: { path: 'broken.ts' } }, f.request, true), /UTF-8/);
});

test('bounded text reads preserve BOM, CRLF and Unicode hashes and leave binary delivery unchanged', async t => {
    const f = await fixture(t), content = '\ufeffconst città = "東京";\r\n';
    await writeFile(path.join(f.workspaceRoot, 'source.ts'), content);
    const result = await executeTool({ name: 'read_file', arguments: { path: 'source.ts' } }, f.request, true);
    assert.equal((result.data as { sha256: string }).sha256, sha256(Buffer.from(content)));
    assert.equal(await f.workspace.read('source.ts'), content);
    const limit = Buffer.alloc(MAX_FILE_BYTES, 0x61);
    await writeFile(path.join(f.workspaceRoot, 'limit.txt'), limit);
    assert.equal(Buffer.byteLength(await f.workspace.read('limit.txt')), MAX_FILE_BYTES);
    await writeFile(path.join(f.workspaceRoot, 'oversized.txt'), Buffer.alloc(MAX_FILE_BYTES + 1, 0x61));
    await assert.rejects(f.workspace.read('oversized.txt'), /500 KB/);
    await writeFile(path.join(f.workspaceRoot, 'binary.bin'), Buffer.from([0, 0xff, 0x42]));
    assert.deepEqual(await f.workspace.readOutput('binary.bin'), Buffer.from([0, 0xff, 0x42]));
    await assert.rejects(f.workspace.read('binary.bin'), /Binary|UTF-8/);
});

test('home scope treats protected Windows directory names case-insensitively',async()=>{
    const {workbenchProtectedPath}=await import('../src/execution/workbench-fs.ts');
    assert.equal(workbenchProtectedPath('Tester/.SSH/config'),true);
    assert.equal(workbenchProtectedPath('Tester/.CODEX/sessions'),true);
    assert.equal(workbenchProtectedPath('Tester/Documents/app.ts'),false);
});
