import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, link, readdir, symlink, truncate, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execute, executeTool, type ExecutionTarget } from '../src/execution/index.ts';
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
    await assert.rejects(executeTool({name:'search_files',arguments:{query:'MARKER',directory:'innocent.txt'}},f.request,true), /hard links/i);
});

test('search_files confines an explicit file to that file and retains literal matches, line numbers and bounds', async t => {
    const f = await fixture(t);
    await mkdir(path.join(f.workspaceRoot,'src'));
    await writeFile(path.join(f.workspaceRoot,'src','engine.ts'),'// intro\nfunction a() {}\nfunction b() {}\n');
    await writeFile(path.join(f.workspaceRoot,'src','other.ts'),'function sibling() {}');
    await writeFile(path.join(f.workspaceRoot,'src','many'),'match\n'.repeat(101));
    for (const editorRoot of [false,true]) {
        const search = (directory: string, query: string) => executeTool({name:'search_files',arguments:{directory,query}},f.request,true,editorRoot);
        const observed = await search('./src/engine.ts','function');
        assert.equal(observed.output,'src/engine.ts:2: function a() {}\nsrc/engine.ts:3: function b() {}');
        assert.deepEqual(observed.data,{matches:2,bounded:true,truncated:false,searchedFile:'src/engine.ts'});
        assert.equal(observed.evidence[0]?.outputSha256,sha256(observed.output));
        assert.deepEqual((await search('src/engine.ts','sibling')).data,{matches:0,bounded:true,truncated:false,searchedFile:'src/engine.ts'});
        assert.deepEqual((await search('src','function')).data,{matches:3,bounded:true,truncated:false});
        const bounded = await search('src/many','match');
        assert.deepEqual(bounded.data,{matches:100,bounded:true,truncated:true,searchedFile:'src/many'});
        assert.match(bounded.output,/src\/many:100: match\n\[Search truncated\]$/);
    }
});

test('file-scoped search rejects unsafe or unreadable files instead of reporting a false zero', async t => {
    const f = await fixture(t);
    const search = (directory: string) => executeTool({name:'search_files',arguments:{directory,query:'marker'}},f.request,true);
    await writeFile(path.join(f.root,'outside'),'marker');
    await symlink(path.join(f.root,'outside'),path.join(f.workspaceRoot,'link.txt'));
    await writeFile(path.join(f.workspaceRoot,'.env'),'marker');
    await writeFile(path.join(f.workspaceRoot,'binary'),Buffer.from([0]));
    await writeFile(path.join(f.workspaceRoot,'large'),'');
    await truncate(path.join(f.workspaceRoot,'large'),32*1024*1024+1);
    await assert.rejects(search('../outside'),/inside the configured workspace/);
    await assert.rejects(search('link.txt'),/symlink/i);
    await assert.rejects(search('.env'),/protected/);
    await assert.rejects(search('binary'),/Binary/);
    await assert.rejects(search('large'),/32 MiB/);
    await assert.rejects(search('missing'),{code:'ENOENT'});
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
    const scoped = (directory: string) => executeTool({name:'search_files',arguments:{query:'marker',directory}},request,true,true);
    assert.equal((await scoped('source.ts')).output,result.output);
    await assert.rejects(scoped('.npmrc'), /private/);
    await assert.rejects(executeTool({name:'search_files',arguments:{query:'marker',directory:'../'}},request,true,true), /outside/);
});

test('a directory-only editor can supply a verified text file for search without exposing other lines or retrying denials', async t => {
    const f = await fixture(t);
    await writeFile(path.join(f.workspaceRoot,'source.ts'),'nonmatching private line\nfunction a()');
    let denied = false, corrupt = false;
    const operations: string[] = [];
    const target: ExecutionTarget = {...f.request.target,kind:'editor',editorPath:f.workspaceRoot,editorExecute:async job => {
        const op = job.operation;
        operations.push(op.kind);
        if (op.kind === 'search-workbench-text') {
            assert.equal(op.path,'source.ts');
            if (denied) throw Object.assign(new Error('ENOTDIR: not a directory, scandir blocked'),{code:'PROTECTED_PATH'});
            // Reproduce the original runner failure at the filesystem boundary.
            await readdir(path.join(f.workspaceRoot,op.path));
            assert.fail('Expected a file');
        }
        assert.deepEqual(op,{kind:'read-output',path:'source.ts'});
        const result = await execute({...job,target:f.request.target});
        if (corrupt) (result.data as {sha256:string}).sha256 = 'invalid';
        return result;
    }};
    const search = (assertReadable?:()=>void) => executeTool({name:'search_files',arguments:{query:'function',directory:'source.ts'}},
        {...f.request,target,assertReadable},true,true);
    const observed = await search();
    assert.deepEqual(operations,['search-workbench-text','read-output']);
    assert.equal(observed.output,'source.ts:2: function a()');
    assert.deepEqual(observed.data,{matches:1,bounded:true,truncated:false,searchedFile:'source.ts'});
    assert.equal(observed.evidence[0]?.kind,'search-workbench-text');
    assert(!JSON.stringify(observed).includes('nonmatching'));
    let checks = 0;
    await assert.rejects(search(() => { if (++checks === 2) throw new Error('Access revoked'); }),/Access revoked/);
    corrupt = true;
    await assert.rejects(search(),/could not verify/);
    denied = true;
    operations.length = 0;
    await assert.rejects(search(),{code:'PROTECTED_PATH'});
    assert.deepEqual(operations,['search-workbench-text']);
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

test('read_file streams large UTF-8 logs by line with the full hash and bounded output', async t=>{
    const f=await fixture(t);
    const text='a'.repeat(65535)+'è\n'+'recorded log entry\r\n'.repeat(35000)+'last line\n';
    await writeFile(path.join(f.workspaceRoot,'large.log'),text);
    const read=(startLine:number,endLine:number)=>executeTool({name:'read_file',arguments:{path:'large.log',startLine,endLine}},f.request,true);
    const slice=await read(35001,35003);
    assert.deepEqual(slice.data,{sha256:sha256(text),firstLine:35001,lastLine:35003,totalLines:35003,completeLines:true});
    assert.equal(slice.output,`SHA256 ${sha256(text)} · lines 35001-35003 / 35003\n35001: recorded log entry\r\n35002: last line\n35003: `);
    assert.match((await read(1,1)).output,/è$/);
    await assert.rejects(read(1,2100),/line range/);
    await assert.rejects(f.workspace.read('large.log'),/500 KB/);
    await writeFile(path.join(f.workspaceRoot,'large.log'),'x'.repeat(600000)+'\n');
    const long=await read(1,2);
    assert.equal((long.data as {completeLines:boolean}).completeLines,false);
    assert.equal(long.output.split('\n')[1]!.length,96000);
    await writeFile(path.join(f.workspaceRoot,'large.log'),'one\n'+'x'.repeat(600000)+'\0');
    await assert.rejects(read(1,1),/Binary/);
    await writeFile(path.join(f.workspaceRoot,'large.log'),Buffer.concat([Buffer.alloc(600000,97),Buffer.from([0xc3])]));
    await assert.rejects(read(1,1),/valid UTF-8/);
});

test('search_files shows the actual literal across buffer boundaries in a large log on both transports',async t=>{
    const f=await fixture(t);
    const query='collegamento 🐦 completato';
    const data='preface\n'+'a'.repeat(65520)+query+'b'.repeat(600000)+'\n'+query+'\n';
    await writeFile(path.join(f.workspaceRoot,'trace.log'),data);
    for(const editorRoot of [false,true]) {
        const observed=await executeTool({name:'search_files',arguments:{query,directory:'trace.log'}},f.request,true,editorRoot);
        assert.equal(observed.output.split('\n').filter(row=>row.includes(query)).length,2);
        assert.ok(observed.output.length<1400);
        assert.match(observed.output,/^trace.log:2: ….*completato.*…\ntrace.log:3: /u);
        assert.equal(observed.evidence[0]?.outputSha256,sha256(observed.output));
    }
});

test('directory search reports gaps and discards early matches in files that fail late validation',async t=>{
    const f=await fixture(t);
    await writeFile(path.join(f.workspaceRoot,'ok.txt'),'valid hit');
    await writeFile(path.join(f.workspaceRoot,'invalid.txt'),'sensitive hit\n'+'a'.repeat(80000)+'\0');
    await writeFile(path.join(f.workspaceRoot,'huge.txt'),'hit\n'+'x'.repeat(MAX_FILE_BYTES));
    const find=(query:string)=>executeTool({name:'search_files',arguments:{query}},f.request,true);
    const result=await find('hit');
    assert.match(result.output,/ok.txt:1: valid hit/);
    assert.doesNotMatch(result.output,/sensitive|huge.txt/);
    assert.deepEqual(result.data,{matches:1,bounded:true,truncated:true,omitted:2});
    const empty=await find('missing');
    assert.match(empty.output,/Search truncated/);
    assert.match(empty.output,/2 file/i);
});

test('search_files distinguishes exactly 100 matching lines from an incomplete result',async t=>{
    const f=await fixture(t);
    const file=path.join(f.workspaceRoot,'one.txt');
    const search=()=>executeTool({name:'search_files',arguments:{directory:'one.txt',query:'hit'}},f.request,true);
    await writeFile(file,'hit\n'.repeat(100));
    assert.equal(((await search()).data as {truncated:boolean}).truncated,false);
    await writeFile(file,'hit\n'.repeat(101));
    assert.match((await search()).output,/Search truncated/);
});

test('workspace reads on local and editor targets check current access before dispatch and again before returning content',async t=>{
    const f=await fixture(t);
    await writeFile(path.join(f.workspaceRoot,'source.ts'),'public at launch');
    for (const kind of ['local','editor'] as const) {
        let dispatched=0;
        const target:ExecutionTarget={...f.request.target,kind,editorExecute:async job=>{
            dispatched++;
            return execute({...job,target:f.request.target,assertReadable:undefined});
        }};
        for(const operation of [{kind:'read',path:'source.ts'},{kind:'list',directory:'.'},{kind:'read-output',raw:true,path:'source.ts'}] as const) {
            for (const revoke of [1,2]) {
                let checks=0;
                dispatched=0;
                await assert.rejects(execute({...f.request,operation,target,assertReadable:()=>{
                    if(++checks===revoke) throw new Error('Access revoked');
                }}),/Access revoked/);
                if(kind==='editor') assert.equal(dispatched,revoke-1);
            }
        }
    }
});

test('read_file reports a past-end request and keeps a clipped Unicode excerpt valid',async t=>{
    const f=await fixture(t);
    await writeFile(path.join(f.workspaceRoot,'line.txt'),'x'.repeat(95996)+'🐦\nsecond');
    const read=(startLine:number)=>executeTool({name:'read_file',arguments:{path:'line.txt',startLine}},f.request,true);
    const clipped=await read(1);
    assert.equal(Buffer.from(clipped.output).toString('utf8'),clipped.output);
    assert.match(clipped.output,/truncated/i);
    assert.match((await read(2)).output,/2: second$/);
    const past=await read(300);
    assert.match(past.output,/past the end.*2 lines/);
    assert.doesNotMatch(past.output,/300-2/);
});
