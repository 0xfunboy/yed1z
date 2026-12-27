import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {lstat, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type {Approval, Conversation, Evidence, FullAccessGrant, Project, Run} from '../src/contracts.ts';
import {defaultConfig} from '../src/config.ts';
import {RunnerJournal} from '../src/execution/runner-journal.ts';
import {executeServerCommand,cleanServerOutput} from '../src/execution/server-command.ts';
import {directoryIdentity,machineFingerprint} from '../src/execution/workbench-fs.ts';
import {Workspace} from '../src/execution/workspace.ts';
import {commandSandboxAvailable} from '../src/execution/controlled-command.ts';
import {quoteRemote} from '../src/execution/index.ts';
import type {ExecutionTarget} from '../src/execution/types.ts';
import {fullAccessActive, nativeServerTurn, projectCommand, unattendedCommandTurn} from '../src/full-access.ts';
import {Application} from '../src/server.ts';
import {conversationDestination} from '../src/shared/conversation-destination.ts';
import {now} from '../src/util.ts';

const cwd='projects/example';
type Command={executable:string; args:string[]; before?:()=>Promise<void>; serverExecution?:unknown};

async function fixture(t:test.TestContext,kind:'local'|'ssh',commands:(Command|string|undefined)[]=[]) {
    const dir=await mkdtemp(path.join(tmpdir(),'yed1z-admin-server-'));
    const root=path.join(dir,'home'), child=path.join(root,cwd), oldPath=process.env.PATH, oldHome=process.env.HOME;
    let active: Application|undefined;
    t.after(async()=>{
        try { await active?.close(); }
        finally {
            if(oldPath===undefined)delete process.env.PATH; else process.env.PATH=oldPath;
            if(oldHome===undefined)delete process.env.HOME; else process.env.HOME=oldHome;
            await rm(dir,{recursive:true,force:true});
        }
    });
    await mkdir(child,{recursive:true});
    process.env.HOME=root;
    await writeFile(path.join(root,'projects','marker.txt'),'API_TOKEN=sensitive-test-value\nfixture-only');
    await writeFile(path.join(child,'proof.txt'),'fixture');
    await writeFile(path.join(child,'.npmrc'),'');
    await writeFile(path.join(child,'.env'),'');
    execFileSync('git',['init','-q',child],{env:{PATH:oldPath,HOME:root,GIT_CONFIG_NOSYSTEM:'1'}});
    const target:ExecutionTarget={
        kind,id:'fixture',nodeId:'strix01',commands:[],workspaceRoot:root,workspaceSubdirectoriesOnly:true,
        ...(kind==='ssh' && {sshHost:'fixture',runnerStateDirectory:path.join(dir,'journal')})
    };
    if(kind==='ssh') {
        // Exercise the real protocol and runner exclusively in the temporary tree.
        const config=path.join(dir,'runner.json');
        const runner=path.resolve(import.meta.dirname,'../src/execution/runner-entry.ts');
        await writeFile(config,JSON.stringify({targets:[target]}));
        await writeFile(path.join(dir,'ssh'),'#!/bin/sh\nexec '+[process.execPath,runner,'--config',config,'--target',target.id].map(quoteRemote).join(' ')+'\n',{mode:0o700});
        process.env.PATH=dir+path.delimiter+oldPath;
    }
    let index=0;
    const prompts:string[]=[];
    const app=new Application({directory:path.join(dir,'state'),config:{
        ...defaultConfig(),port:0,telemetryIntervalMs:300000,targets:[],
        providers:[{id:'http-model',label:'Fixture',kind:'openai-compatible',enabled:true,nodeIds:[],resourceGroupIds:[],
            baseUrl:'http://127.0.0.1:1/v1',models:[{model:'chat',label:'Chat',contextWindow:32000,capabilities:['chat','tools']}]}]
    },complete:async request=>{
        prompts.push(JSON.stringify(request.messages));
        const reply=commands[index++];
        const command=typeof reply==='string' ? undefined : reply;
        if (command) {
            const tool=request.tools?.find(tool=>tool.name==='run_command');
            assert.ok(tool,'Missing server command tool');
            assert.ok(!Object.hasOwn(tool.parameters.properties as object,'serverExecution'));
            await command.before?.();
        }
        return {
            text:typeof reply==='string' ? reply : command?'':'Verifica conclusa.',
            toolCalls:command?[{id:'command'+index,name:'run_command',arguments:JSON.stringify({...command,cwd})}]:[],
            usage:{inputTokens:10,outputTokens:10},quota:{state:'unknown',source:'unknown',observedAt:now()},
            metrics:{totalMs:1,sources:{usage:'provider',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}}
        };
    }});
    active=app;
    const owner=app.store.createUser('Owner','admin');
    app.catalog.seed(owner.user);
    const routeId=app.catalog.models(owner.user)[0]!.id;
    const port=await app.listen();
    app.config.targets.push(target);
    async function api<T>(endpoint:string,body:unknown,status=200,method='POST',token=owner.token):Promise<T> {
        const response=await fetch('http://127.0.0.1:'+port+'/api/'+endpoint,{method,
            headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
        const data=await response.json();
        assert.equal(response.status,status,JSON.stringify(data));
        return data as T;
    }
    const {conversation,project}=await api<{conversation:Conversation;project:Project}>(
        'workbench/servers/configured%3Afixture/conversations',{routeId,serverPath:root},201);
    const base='conversations/'+conversation.id, access=base+'/full-access';
    const expectedWorkspace=conversationDestination(project,conversation);
    const input={expectedWorkspace,confirm:true,durationMinutes:60};
    const grant=async (mode?:FullAccessGrant['serverExecution'],previousGrantId?:string)=>{
        const {grant}=await api<{grant:FullAccessGrant}>(access,{...input,serverExecution:mode,previousGrantId});
        assert.equal(grant.serverExecution,mode);
        return grant;
    };
    const send=(fullAccessGrantId:string,status=202,text='Controlla Git e la configurazione nella cartella projects/example.')=>api<Run>(base+'/messages',{
        text,mode:'chat',routeId,
        expectedWorkspace,permissions:{write:true,commands:true,deploy:false},fullAccessGrantId,webSearch:false,
        routing:{strategy:'pinned',fallbackRouteIds:[],automaticFallback:false}
    },status);
    return {api,app,owner,base,access,input,grant,send,child,prompts,target};
}

test('HTTP server access requires the owner, current administrator role and private chat revision',async t=>{
    const {api,app,owner,base,access,input,grant,send}=await fixture(t,'local');
    const native={...input,serverExecution:'native-v1'};
    await api(access,native,404,'POST',app.store.createUser('Other','admin').token);
    await api(access,{...input,serverExecution:'unknown'},400);
    await api(access,{...native,expectedWorkspace:'changed'},409);
    const old=await grant();
    const isolated=await grant('isolated-v1',old.id);
    await api(access,{...native,previousGrantId:old.id},409);
    const direct=await grant('native-v1',isolated.id);
    assert.notEqual(direct.id,isolated.id);
    await send(isolated.id,403);
    app.store.put('user',{...owner.user,role:'operator'});
    await api(access,native,403);
    await send(direct.id,403);
    app.store.put('user',owner.user);
    await api(base+'/visibility',{visibility:'project',expectedRevision:0},200,'PATCH');
    await api(access,native,403);
    await send(direct.id,403);
    await api(base+'/visibility',{visibility:'private',expectedRevision:1},200,'PATCH');
    await send(direct.id,403);
    const fresh=await grant('native-v1');
    await api(access,{grantId:fresh.id},200,'DELETE');
    await send(fresh.id,403);
});

test('revoking Full Access while the model is preparing a command prevents a native launch and a fallback approval',
    {timeout:20_000,skip:process.platform!=='linux'||process.getuid?.()===0},async t=>{
    const commands:Command[]=[{executable:'git',args:['status','--short']}];
    const {app,api,grant,send,child,access}=await fixture(t,'local',commands);
    const issued=await grant('native-v1');
    let revoked=false;
    commands.push({executable:'bash',args:['-c','echo changed > proof.txt'],before:async()=>{
        await api(access,{grantId:issued.id},200,'DELETE');
        revoked=true;
    }});
    const accepted=await send(issued.id);
    await app.orchestrator.idle(accepted.id);
    assert.ok(revoked);
    assert.deepEqual(app.store.all<Approval>('approval').filter(a=>a.runId===accepted.id),[]);
    assert.equal(await readFile(path.join(child,'proof.txt'),'utf8'),'fixture');
});

test('revoking native Full Access during an SSH approval prevents launch without quarantining the workspace',
    {timeout:20_000,skip:process.platform!=='linux'||process.getuid?.()===0},async t=>{
    // A Git pathspec without the explicit separator requires a manual decision.
    const {app,api,grant,send,owner,access,target}=await fixture(t,'ssh',[{executable:'git',args:['ls-files','*.txt']}]);
    const issued=await grant('native-v1');
    const prompted=new Promise<void>(resolve=>{
        app.store.events.on('event',event=>{if(event.type==='approval.created')resolve();});
    });
    const accepted=await send(issued.id);
    await Promise.race([app.orchestrator.idle(accepted.id),prompted]);
    const pending=app.store.all<Approval>('approval').find(a=>a.runId===accepted.id && a.status==='pending');
    assert.ok(pending?.operationId);
    assert.equal(pending.kind,'command');
    await api(access,{grantId:issued.id},200,'DELETE');
    app.orchestrator.decide(owner.user,pending.id,true);
    await app.orchestrator.idle(accepted.id);
    const run=app.store.require<Run>('run',accepted.id);
    assert.equal(run.operations?.find(op=>op.id===pending.operationId)?.state,'denied',run.error);
    const journal=new RunnerJournal(target.runnerStateDirectory!,[]);
    try {
        const remote=journal.get(pending.operationId);
        assert.equal(remote?.state,'denied');
        assert.deepEqual(remote?.processes,[]);
    } finally {journal.close();}
    await app.orchestrator.assertWorkspaceWritable(app.store.require<Project>('project',run.projectId));
});

for (const mode of [undefined,'isolated-v1'] as const) test('a model cannot opt an isolated grant into server execution '+String(mode),
    {timeout:30_000},async t=>{
    if(!await commandSandboxAvailable(AbortSignal.timeout(8000)))return t.skip('Requires the Linux runner sandbox');
    const commands:(Command|undefined)[]=[];
    const {app,grant,send,child}=await fixture(t,'ssh',commands);
    const issued=await grant(mode);
    commands.push({executable:'bash',args:['-c','test ! -e ../marker.txt || echo changed > proof.txt'],
        serverExecution:{mode:'native-v1',path:child}});
    const accepted=await send(issued.id);
    await app.orchestrator.idle(accepted.id);
    const run=app.store.require<Run>('run',accepted.id);
    assert.equal(run.fullAccess?.serverExecution,mode);
    assert.ok(run.tasks[0]!.actions?.length,run.error);
    assert.equal(nativeServerTurn(app.store,run,run.tasks[0]!,'fixture'),false);
    assert.equal(await readFile(path.join(child,'proof.txt'),'utf8'),'fixture');
});

for(const args of [
    ['grep','-n','-I','-i','-E','fixture|alternate','--','*.txt'],
    ['grep','--untracked','-n','-E','fixture|alternate','--','*.txt'],
    ['status','--short','--ignored=matching','--','proof.txt','sample/*'],
    ['check-ignore','-v','--','sample/output.tmp']
])test('isolated Full Access submits git '+args.join(' ')+' without a prompt and keeps the repository metadata masked',
    {timeout:30_000},async t=>{
    if(!await commandSandboxAvailable(AbortSignal.timeout(8000)))return t.skip('Requires the Linux runner sandbox');
    const {app,grant,send,child}=await fixture(t,'ssh',[{executable:'git',args}]);
    const env={PATH:process.env.PATH,HOME:process.env.HOME,GIT_CONFIG_NOSYSTEM:'1'};
    await writeFile(path.join(child,'.gitignore'),'*.tmp\n');
    execFileSync('git',['add','--','proof.txt'],{cwd:child,env});
    const result=execFileSync('git',args,{cwd:child,env,encoding:'utf8'});
    assert.match(result,args[0]==='grep'?/proof\.txt:1:fixture/:args[0]==='status'?/A  proof\.txt/:/sample\/output\.tmp/);
    const prompted=new Promise<void>(resolve=>{
        app.store.events.on('event',event=>{if(event.type==='approval.created')resolve();});
    });
    const accepted=await send((await grant('isolated-v1')).id);
    await Promise.race([app.orchestrator.idle(accepted.id),prompted]);
    assert.deepEqual(app.store.all<Approval>('approval').filter(a=>a.runId===accepted.id),[]);
    const run=app.store.require<Run>('run',accepted.id);
    assert.equal(run.fullAccess?.serverExecution,'isolated-v1');
    assert.equal(run.operations?.[0]?.fullAccessApproved,true,run.error);
    assert.equal(run.operations?.[0]?.executionWorkspace,cwd);
    // Permission to start the process must never unmask the sandbox's .git directory.
    const receipt=app.store.require<Evidence>('evidence',run.operations![0].evidenceId!);
    assert.equal(receipt.ok,false);
    assert.match(receipt.output,/not a git repository/i);
});

for(const kind of ['local','ssh'] as const) test('HTTP admin server chat runs git status and git grep without prompts and sees the project sibling on '+kind,
    {timeout:45_000,skip:process.platform!=='linux'||process.getuid?.()===0},async t=>{
    const commands=[
        {executable:'git',args:['status','--short','--branch','--untracked-files=normal']},
        {executable:'git',args:['status','--short','--ignored=matching','--','src/core','src/widgets','sample/output*']},
        {executable:'git',args:['check-ignore','-v','--','src/core/foo.ts','src/widgets/bar.ts','sample/output.tmp']},
        {executable:'git',args:['ls-files','--','*[Tt]racked*.txt']},
        {executable:'git',args:['grep','-n','-I','-i','-E','searchTarget|alternateTarget','--','*.txt']},
        {executable:'git',args:['grep','-nF','npm install -g','--','tracked.txt']},
        {executable:'git',args:['grep','--untracked','-n','-E','compileWidget|WidgetCompiled']},
        {executable:'git',args:['ls-files','-co','--exclude-standard','--','*.js']},
        {executable:'npm',args:['run','build']},
        {executable:'bash',args:['-c','test -f .env && test -f .npmrc && cat ../marker.txt && pwd']}
    ];
    const {app,api,grant,send,child,access}=await fixture(t,kind,commands);
    await mkdir(path.join(child,'sample'));
    await writeFile(path.join(child,'.gitignore'),'*.tmp\n');
    await writeFile(path.join(child,'sample','output.tmp'),'ignored');
    await writeFile(path.join(child,'tracked.txt'),'header\nSearchTarget\nnpm install -g example\n');
    await writeFile(path.join(child,'untracked.js'),'function compileWidget() {}\n');
    await writeFile(path.join(child,'.npmrc'),'offline=true\nupdate-notifier=false\n');
    await writeFile(path.join(child,'package.json'),JSON.stringify({scripts:{build:'node --check untracked.js'}}));
    execFileSync('git',['add','--','tracked.txt'],{cwd:child,env:{PATH:process.env.PATH,HOME:process.env.HOME,GIT_CONFIG_NOSYSTEM:'1'}});
    const issued=await grant('native-v1');
    const prompted=new Promise<void>(resolve=>{
        app.store.events.on('event',event=>{if(event.type==='approval.created')resolve();});
    });
    const accepted=await send(issued.id);
    await Promise.race([app.orchestrator.idle(accepted.id),prompted]);
    const run=app.store.require<Run>('run',accepted.id);
    assert.equal(run.fullAccess?.serverExecution,'native-v1');
    assert.deepEqual(app.store.all<Approval>('approval').filter(a=>a.runId===run.id),[]);
    assert.equal(run.status,'succeeded',run.error);
    const receipts=app.store.all<Evidence>('evidence').filter(item=>item.runId===run.id && item.title==='run_command');
    assert.equal(receipts.length,commands.length,JSON.stringify(run.tasks[0]!.actions));
    for (const receipt of receipts) assert.equal(receipt.ok,true,receipt.output);
    const output=receipts.map(r=>r.output).join('\n');
    assert.match(output,/\?\? proof\.txt/);
    assert.match(output,/!! sample\/output\.tmp/);
    assert.match(output,/\.gitignore:1:\*\.tmp\s+sample\/output\.tmp/);
    assert.ok(receipts.some(item=>item.output.trim()==='tracked.txt'),output);
    assert.match(output,/tracked\.txt:2:SearchTarget/);
    assert.match(output,/tracked\.txt:3:npm install -g example/);
    assert.match(output,/untracked\.js:1:function compileWidget/);
    assert.ok(receipts.some(item=>item.output.trim()==='untracked.js'),output);
    assert.match(output,/node --check untracked\.js/);
    assert.ok(output.includes('fixture-only'+child),output);
    assert.doesNotMatch(JSON.stringify({receipts,run}),/sensitive-test-value/);
    assert.ok(run.operations?.every(op=>op.fullAccessApproved));
    const task=run.tasks[0]!;
    assert.equal(nativeServerTurn(app.store,run,task,'fixture'),true);
    assert.equal(nativeServerTurn(app.store,run,task,'different'),false);
    assert.equal(nativeServerTurn(app.store,run,{...task,role:'coder'},'fixture'),false);
    assert.equal(nativeServerTurn(app.store,{...run,mode:'mission'},task,'fixture'),false);
    assert.equal(fullAccessActive(app.store,{...run,fullAccess:{grantId:issued.id,expiresAt:issued.expiresAt}}),false);
    await api(access,{grantId:issued.id},200,'DELETE');
    assert.equal(nativeServerTurn(app.store,run,task,'fixture'),false);
});

for (const kind of ['local','ssh'] as const) test('unattended Full Access binds every command to the private administrator chat on '+kind,
    {timeout:30_000,skip:process.platform!=='linux'||process.getuid?.()===0},async t=>{
    const commands:(Command|string)[]=[];
    const {app,api,grant,send,access,input,child,owner,base,prompts}=await fixture(t,kind,commands);
    const previous=await grant('native-v1');
    assert.equal(previous.commandPolicy,undefined);
    const requested={...input,serverExecution:'native-v1',commandPolicy:'unattended-v1',previousGrantId:previous.id};
    await api(access,{...requested,confirm:false},400);
    await api(access,{...requested,commandPolicy:'unknown'},400);
    const {grant:issued}=await api<{grant:FullAccessGrant}>(access,requested);
    assert.equal(issued.commandPolicy,'unattended-v1');
    assert.equal(issued.serverExecution,'native-v1');
    assert.notEqual(issued.id,previous.id);
    await send(previous.id,403);
    const prompted=new Promise<void>(resolve=>{
        app.store.events.on('event',event=>{if(event.type==='approval.created')resolve();});
    });
    const check=async(text:string,batch:Command[])=>{
        commands.push(...batch,'Verifica conclusa.');
        const start=prompts.length;
        const accepted=await send(issued.id,202,text);
        await Promise.race([app.orchestrator.idle(accepted.id),prompted]);
        const run=app.store.require<Run>('run',accepted.id);
        assert.equal(run.fullAccess?.grantId,issued.id);
        assert.equal(run.fullAccess?.commandPolicy,'unattended-v1');
        assert.equal(fullAccessActive(app.store,{...run,fullAccess:{...run.fullAccess!,commandPolicy:undefined}}),false);
        const primary=run.tasks[0]!;
        assert.equal(unattendedCommandTurn(app.store,run,primary),true);
        const delegated={...run,id:run.id+'_delegated'};
        app.store.put('run-access',{id:'run-access_'+delegated.id,grants:[{userId:'other',capabilities:['steer']}]});
        assert.equal(fullAccessActive(app.store,delegated),false);
        assert.equal(unattendedCommandTurn(app.store,delegated,{...primary,runId:delegated.id}),false);
        assert.equal(unattendedCommandTurn(app.store,run,{...primary,role:'coder'}),false);
        assert.equal(unattendedCommandTurn(app.store,{...run,mode:'mission'},primary),false);
        assert.equal(unattendedCommandTurn(app.store,{...run,background:{deadlineAt:now()}},primary),false);
        const prompt=prompts[start]!;
        assert.match(prompt,/directly on the registered server/i);
        assert.match(prompt,/no further command approval/i);
        assert.doesNotMatch(prompt,/ask before installing|separate system installation|new system dependencies require/i);
        assert.deepEqual(app.store.all<Approval>('approval').filter(a=>a.runId===run.id),[]);
        assert.equal(run.status,'succeeded',run.error);
        assert.equal(run.operations?.length,batch.length);
        assert.ok(run.operations?.every(op=>op.fullAccessApproved && op.state==='succeeded'));
        const receipts=app.store.all<Evidence>('evidence').filter(e=>e.runId===run.id && e.title==='run_command');
        assert.equal(receipts.length,batch.length);
        assert.ok(receipts.every(e=>e.ok));
        return receipts.map(e=>e.output.trim());
    };
    const file=path.join(child,'proof.txt');
    const first=await check('Controlla Git e leggi la prova nella cartella projects/example.',[
        {executable:'git',args:['hash-object','--no-filters',file]},
        {executable:'/bin/cat',args:[file]}
    ]);
    assert.ok(first.some(output=>/^[0-9a-f]{40,64}$/u.test(output)));
    assert.ok(first.includes('fixture'));
    // A shell function shadows the package manager. Nothing is installed.
    const second=await check('Controlla la versione di Git e simula il comando nella stessa cartella.',[
        {executable:'git',args:['version','--build-options']},
        {executable:'/bin/bash',args:['-c','brew() { printf "simulated %s" "$*"; }; brew install fixture-only']}
    ]);
    assert.ok(second.some(output=>output.includes('git version ')));
    assert.ok(second.includes('simulated install fixture-only'));
    app.store.put('user',{...owner.user,role:'operator'});
    await send(issued.id,403);
    await api(access,requested,403);
    app.store.put('user',owner.user);
    await api(base+'/visibility',{visibility:'project',expectedRevision:0},200,'PATCH');
    await api(access,{...requested,previousGrantId:undefined},403);
    await send(issued.id,403);
    await api(base+'/visibility',{visibility:'private',expectedRevision:1},200,'PATCH');
    await send(issued.id,403);
    assert.equal(await readFile(file,'utf8'),'fixture');
});

for(const isolated of [false,true])test('guidance requires matching consent and preserves '+(isolated?'isolated unattended':'direct')+' commands',
    {timeout:20_000,skip:process.platform!=='linux'||process.getuid?.()===0},async t=>{
    const commands:(Command|undefined)[]=[];
    const {app,api,grant,send,base,input,access}=await fixture(t,isolated?'ssh':'local',commands);
    const issued=isolated ? (await api<{grant:FullAccessGrant}>(access,
        {...input,serverExecution:'isolated-v1',commandPolicy:'unattended-v1'})).grant : await grant('native-v1');
    const prompted=new Promise<void>(resolve=>{
        app.store.events.on('event',event=>{if(event.type==='approval.created')resolve();});
    });
    commands.push({executable:'git',args:isolated?['version','--build-options']:['status','--short'],before:async()=>{
        const run=app.store.all<Run>('run')[0]!;
        const followup={mode:'chat',text:'Controlla anche il percorso.',permissions:{write:true,commands:true,deploy:false}};
        const select={revision:1,guideRun:run.id};
        const queue={id:'manual',afterRunId:run.id,offerGuidance:true};
        await api(base+'/messages',{...followup,queue},202);
        await api(base+'/queue/manual',select,409,'PATCH');
        await api(base+'/queue/manual',{revision:1},200,'DELETE');
        await api(base+'/messages',{...followup,fullAccessGrantId:issued.id,queue:{...queue,id:'direct'}},202);
        await api(base+'/queue/direct',select,200,'PATCH');
    }},isolated?{executable:'git',args:['hash-object','proof.txt']}:{executable:'pwd',args:[]});
    const accepted=await send(issued.id);
    await Promise.race([app.orchestrator.idle(accepted.id),prompted]);
    const run=app.store.require<Run>('run',accepted.id);
    assert.deepEqual(app.store.all<Approval>('approval').filter(a=>a.runId===run.id),[]);
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(nativeServerTurn(app.store,run,run.tasks[0]!,'fixture'),!isolated);
    assert.deepEqual(run.guidance?.map(note=>note.id),['direct']);
    assert.equal(run.operations?.length,2);
    assert.ok(run.operations?.every(op=>op.fullAccessApproved && op.state==='succeeded'));
    assert.equal(run.permissions.deploy,false);
});

test('HTTP server chat can query the real user bus without extra approval',{timeout:45_000,skip:process.platform!=='linux'||process.getuid?.()===0},async t=>{
    const args=['--user','show','--property=Version'];
    const version=spawnSync('systemctl',args,{encoding:'utf8',timeout:3000,
        env:{PATH:process.env.PATH,XDG_RUNTIME_DIR:'/run/user/'+process.getuid!()}});
    if(version.status!==0) return t.skip('Requires an active user systemd session');
    const {app,grant,send}=await fixture(t,'ssh',[{executable:'systemctl',args}]);
    const accepted=await send((await grant('native-v1')).id);
    await app.orchestrator.idle(accepted.id);
    const run=app.store.require<Run>('run',accepted.id);
    assert.deepEqual(app.store.all<Approval>('approval').filter(a=>a.runId===run.id),[]);
    assert.equal(run.status,'succeeded',run.error);
    const receipt=app.store.all<Evidence>('evidence').find(item=>item.runId===run.id && item.title==='run_command');
    assert.ok(receipt?.ok,receipt?.output);
    assert.match(version.stdout,/^Version=.+/);
    assert.ok(receipt.output.includes(version.stdout.trim()),receipt.output);
});

test('server user service queries stay distinct from actions, external hosts and privileged operations',()=>{
    const query=(args:string[],direct=true)=>projectCommand({executable:'systemctl',args},false,direct);
    assert.ok(query(['--user','status','example.service','--no-pager']));
    assert.equal(query(['--user','status','example.service'],false),false);
    assert.equal(query(['--user','--host=other','status','example.service']),false);
    assert.equal(query(['--user','mask','status']),false);
    assert.equal(query(['--user','restart','example.service']),false);
    assert.equal(projectCommand({executable:'sudo',args:['id']},false,true),false);
});

test('native timeout keeps partial output, confirms only its own scope and continues with another check',
    {timeout:45_000,skip:process.platform!=='linux'||process.getuid?.()===0},async t=>{
    const bus=spawnSync('systemctl',['--user','show','--property=Version'],{timeout:3000,
        env:{PATH:process.env.PATH,XDG_RUNTIME_DIR:'/run/user/'+process.getuid!()}});
    if(bus.status!==0)return t.skip('Requires an active user systemd session');
    const commands=[{executable:'bash',args:['-c','echo partial-receipt; sleep 6'],timeoutMs:1000},
        {executable:'git',args:['rev-parse','--is-inside-work-tree']}];
    const {app,grant,send}=await fixture(t,'ssh',commands);
    const accepted=await send((await grant('native-v1')).id);
    await app.orchestrator.idle(accepted.id);
    const run=app.store.require<Run>('run',accepted.id);
    assert.equal(run.status,'succeeded',run.error);
    const results=app.store.all<Evidence>('evidence').filter(item=>item.runId===run.id && item.title==='run_command');
    const first=results.find(item=>item.output.includes('partial-receipt'));
    assert.equal(first?.ok,false);
    const [receipt]=first!.details?.execution as import('../src/execution/types.ts').ExecutionEvidence[];
    assert.equal(receipt.serverStopConfirmed,true);
    assert.equal(receipt.sandboxStopConfirmed,undefined);
    assert.ok(results.some(r=>r.ok && r.output.includes('true')));
});

for(const kind of ['local','ssh'] as const) test('Direct commands track project changes from a home chat and find user tools on '+kind,
    {timeout:45_000,skip:process.platform!=='linux'||process.getuid?.()===0},async t=>{
    const tool='yed1z-test-cli';
    const {app,grant,send,child}=await fixture(t,kind,[
        {executable:tool,args:[]},
        {executable:'bash',args:['-c','command -v '+tool+' && rm proof.txt && echo changed > .env']}
    ]);
    const bin=path.resolve(child,'../../.local/bin');
    await mkdir(bin,{recursive:true});
    await writeFile(path.join(bin,tool),'#!/bin/sh\necho updated > proof.txt\necho created > created.txt\ncat ../marker.txt\n',{mode:0o700});
    await writeFile(path.join(child,'../marker.txt'),'normal output\n{"authToken":"sensitive-test-value"}\nAuthorization: Basic sensitive-test-value\n');
    const accepted=await send((await grant('native-v1')).id);
    await app.orchestrator.idle(accepted.id);
    const run=app.store.require<Run>('run',accepted.id);
    const receipts=app.store.all<Evidence>('evidence').filter(item=>item.runId===run.id && item.title==='run_command');
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(receipts.length,2);
    for(const receipt of receipts)assert.ok(receipt.ok,receipt.output);
    assert.ok(run.operations?.every(op=>op.fileChangesTruncated && !op.fileChangesUnavailable));
    const first=receipts.find(r=>r.output.includes('normal output'))!;
    assert.deepEqual(first.details?.changedFiles,[cwd+'/created.txt',cwd+'/proof.txt']);
    const last=receipts.find(r=>r.output.includes(tool))!;
    assert.deepEqual(last.details?.changedFiles,[cwd+'/proof.txt']);
    assert.equal((last.details?.fileChanges as {sha256:string|null}[])[0].sha256,null);
    assert.doesNotMatch(JSON.stringify({receipts,run}),/sensitive-test-value/);
});

test('Direct command preparation reports a disappeared directory without starting or quarantining',
    {skip:process.platform!=='linux'||process.getuid?.()===0},async t=>{
    const root=await mkdtemp(path.join(tmpdir(),'yed1z-server-cwd-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    await mkdir(path.join(root,cwd),{recursive:true});
    const operation={kind:'process' as const,executable:'pwd',args:[],cwd,observeChanges:true,serverExecution:{
        mode:'native-v1' as const,path:root,machineIdentity:await machineFingerprint(),directoryIdentity:directoryIdentity(await lstat(root))}};
    const signal=new AbortController().signal;
    const result=await executeServerCommand({target:{kind:'local',id:'fixture',workspaceRoot:root,commands:[]},operation,
        signal,operationId:'fixture',assertWritable:async()=>{},recordProcess:()=>assert.fail('unexpected launch'),
        approve:async()=>{await rm(path.join(root,cwd),{recursive:true});return true;}},new Workspace(root,signal),operation);
    assert.deepEqual(result.data,{notStarted:true,reason:'preparation_failed'});
    assert.deepEqual(result.evidence,[]);
});

test('Direct output masks partial keys, colored credentials and structured tokens before persistence',()=>{
    const result=cleanServerOutput('partial-fixture\n-----END OPENSSH PRIVATE KEY-----\n'
        +'\x1b[32mDB_PASSWORD\x1b[0m=sensitive-fixture\n'
        +'{"authorization":"Basic sensitive-fixture","service_token":"sensitive-fixture"}\nsuite completed');
    assert.doesNotMatch(result,/fixture/);
    assert.match(result,/suite completed/);
});

test('A repeated test after a verified edit gets a fresh process and only one new receipt',
    {timeout:45_000,skip:process.platform!=='linux'||process.getuid?.()===0},async t=>{
    const check={executable:'bash',args:['-c','cd tests && node --require ./bootstrap.cjs --test --test-concurrency=4 *.test.js']};
    const fix={executable:'bash',args:['-c','echo "module.exports = true" > tests/fix.js']};
    const same={executable:'git',args:['status','--short']};
    const {app,grant,send,child}=await fixture(t,'local',[check,same,same,fix,check,check]);
    await mkdir(path.join(child,'tests'));
    await writeFile(path.join(child,'tests/bootstrap.cjs'),'');
    await writeFile(path.join(child,'tests/example.test.js'),"require('./fix.js')");
    const accepted=await send((await grant('native-v1')).id);
    await app.orchestrator.idle(accepted.id);
    const run=app.store.require<Run>('run',accepted.id);
    const ops=run.operations ?? [];
    assert.deepEqual(ops.map(op=>op.state),['failed','succeeded','succeeded','succeeded','succeeded'],run.error);
    assert.deepEqual(ops[3].fileChanges,[{path:cwd+'/tests/fix.js',kind:'created'}]);
    assert.equal(ops[0].digest,ops[4].digest);
    assert.notEqual(ops[0].evidenceId,ops[4].evidenceId);
    const evidence=app.store.require<Evidence>('evidence',ops[4].evidenceId!);
    assert.equal((evidence.details?.commandCheck as {passed?:boolean})?.passed,true);
    assert.equal((evidence.details?.commandCheck as {test?:boolean})?.test,true);
});

test('Replanning distinguishes a skipped targeted pipeline from a host permission failure',
    {timeout:45_000,skip:process.platform!=='linux'||process.getuid?.()===0},async t=>{
    const check={executable:'bash',args:['-c',"node --test example.test.js 2>&1 | grep '^# pass'"]};
    const {app,grant,send,child,prompts}=await fixture(t,'local',[check,check,check,check]);
    await writeFile(path.join(child,'example.test.js'),'');
    const accepted=await send((await grant('native-v1')).id);
    await app.orchestrator.idle(accepted.id);
    assert.match(prompts.at(-1)!,/Earlier sandbox errors are historical/);
    assert.match(prompts.at(-1)!,/tests on 1 selected file/);
    assert.match(prompts.at(-1)!,/wrapper exit code alone/);
});

test('An explicit full suite request gets a distinct run after a successful targeted test',
    {timeout:45_000,skip:process.platform!=='linux'||process.getuid?.()===0},async t=>{
    const small={executable:'node',args:['--test','one.test.js']};
    const full={executable:'node',args:['--test']};
    const {app,grant,send,child,prompts}=await fixture(t,'local',[small,undefined,full]);
    await writeFile(path.join(child,'one.test.js'),'');
    await writeFile(path.join(child,'two.test.js'),'');
    const accepted=await send((await grant('native-v1')).id,202,'Esegui la suite completa nella cartella projects/example.');
    await app.orchestrator.idle(accepted.id);
    const run=app.store.require<Run>('run',accepted.id);
    assert.deepEqual(run.operations?.map(op=>op.state),['succeeded','succeeded'],run.error);
    assert.match(prompts[2],/full suite/i);
    assert.equal(run.delivery?.status,'verified');
    assert.equal(run.delivery?.items[0]?.evidenceId,run.operations?.at(-1)?.evidenceId);
});

test('A request to finish open items reviews independent work once and preserves earlier effects',
    {timeout:45_000,skip:process.platform!=='linux'||process.getuid?.()===0},async t=>{
    const first={executable:'bash',args:['-c','echo proof >> first.txt']};
    const deferred='Per il benchmark serve un indirizzo. Nel frattempo posso partire dal modulo senza attendere la scelta. Vuoi che lo disegni?';
    const check={executable:'node',args:['--version']};
    const {app,grant,send,child,prompts}=await fixture(t,'local',[first,deferred,first,check,deferred]);
    const accepted=await send((await grant('native-v1')).id,202,'Chiudi i punti aperti ora dovresti riuscirci');
    await app.orchestrator.idle(accepted.id);
    const run=app.store.require<Run>('run',accepted.id);
    assert.equal(prompts.length,5,run.error);
    assert.match(prompts[2],/INDEPENDENT WORK REVIEW/);
    assert.match(prompts[3],/notRepeated/);
    assert.equal(await readFile(path.join(child,'first.txt'),'utf8'),'proof\n');
    assert.deepEqual(run.operations?.map(op=>op.state),['succeeded','succeeded']);
    assert.equal(run.tasks[0].timeline?.filter(step=>step.title==='Verifica dei punti aperti').length,1);
    assert.equal(run.summary,deferred);
});

test('failed model readmission drains a running server command and preserves its single receipt',
    {timeout:30_000,skip:process.platform!=='linux'||process.getuid?.()===0},async t=>{
    const command={executable:'node',args:['-e','setTimeout(()=>require("node:fs").appendFileSync("settled.txt","once"),4200)'],
        before:async()=>{app.config.providers[0].loadProbe={kind:'json',url:'http://127.0.0.1:1/load'};}};
    const {app,grant,send,child,prompts}=await fixture(t,'local',[command]);
    const accepted=await send((await grant('native-v1')).id);
    await app.orchestrator.idle(accepted.id);
    const run=app.store.require<Run>('run',accepted.id);
    assert.equal(prompts.length,1);
    assert.deepEqual(run.operations?.map(op=>op.state),['succeeded'],run.error);
    assert.equal(await readFile(path.join(child,'settled.txt'),'utf8'),'once');
    assert.equal(run.tasks[0].actions?.length,1);
    assert.ok(run.operations?.[0].evidenceId);
    assert.equal(run.errorCode,'LOAD_UNAVAILABLE',run.error);
});

test('native Full Access distinguishes Git search data from options and project paths',()=>{
    const git=(args:string[],verified=false,direct=true)=>projectCommand({executable:'git',args,cwd:'project'},verified,direct);
    for(const args of [
        ['status','--short','--branch','--untracked-files=normal'],
        ['ls-files','--','**/README.md','src/*[Aa][Pp][Ii]*'],
        ['grep','-n','-I','-i','-E','foo\\(|bar','--','src/*.test.ts','lib'],
        ['grep','--untracked','-n','-E','compileWidget|WidgetCompiled'],
        ['grep','--untracked','-niE','search|test','src','lib'],
        ['grep','--untracked','-nE','data','--','.',':!node_modules/**',':(exclude,glob)**/dist/**'],
        ['grep','--untracked','-e','data',':(icase,glob)**/*.tsx'],
        ['grep','--','-literal','--','src/*.ts'],
        ['grep','--untracked','--exclude-standard','-nIE','-e','one','--or','-e','two','--','src/*.ts'],
        ['grep','-neone','--and','--not','-etwo','--no-textconv','--','lib'],
        ['grep','--max-depth','2','--context=3','-inC4','--','-literal','--','src/*.ts'],
        ['grep','-W','--name-only','--basic-regexp','--only-matching','--quiet','term'],
        ['grep','-inF','-e','--textconv','-e','../literal'],
        ['grep','-C','3','--line-number','some value']
    ]) {
        assert.equal(git(args),true,args.join(' '));
        assert.equal(git(args,false,false),false);
        assert.equal(git(['-C','repo',...args]),false);
        assert.equal(git(['-C','repo',...args],true),true);
    }
    for (const option of ['-O','-Otool','--open-files-in-pager=tool','-f','--file=patterns','--textconv',
        '--no-index','--no-exclude-standard','--recurse-submodules','--unknown','-nOtool','-nIfpatterns']) {
        assert.equal(git(['grep',option,'pattern']),false,option);
        assert.equal(git(['grep','--untracked','-e','x',option,'--','src']),false,option);
    }
    for(const spec of ['../outside','/etc','dir/../x','C:\\work',':(top)*','*.key','.env','.[Ee]nv','.git/*','src/*.pem',
        ':(glob,top)*',':(glob)node_modules/*',':(icase).env',':(exclude)../file',':!/etc',':(attr:secret)*'])
        for(const command of [['grep','x'],['grep','--untracked','x'],['ls-files']])
            assert.equal(git([...command,'--',spec]),false,spec);
    for(const args of [['grep'],['grep','-e'],['grep','--'],['grep','x','HEAD'],['grep','x','--textconv'],
        ['grep','--untracked','--','x','../private'],['grep','--untracked','-nE','x','--','.env'],
        ['grep','--untracked','x','../private'],['grep','--untracked','--no-untracked','x','HEAD'],
        ['grep','--untracked','--context','-Otool','x'],['grep','--untracked','-nC2Otool','x'],
        ['grep','-C','-O','x'],['-c','core.pager=tool','grep','x'],['ls-files','*.ts'],['add','--','*.ts']])
        assert.equal(git(args,true),false,args.join(' '));
});

test('Full Access permits routine project queries on verified terminals and keeps sensitive effects separate',()=>{
    for(const direct of [false,true]) {
        const git=(args:string[],verified=false)=>projectCommand({executable:'git',args},verified,direct,true);
        for(const args of [
            ['grep','-niE','-C3','one|two','--','src/*.ts'],
            ['grep','--untracked','-n','-E','compileWidget|WidgetCompiled','--','.'],
            ['grep','--max-count=20','npm install -g','--','README.md'],
            ['log','-1','--decorate','--format=%h %s','--','src/*.ts'],
            ['log','--follow','--date=relative','--format=%h %ad %s','--','src/app.ts'],
            ['ls-tree','-r','--name-only','HEAD','--','src'],
            ['rev-list','--count','--first-parent','HEAD'],
            ['ls-files','-co','--exclude-standard','--','src/*.ts'],
            ['status','-sbuall','--','src/*.ts'],
            ['diff','-M','--word-diff=plain','--ignore-cr-at-eol','--','src/*.ts'],
            ['show','--no-patch','--format=%H','HEAD'],['show','HEAD~2:src/index.ts'],
            ['diff','--cached','--stat','--','*.ts'],['diff','--no-ext-diff','--no-textconv','-U3','HEAD~1'],
            ['status','--short','--branch','--untracked-files=normal','--','test/*.ts'],
            ['status','--short','--ignored=matching','--','src/core','src/widgets','sample/output*'],
            ['status','--ignored=traditional','--ignore-submodules=dirty','--no-renames'],
            ['status','--porcelain=v2','--ignored=no','--untracked-files','--null'],
            ['check-ignore','-v','--','src/core/foo.ts','src/widgets/bar.ts','sample/output.tmp'],
            ['check-ignore','--no-index','--verbose','--non-matching','src/file.txt'],
            ['check-ignore','-vn','--','test/a b.txt'],['check-ignore','-q','tmp/foo.txt'],
            ['ls-files','--others','--ignored','--exclude-standard','--','sample/*'],
            ['ls-files','--stage','--','src/*[Aa]pi*'],['ls-files','--others','--exclude-standard'],
            ['branch','--list','feature/*'],['tag','--list','v*'],
            ['rev-parse','--short=12','HEAD'],['rev-parse','--is-inside-work-tree']
        ]) {
            assert.ok(git(args),args.join(' '));
            assert.ok(git(['-C','repo',...args],true));
            assert.equal(git(['-C','repo',...args]),false);
            assert.equal(projectCommand({executable:'git',args}),false);
        }
        for(const args of [
            ['diff','--output=target'],['diff','--textconv'],['diff','--','../*.ts'],['log','--','*.pem'],
            ['ls-tree','HEAD','--','.git'],['rev-list','--stdin'],['rev-list','--output=target','HEAD'],
            ['ls-files','-coXfile'],['ls-files','--exclude-from=/outside'],['ls-files','--recurse-submodules'],
            ['diff','--ext-diff'],['log','--exec=command'],['show','--output=target'],
            ['log','--format=%x00'],['show','HEAD:.env'],['show','HEAD:../../secret'],['show','HEAD:/root'],
            ['grep','-O','script'],['ls-files','--','/etc/passwd'],['branch','new'],['tag','new'],['tag','--list','-a'],
            ['status','--ignored=other'],['status','--ignored=matching','--','../*.ts'],
            ['status','--ignored=matching','--',':(top)*'],['status','--ignored=matching','--output=target'],
            ['check-ignore'],['check-ignore','-v','--'],['check-ignore','--stdin'],['check-ignore','--stdin','file'],
            ['check-ignore','--output=path','file'],['check-ignore','-v','--','../out'],['check-ignore','-v','--','/root'],
            ['check-ignore','--','.env'],['check-ignore','--','dir/.git/config'],['check-ignore','-v','file','--stdin'],
            ['-c','core.excludesFile=/outside','check-ignore','file'],['diff','--no-index','file','other'],
            ['push'],['pull'],['reset','--hard'],['-c','alias.x=push','x'],['add','--','*.ts']
        ])assert.equal(git(args,true),false,args.join(' '));
        for(const args of [['ls','-g','--depth=0'],['root','--global'],['run','build'],['test','--','-g','example']])
            assert.ok(projectCommand({executable:'npm',args},false,direct,true));
        assert.equal(projectCommand({executable:'npm',args:['test','--','-g','example']}),false);
        for(const [executable,...args] of [['node','--check','src/index.js'],['python','-m','pytest'],['rg','-n','-g','*.ts','query','src']])
            assert.ok(projectCommand({executable,args},false,direct,true));
        for(const args of [['install','-g','tool'],['install','--','-g','tool'],['test','-g','example'],['publish'],['run','deploy']])
            assert.equal(projectCommand({executable:'npm',args},false,direct,true),false);
    }
});

test('native Full Access parses user-service properties and line counts without changing the verb',()=>{
    const check=(...args:string[])=>projectCommand({executable:'systemctl',args},false,true);
    assert.ok(check('--user','show','app.service','-p','MainPID','--value'));
    assert.ok(check('--user','status','-n','10','app.service'));
    assert.ok(check('--user','--type','service','list-units'));
    assert.equal(check('--user','-p','status','stop','app.service'),false);
    assert.equal(check('--user','-p','--host=foreign','status'),false);
    assert.equal(check('--user','-n','--system','status'),false);
    assert.equal(check('--user','show','--machine=remote'),false);
    assert.equal(check('show','--property','--user'),false);
});
