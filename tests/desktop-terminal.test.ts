import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import type { Bootstrap, RunEvent } from '../src/contracts.ts';
import type { GatewayClient } from '../vscode/src/client.ts';

const require = createRequire(import.meta.url);
async function fixture(t: test.TestContext) {
    const dir = await mkdtemp(path.join(tmpdir(),'yed1z-pty-'));
    t.after(() => rm(dir,{recursive:true,force:true}));
    const app = path.join(dir,'app'), root = path.join(dir,'workspace');
    await mkdir(path.join(root,'Documenti'),{recursive:true});
    const pty = path.join(app,'node_modules.asar','node-pty');
    await mkdir(pty,{recursive:true});
    // Exercise VS Code's packaged and absolute resolution, never the workspace's dependencies.
    await writeFile(path.join(pty,'index.js'), [
        'exports.spawn=(shell,args,opts)=>{',
        'const terminal={shell,args,opts,writes:[],killed:false,',
        'onData(fn){this.output=fn;return{dispose(){}}},onExit(fn){this.exit=fn;return{dispose(){}}},',
        'write(data){this.writes.push(data)},resize(cols,rows){this.dimensions=[cols,rows]},kill(){this.killed=true}};',
        'exports.last=terminal;return terminal;};',
    ].join('\n'));
    const vscode = path.join(dir,'node_modules','vscode');
    await mkdir(vscode,{recursive:true});
    await writeFile(path.join(vscode,'index.js'),'exports.env='+JSON.stringify({appRoot:app,shell:process.execPath}));
    const bundle = path.join(dir,'desktop.cjs');
    await build({entryPoints:[path.resolve(import.meta.dirname,'../vscode/src/desktop-terminal.ts')],outfile:bundle,
        bundle:true,platform:'node',format:'cjs',target:'node20',external:['vscode'],logLevel:'silent'});
    const {DesktopTerminals:Terminals,desktopShell} = require(bundle) as typeof import('../vscode/src/desktop-terminal.ts');
    const endpoint='https://gateway.test', events: RunEvent[]=[];
    const state = {trusted:true,operator:true,validated:0};
    const host = new Terminals({
        desktopTargetCurrent:(origin,user) => state.trusted && endpoint===origin && user==='ada',
        authorizeDesktopTarget:async () => {
            ++state.validated;
            if (!state.operator) throw new Error('Ruolo revocato');
            return root;
        },
    },event=>events.push(event));
    t.after(()=>host.dispose());
    const chat={userId:'ada',path:root,conversationId:'first'};
    const request=(action:string, message:Record<string,unknown>={}, target:unknown=chat) =>
        host.request({endpoint} as GatewayClient,target,action,message);
    return {request,chat,events,host,state,root,endpoint,desktopShell,get last(){return require(pty).last;}};
}

test('desktop preparation reuses a matching session and frees only untouched warm slots at capacity',async t=>{
    const f=await fixture(t);
    const open=async (conversationId:string,reuse=true)=>{
        const result=await f.request('open',{reuse},{...f.chat,conversationId});
        assert.ok(result && 'id' in result);
        return result.id;
    };
    const first=await open('first'), used=f.last;
    assert.equal(await open('first'),first);
    await f.request('input',{sessionId:first,data:'pwd\n'});
    await open('second');
    const unused=f.last;
    await open('third',false);
    await open('fourth',false);
    await open('fifth',false);
    assert.ok(unused.killed);
    assert.ok(!used.killed);
    await assert.rejects(open('sixth'),/quattro/);
});

test('Windows shell retains the profile and Path without forwarding editor or gateway configuration',async t=>{
    const {desktopShell}=await fixture(t);
    const detected='C:\\Program Files\\PowerShell\\7\\pwsh.exe';
    const input={Path:'C:\\Windows\\System32',COMSPEC:'C:\\Windows\\System32\\cmd.exe',UserProfile:'C:\\Users\\Ada',
        NODE_OPTIONS:'ignored',VSCODE_IPC_HOOK_CLI:'private',YED1Z_GATEWAY:'private'};
    const {shell,env}=desktopShell('win32',detected,input);
    assert.equal(shell,detected);
    assert.deepEqual(env,{PATH:input.Path,ComSpec:input.COMSPEC,USERPROFILE:input.UserProfile,TERM:'xterm-256color',COLORTERM:'truecolor'});
    assert.equal(desktopShell('win32','powershell.exe',input).shell,input.COMSPEC);
    assert.throws(()=>desktopShell('win32','powershell.exe',{ComSpec:'cmd.exe'}));
});

test('editor terminal uses host shell, authorized folder and bounded live PTY events',async t=>{
    const f=await fixture(t);
    const opened=await f.request('open',{cols:88,rows:30,relativePath:'Documenti',shell:'ignored',command:'ignored',args:['ignored'],cwd:'/'});
    assert.ok(opened && 'id' in opened);
    assert.equal(opened.serverId,'desktop');
    assert.match(opened.id,/^desktop-/u);
    const sessionId=opened.id, pty=f.last;
    assert.equal(pty.shell,process.execPath);
    assert.deepEqual(pty.args,[]);
    assert.equal(pty.opts.cwd,path.join(f.root,'Documenti'));
    assert.equal(opened.cwd,pty.opts.cwd);
    assert.equal(pty.writes.length,0);
    assert.deepEqual((await f.request('list')),{sessions:[opened]});
    await f.request('resize',{sessionId,cols:97,rows:34});
    assert.deepEqual(pty.dimensions,[97,34]);
    await f.request('input',{sessionId,data:'Buondì\r'});
    await f.request('input',{sessionId,data:'\x03'});
    assert.deepEqual(pty.writes,['Buondì\r','\x03']);
    await assert.rejects(f.request('input',{sessionId,data:'😊'.repeat(5000)}));
    pty.output('αβγ');
    const before=await f.request('snapshot',{sessionId});
    assert.ok(before && 'buffer' in before);
    assert.equal(before.seq,1);
    assert.equal(before.buffer,'αβγ');
    assert.equal(f.events[0].ownerId,'ada');
    assert.deepEqual(f.events[0].data,{sessionId,seq:1,chunk:'αβγ'});
    for (let i=0;i<36;i++) pty.output('X'.repeat(8192));
    pty.output('Finito\r\n');
    pty.exit({exitCode:7});
    const after=await f.request('snapshot',{sessionId});
    assert.ok(after && 'buffer' in after);
    assert.equal(after.status,'closed');
    assert.equal(after.seq,38);
    assert.equal(after.buffer.length,256*1024);
    assert.ok(after.buffer.endsWith('Finito\r\n'));
    assert.equal(f.events.at(-1)?.type,'terminal.closed');
    assert.equal(f.events.at(-1)?.data?.exitCode,7);
    await assert.rejects(f.request('input',{sessionId,data:'x'}));
    await f.request('close',{sessionId});
    assert.deepEqual(await f.request('list'),{sessions:[]});
});

test('editor terminal never shares a PTY across choices or conversations and drops revoked access',async t=>{
    const f=await fixture(t);
    if(process.platform!=='win32') {
        await symlink(path.join(f.root,'Documenti'),path.join(f.root,'alias'));
        await assert.rejects(f.request('open',{relativePath:'alias'}));
    }
    for (const relativePath of ['..','../altro','C:/Users','.ssh','.config','/tmp','a\\..\\b']) await assert.rejects(f.request('open',{relativePath}));
    await assert.rejects(f.request('open',{}, {...f.chat,path:path.dirname(f.root)}));
    await assert.rejects(f.request('open',{}, {...f.chat,choiceId:'other'}));
    const opened=await f.request('open');
    assert.ok(opened && 'id' in opened);
    const sessionId=opened.id;
    for (const target of [{...f.chat,conversationId:'second'},{userId:'ada',choiceId:'pick',path:f.root}]) {
        assert.deepEqual(await f.request('list',{},target),{sessions:[]});
        for (const action of ['input','snapshot','resize','close']) await assert.rejects(f.request(action,{sessionId,data:'x'},target));
    }
    assert.equal(f.last.killed,false);
    assert.deepEqual(f.last.writes,[]);
    f.host.reconcile(f.endpoint,{id:'ada',role:'viewer'});
    assert.equal(f.last.killed,true);
    await assert.rejects(f.request('input',{sessionId,data:'x'}));
    f.state.operator=false;
    await assert.rejects(f.request('open'),/revocato/);
    f.state.operator=true;
    for(let i=0;i<4;i++) await f.request('open');
    await assert.rejects(f.request('open'),/quattro/);
    f.state.trusted=false;
    await assert.rejects(f.request('list'));
    assert.equal(f.last.killed,true);
    f.state.trusted=true;
    const pending=f.request('open');
    f.host.dispose();
    await assert.rejects(pending);
    assert.deepEqual(await f.request('list'),{sessions:[]});
});

test('paged chat updates only retire terminals for removed or rebound conversations',async t=>{
    const f=await fixture(t);
    const user={id:'ada',role:'operator'};
    const page=(ids:string[],directory?:string)=>f.host.reconcile(f.endpoint,user,{
        projects:[{id:'p',ownerId:user.id,editorFolder:{path:f.root,deviceRoot:true}}],
        conversations:directory?[{id:'first',ownerId:user.id,projectId:'p',editorChatFolder:{path:directory}}]:[],
        chatArchive:{ids},
    } as Bootstrap);
    await f.request('open');
    page(['first']);
    page(['first'],f.root);
    assert.equal(f.last.killed,false);
    page(['first'],path.join(f.root,'Documenti'));
    assert.equal(f.last.killed,true);
    await f.request('open');
    page([]);
    assert.equal(f.last.killed,true);
    await f.request('open');
    f.host.reconcile(f.endpoint,{id:'different',role:'admin'});
    assert.equal(f.last.killed,true);
});

test('desktop activity keeps the PTY alive until a full idle interval after the last output',async t=>{
    const f=await fixture(t);
    t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()});
    const opened=await f.request('open');
    assert.ok(opened && 'id' in opened);
    const pty=f.last;
    for(let i=0;i<35;i++) {
        t.mock.timers.tick(60_000);
        pty.output('progress');
    }
    t.mock.timers.tick(30*60_000-1);
    assert.equal(pty.killed,false);
    assert.equal(f.events.filter(event=>event.type==='terminal.idle').length,1);
    t.mock.timers.tick(1);
    assert.equal(pty.killed,true);
});
