import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { EditorJob, EditorMount } from '../src/editor-workspace-protocol.ts';
import { desktopWorkingRoot, editorChatDirectory, executeEditorJob, selectedDirectory } from '../src/execution/editor-files.ts';
import { editorNativeShell } from '../src/execution/editor-native-command.ts';

if (process.env.YED1Z_WINDOWS_SMOKE === '1') assert.equal(process.platform, 'win32');

if (process.platform !== 'win32') {
    test('a Windows editor mount cannot authorize a command on another OS', async t => {
        const root = await mkdtemp(path.join(tmpdir(), 'yed1z-editor-'));
        t.after(() => rm(root, {recursive:true, force:true}));
        const mount: EditorMount = {...await selectedDirectory(root), platform:'win32', host:'test-pc',
            device:'a'.repeat(64), keyDigest:'b'.repeat(64), nativeShell:await editorNativeShell()};
        const job: EditorJob = {id:'prepare', operationId:'op_'+'1'.repeat(32), expiresAt:Date.now()+10000,
            operation:{kind:'process', executable:mount.nativeShell ?? 'pwsh.exe', args:['-c','echo wrong-host']}};
        const response = await executeEditorJob(mount, 'project', job, AbortSignal.timeout(5000), async () => assert.fail('wrong host'));
        assert.ok('error' in response);
    });
} else {
    test('Windows editor executes exactly the approved PowerShell command in the selected chat folder', async t => {
        const nativeShell = await editorNativeShell();
        assert.ok(nativeShell && path.isAbsolute(nativeShell), 'PowerShell must be available on the Windows runner');
        assert.match(path.basename(nativeShell), /^(?:pwsh|powershell)\.exe$/i);
        const home = await realpath(homedir());
        const root = await mkdtemp(path.join(home, 'YED1Z test '));
        t.after(() => rm(root, {recursive:true, force:true, maxRetries:3}));
        const mount: EditorMount = {...await selectedDirectory(desktopWorkingRoot('win32', home), true),
            deviceRoot:true, platform:'win32', host:'test-pc', device:'a'.repeat(64), keyDigest:'b'.repeat(64), nativeShell};
        const chat = path.join(root, 'Chat folder');
        const cwd = path.join(chat, 'Source files', 'Nested');
        await mkdir(cwd, {recursive:true});
        const folder = await editorChatDirectory(mount, chat);
        const marker = path.join(cwd, 'receipt.txt');
        const command = "Set-Content -LiteralPath 'receipt.txt' -Value (Get-Location).Path -Encoding UTF8; Write-Output 'chat-ok · città · 東京'";
        const operation = {kind:'process' as const, executable:nativeShell, cwd:'Source files/Nested', observeChanges:true, timeoutMs:15000,
            args:['-NoProfile', '-NonInteractive', '-Command', command]};
        const job: EditorJob = {id:'prepare', operationId:'op_'+'2'.repeat(32), folder, expiresAt:Date.now()+60000, operation};
        let confirmations = 0;
        const run = (request: EditorJob) => executeEditorJob(mount, 'project', request, AbortSignal.timeout(20000), async () => {
            confirmations++;
        });
        const proposal = await run(job);
        assert.ok('result' in proposal && proposal.approval?.requiresExplicitApproval, JSON.stringify(proposal));
        assert.equal(proposal.approval.kind, 'command');
        assert.equal(proposal.approval.workspace, folder.workspace);
        assert.match(proposal.approval.detail, /receipt\.txt/);
        assert.match(proposal.approval.digest, /^[a-f0-9]{64}$/);
        await assert.rejects(readFile(marker), {code:'ENOENT'});

        const approved = {...job, id:'execute', approvalDigest:proposal.approval.digest};
        const changed = await run({...approved, id:'changed', operation:{...operation, args:[...operation.args, 'extra']}});
        assert.ok('error' in changed || changed.result.denied);
        assert.equal(confirmations, 0);
        await assert.rejects(readFile(marker), {code:'ENOENT'});

        const executed = await run(approved);
        assert.ok('result' in executed && executed.result.ok, JSON.stringify(executed));
        assert.equal(confirmations, 1);
        assert.equal((await readFile(marker, 'utf8')).trim(), cwd);
        assert.equal(executed.result.exitCode, 0);
        assert.match(executed.result.output, /chat-ok/);
        assert.deepEqual(executed.result.changedFiles, ['Source files/Nested/receipt.txt']);
        const terminal = executed.result.evidence.find(entry => entry.kind === 'process')?.terminal;
        assert.equal(terminal?.cwd, cwd);
        assert.equal(terminal?.exitCode, 0);
        assert.match(terminal?.command ?? '', /Set-Content/);
        assert.match(terminal?.output ?? '', /chat-ok · città · 東京/);
    });
}
