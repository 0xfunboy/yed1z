import test from 'node:test';
import assert from 'node:assert/strict';
import { lstat, mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { directoryIdentity } from '../src/execution/workbench-fs.ts';
import { desktopGit } from '../vscode/src/desktop-git.ts';

async function fixture(t: test.TestContext) {
    const parent = await realpath(await mkdtemp(join(tmpdir(),'yed1z-desktop-git-')));
    t.after(() => rm(parent,{recursive:true,force:true}));
    const root = join(parent,'Repos');
    const checkout = async (dir:string) => {
        await mkdir(join(dir,'.git'),{recursive:true});
        await writeFile(join(dir,'.git','HEAD'),'ref: refs/heads/work/in-progress\n');
    };
    const file = (fsPath:string) => ({scheme:'file',fsPath});
    const active = join(root,'one');
    const other = join(root,'team','two');
    const outside = join(parent,'private');
    for (const dir of [active,other,outside,join(root,'.ssh','secret')]) await checkout(dir);
    await symlink(outside,join(root,'link'),'junction');
    await mkdir(join(root,'worktree'));
    await writeFile(join(root,'worktree','.git'),'gitdir: '+join(outside,'.git'));
    const changes = [{uri:file(join(active,'private.ts'))}];
    const state = {
        HEAD:{name:'dev',commit:'a'.repeat(40),ahead:1,behind:2},
        workingTreeChanges:changes, indexChanges:changes, mergeChanges:[], untrackedChanges:[{uri:file(join(active,'extra.ts'))}],
        remotes:[{fetchUrl:'private-host'}]
    };
    const commands:unknown[][] = [], opened:string[] = [];
    const git = {
        repositories:[{rootUri:file(active),state},{rootUri:file(outside),state}],
        async openRepository(uri:ReturnType<typeof file>) { opened.push(uri.fsPath); return {rootUri:uri,state}; }
    };
    const host = {
        Uri:{file}, env:{}, workspace:{isTrusted:true,getWorkspaceFolder:()=>({})},
        extensions:{getExtension:(id:string) => id==='vscode.git' ? {activate:async () => ({
            enabled:true,getAPI:(version:number)=>{assert.equal(version,1); return git;}
        })} : undefined},
        commands:{executeCommand:async (...args:unknown[])=>{commands.push(args);}}
    };
    const run = (action='scan',id?:string,current=()=>true) =>
        desktopGit(host as unknown as Parameters<typeof desktopGit>[0],root,action,id,current);
    return {root,other,host,commands,opened,run,file};
}

test('desktop Git discovers nested checkouts and only projects public status for in-scope repositories',async t=>{
    const f = await fixture(t);
    const scan = await f.run();
    assert.ok(scan);
    assert.deepEqual(scan.entries.map(item=>item.relativePath),['one','team/two','worktree']);
    assert.equal(scan.gitAvailable,true);
    assert.equal(scan.directoryIdentity,directoryIdentity(await lstat(f.root)));
    const [active,other,worktree] = scan.entries;
    assert.equal(active!.branch,'dev');
    assert.equal(active!.changedFiles,2);
    assert.equal(active!.ahead,1);
    assert.equal(active!.behind,2);
    assert.equal(other!.branch,'work/in-progress');
    assert.equal(other!.changedFiles,undefined);
    assert.equal(worktree!.branch,undefined);
    assert.doesNotMatch(JSON.stringify(scan),/private|extra\.ts|secret/);
    assert.deepEqual(f.opened,[]);
    assert.deepEqual(f.commands,[]);
    await f.run(active!.action,active!.id);
    await f.run(other!.action,other!.id);
    await f.run(worktree!.action,worktree!.id);
    assert.deepEqual(f.opened,[f.other]);
    assert.deepEqual(f.commands,[['workbench.view.scm'],['workbench.view.scm'],
        ['vscode.openFolder',f.file(join(f.root,'worktree')),{forceNewWindow:true}]]);
});

test('desktop Git rejects arbitrary paths, swapped repositories and stale sessions before opening VS Code',async t=>{
    const f = await fixture(t);
    const scan = await f.run();
    assert.ok(scan);
    const id = scan.entries[1]!.id;
    await assert.rejects(f.run('sourceControl',f.other),/non valida/);
    await assert.rejects(f.run('openFolder',id),/cambiato/);
    let valid = true;
    await assert.rejects(f.run('sourceControl',id,()=>{const was=valid;valid=false;return was;}),/connessione/);
    await rename(join(f.other,'.git'),join(f.other,'.moved'));
    await mkdir(join(f.other,'.git'));
    await assert.rejects(f.run('sourceControl',id),/cambiato/);
    f.host.workspace.isTrusted=false;
    await assert.rejects(f.run(),/connessione/);
    assert.deepEqual(f.commands,[]);
    assert.deepEqual(f.opened,[]);
});

test('desktop Git keeps discovery available without VS Code Git and never follows a linked HEAD',async t=>{
    const f = await fixture(t);
    f.host.extensions.getExtension=()=>undefined;
    await rm(join(f.other,'.git','HEAD'));
    await symlink(join(f.root,'one','.git','HEAD'),join(f.other,'.git','HEAD'));
    const scan = await f.run();
    assert.ok(scan);
    assert.equal(scan.gitAvailable,false);
    assert.equal(scan.entries[0]!.branch,'work/in-progress');
    assert.equal(scan.entries[1]!.branch,undefined);
    assert.ok(scan.entries.every(entry=>entry.action==='openFolder'));
    assert.deepEqual(f.commands,[]);
});

test('desktop Git can open a late checkout after paged discovery, revalidating its identity and root',async t=>{
    const f = await fixture(t);
    const invoke = (action:string,id?:string,location?:string) =>
        desktopGit(f.host as unknown as Parameters<typeof desktopGit>[0],f.root,action,id,()=>true,location);
    for(let n=0;n<136;n++)await mkdir(join(f.root,'repos',String(n),'.git'),{recursive:true});
    let cursor:string|undefined, count=0;
    do {
        const page = await invoke('scan',undefined,cursor);
        assert.ok(page);
        assert.equal(page.truncated,false);
        count+=page.entries.length;
        const late=page.entries.find(entry=>entry.relativePath==='team/two');
        if (late) {
            assert.ok(cursor);
            await assert.rejects(invoke(late.action,late.id,'../private'),/non valido/);
            await assert.rejects(invoke(late.action,late.id,'link'),/Symlinks/);
            await assert.rejects(invoke(late.action,late.id,'one'),/cambiato/);
            await invoke(late.action,late.id,late.relativePath);
        }
        cursor=page.nextCursor;
    } while (cursor);
    assert.equal(count,139);
    assert.deepEqual(f.opened,[f.other]);
    await assert.rejects(invoke('scan',undefined,'../private'));
    await assert.rejects(invoke('scan',undefined,'.ssh/secret'));
});

test('desktop Git shares the device root with its chats and rejects stale scopes and late pages',async ()=>{
    const {DesktopRepositoryCache} = await import('../web/local-git.ts');
    const cache = new DesktopRepositoryCache();
    const root={path:'/home/operator',userId:'owner'};
    const choice={...root,choiceId:'pick'};
    const chat={...root,conversationId:'first'};
    const binding={projectId:'project',deviceRoot:root.path};
    const gate=Promise.withResolvers<void>();
    let reads=0;
    const api={
        async desktopRepositories(target:typeof root) {
            const n=++reads;
            if (n===1) await gate.promise;
            return {rootPath:target.path,directoryIdentity:'directory'+n,entries:[],gitAvailable:true,truncated:false};
        }
    } as unknown as Parameters<typeof cache.scan>[0];
    const start=cache.scan(api,choice,undefined,false,'changed');
    let published=false;
    start.display(()=>{published=true;});
    assert.equal(cache.scan(api,chat,binding,false,'changed'),start);
    const second=cache.scan(api,chat,{...binding,projectId:'next'},false,'changed');
    await second.done;
    gate.resolve(); await start.done;
    assert.equal(published,false);
    assert.equal(reads,2);
    const changed={...binding,projectId:'next',directoryIdentity:'directory3'};
    const replaced=cache.scan(api,chat,changed,false,'changed');
    await replaced.done;
    assert.equal(reads,3);
    const other=cache.scan(api,{...chat,userId:'other'},changed,false,'changed');
    await assert.rejects(other.done,/changed/);
    assert.equal(reads,4);
    cache.clear();
    await cache.scan(api,choice,undefined,false,'changed').done;
    assert.equal(reads,5);
});
