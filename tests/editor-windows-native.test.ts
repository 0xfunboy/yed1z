import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { EditorJob, EditorMount } from '../src/editor-workspace-protocol.ts';
import { desktopWorkingRoot, editorChatDirectory, executeEditorJob, selectedDirectory } from '../src/execution/editor-files.ts';
import { editorNativeShell } from '../src/execution/editor-native-command.ts';
import { desktopFiles, desktopText } from '../vscode/src/desktop-files.ts';
import { fileReference } from '../web/chat/file-links.ts';
import { visitChatDestination } from '../web/workbench/chat-destination.ts';
import { projectCommand } from '../src/full-access.ts';
import { needsInstallationApproval } from '../src/orchestration/tool-recovery.ts';
import { ApiError } from '../web/api.ts';

if (process.env.YED1Z_WINDOWS_SMOKE === '1') assert.equal(process.platform, 'win32');

test('native chat resolves a shortened scene path in a real project folder with spaces', async t => {
    const windows = process.platform === 'win32';
    const base = await realpath(windows ? homedir() : tmpdir());
    const root = await realpath(await mkdtemp(path.join(base,'YED1Z file links ')));
    t.after(() => rm(root,{recursive:true,force:true,maxRetries:3}));
    const file = path.join(root,'Game demo','Game','Scenes','city.gd');
    await mkdir(path.dirname(file),{recursive:true});
    await writeFile(file,'extends Node\n# City');
    // Keep Windows separators and spelling in the message while the
    // extension bridge transports workspace-relative paths with slashes.
    const ref = fileReference(windows ? 'game\\scenes\\CITY.gd:2:4' : 'Game/Scenes/city.gd:2:4',root,'code')!;
    assert.equal(ref.line,2);
    assert.equal(ref.column,4);
    let opened = '';
    await visitChatDestination(ref,root,{
        current:()=>true,t:it=>it,
        open:async relative=>{
            try {
                const doc = await desktopText(root,relative);
                assert.equal(doc.content,'extends Node\n# City');
                opened = await realpath(path.join(root,relative));
            } catch (reason) {
                if ((reason as NodeJS.ErrnoException).code!=='ENOENT') throw reason;
                throw new ApiError('Missing',404,'chat_file_missing');
            }
        },
        find:async query=>{
            const result = await desktopFiles(root,'locatePath',query);
            assert.ok(result);
            return {...result,truncated:!!result.truncated};
        },
        choose:async()=>assert.fail('Only one matching project'),
    });
    assert.equal(path.relative(file,opened),'');
});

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
        for(const name of ['suburban','roads']) {
            await mkdir(path.join(cwd,name));
            await writeFile(path.join(cwd,name,name+'.glb'),'sample');
        }
        const listing = "Get-ChildItem 'suburban' -Filter *.glb | Select-Object -ExpandProperty Name; '---ROADS---'; Get-ChildItem 'roads' -Filter *.glb | Select-Object -ExpandProperty Name";
        const command = listing+"; Set-Content -LiteralPath 'receipt.txt' -Value (Get-Location).Path -Encoding UTF8; Write-Output 'chat-ok · città · 東京'";
        const operation = {kind:'process' as const, executable:nativeShell, cwd:'Source files/Nested', observeChanges:true, timeoutMs:15000,
            args:['-NoProfile', '-NonInteractive', '-Command', command]};
        assert.equal(projectCommand(operation),true);
        assert.equal(needsInstallationApproval(operation),false);
        assert.equal(needsInstallationApproval({...operation,args:['-Command','winget install Example']}),true);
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
        assert.match(executed.result.output, /suburban[.]glb[\s\S]*---ROADS---[\s\S]*roads[.]glb/);
        assert.match(executed.result.output, /chat-ok/);
        assert.deepEqual(executed.result.changedFiles, ['Source files/Nested/receipt.txt']);
        const terminal = executed.result.evidence.find(entry => entry.kind === 'process')?.terminal;
        assert.equal(terminal?.cwd, cwd);
        assert.equal(terminal?.exitCode, 0);
        assert.match(terminal?.command ?? '', /Set-Content/);
        assert.match(terminal?.output ?? '', /chat-ok · città · 東京/);
    });
}

test('native build links match the complete file across projects, including Windows case and real collisions', async t=>{
    const windows=process.platform==='win32';
    const root=await realpath(await mkdtemp(path.join(windows ? homedir() : tmpdir(),'YED1Z outputs ')));
    t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
    const file='DominoCityMap.exe';
    const game='game demo/Artifacts/build/'+file;
    const unrelated='other/'+(windows?'artifacts':'Artifacts')+'/build/'+file;
    for (const relative of [game,unrelated]) await mkdir(path.dirname(path.join(root,relative)),{recursive:true});
    await writeFile(path.join(root,game),'test fixture');
    const ref=fileReference((windows?'ARTIFACTS\\Build\\':'Artifacts\\build\\')+file,root,'code')!;
    const seen:string[][]=[];
    let opened='';
    const context:Parameters<typeof visitChatDestination>[2]={
        t:it=>it,current:()=>true,
        async open(relative) {
            try { opened=await realpath(path.join(root,relative)); }
            catch { throw new ApiError('Missing',404,'chat_file_missing'); }
        },
        async find(query) {
            const result=await desktopFiles(root,'locateOutput',query);
            assert.ok(result);
            return {...result,truncated:!!result.truncated};
        },
        async choose(paths){seen.push(paths);return paths.find(p=>p.startsWith('game demo/'));}
    };
    await visitChatDestination(ref,root,context);
    assert.equal(opened,path.join(root,game));
    assert.deepEqual(seen,[]);
    await writeFile(path.join(root,unrelated),'second');
    await visitChatDestination(ref,root,context);
    assert.deepEqual(seen,[[game,unrelated]]);
    await rm(path.join(root,game));
    await visitChatDestination(ref,root,{...context,previous:game});
    assert.equal(opened,path.join(root,unrelated));
    await rm(path.join(root,unrelated));
    await assert.rejects(visitChatDestination(ref,root,context),/Percorso non trovato/);
    assert.equal(seen.length,1);
});
