import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,mkdir,readFile,rm,writeFile,symlink,rename } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.ts';
import { defaultConfig } from '../src/config.ts';
import { WorkbenchProvisioner,sshProvisionTransport,type ProvisionTransport } from '../src/workbench-provision.ts';
import { SERVER_PROBE_PROGRAM,SERVER_INSTALL_PROGRAM } from '../src/workbench-provision-programs.ts';
import { runProcess } from '../src/execution/process.ts';
import { quoteRemote } from '../src/execution/remote.ts';
import { executeLocal } from '../src/execution/local.ts';
import { RunnerJournal } from '../src/execution/runner-journal.ts';
import type { ExecutionTarget } from '../src/execution/types.ts';
import type { ServerAttestation } from '../src/workbench-types.ts';
import { hash } from '../src/util.ts';

async function fixture(t:test.TestContext,existing=false) {
    const directory=await mkdtemp(path.join(os.tmpdir(),'yed1z-provision-')),home=path.join(directory,'home'),projects=path.join(home,'projects');
    await mkdir(projects,{recursive:true});const store=new Store(path.join(directory,'coordinator'));
    const admin=store.createUser('Admin','admin').user,operator=store.createUser('Operator','operator').user;
    const sshConfig=path.join(directory,'ssh-config'),bundlePath=path.join(directory,'runner.mjs'),machinePath=path.join(directory,'machine-id'),machine='a'.repeat(32);
    await writeFile(sshConfig,'Host fixture\n HostName 192.0.2.5\n IdentityFile ~/.ssh/secret\n');await writeFile(bundlePath,'// fixture runner bundle\n');await writeFile(machinePath,machine);
    const identity='machine-sha256:'+hash('yed1z-machine-v1\0'+machine),journal=path.join(home,'.local/share/yed1z-runner');
    const target:ExecutionTarget={id:'existing',kind:'ssh',nodeId:'same-machine',sshHost:'fixture-old',workspaceRoot:projects,resourceMachineId:'physical-existing',runnerStateDirectory:journal,runnerGeneration:3,commands:[]};
    const config={...defaultConfig(),targets:existing?[target]:[],nodes:[]};
    let calls=0;
    const transport:ProvisionTransport=async(alias,_node,program,input,signal)=>{
        assert.equal(alias,'fixture');calls++;
        // Real process/filesystem bootstrap, with only the remote OS home and
        // machine-id redirected into this fixture. No SSH or live node claim.
        const isolated=program.replaceAll('os.homedir()',JSON.stringify(home)).replaceAll("'/etc/machine-id'",JSON.stringify(machinePath));
        const result=await runProcess([process.execPath,'-e',isolated],{input:JSON.stringify(input),signal});
        assert.equal(result.ok,true,result.output);
        return JSON.parse(result.output.split('\n').find(l=>l.startsWith('YED1Z_PROVISION_JSON:'))!.slice('YED1Z_PROVISION_JSON:'.length));
    };
    const attest=async(request:Parameters<typeof executeLocal>[0])=>{
        const result=await executeLocal({...request,target:{...request.target,kind:'local'}});
        const observed=result.data as ServerAttestation;observed.machineIdentity=identity;return result;
    };
    if(existing) {const db=new RunnerJournal(journal,[projects]);db.fence(3);db.admit('unfinished',target,'.',{kind:'command',recipeId:'old'},{machineId:'physical-existing',path:projects},3);db.close();}
    const options={transport,sshConfig,bundlePath,attest},service=new WorkbenchProvisioner(store,config,options),server={id:'srv-test',version:1,sshAlias:'fixture'};
    t.after(async()=>{store.close();await rm(directory,{recursive:true,force:true});});
    return {directory,home,projects,store,config,admin,operator,sshConfig,bundlePath,identity,journal,target,service,server,options,get calls(){return calls;}};
}

test('fixed bootstrap installs approved bytes and durable targets; retry and restart preserve one identity',async t=>{
    const f=await fixture(t);const preview=await f.service.preview(f.admin,f.server);
    assert.equal(preview.machineIdentity,f.identity);assert.equal(preview.reusesExistingJournal,false);assert.equal(preview.rootPath,f.home);
    const target=await f.service.install(f.admin,f.server,preview.id);assert.equal(f.calls,2);assert.equal(target.workspaceSubdirectoriesOnly,true);
    assert.equal(hash(await readFile(target.remoteRunner!)),preview.runnerDigest);
    const nodeConfig=JSON.parse(await readFile(target.remoteConfig!,'utf8'));assert.equal(nodeConfig.targets[0].workspaceRoot,f.home);assert.deepEqual(nodeConfig.targets[0].commands,[]);
    assert.equal((await f.service.install(f.admin,{...f.server,targetId:target.id,version:2},preview.id)).id,target.id);assert.equal(f.calls,2);
    const restarted={...defaultConfig(),targets:[],nodes:[]};new WorkbenchProvisioner(f.store,restarted,f.options);
    assert.equal(restarted.targets.length,1);assert.equal(restarted.targets[0].id,target.id);assert.equal(restarted.nodes.length,1);
});

test('adding an alias preserves actual machine, journal, generation and unfinished receipt',async t=>{
    const f=await fixture(t,true),before=hash(await readFile(path.join(f.journal,'receipts.sqlite')));
    const preview=await f.service.preview(f.admin,f.server),target=await f.service.install(f.admin,f.server,preview.id);
    assert.equal(preview.reusesExistingJournal,true);assert.equal(target.resourceMachineId,'physical-existing');assert.equal(target.runnerGeneration,3);assert.equal(target.runnerStateDirectory,f.journal);assert.equal(target.nodeId,'same-machine');
    assert.equal(hash(await readFile(path.join(f.journal,'receipts.sqlite'))),before);
    const db=new RunnerJournal(f.journal,[f.projects]);assert.equal(db.get('unfinished')?.state,'running');db.close();
});

test('provisioning rejects non-admins, uploaded-only aliases, stale bundles and ambiguous journals before activation',async t=>{
    const f=await fixture(t);
    await assert.rejects(f.service.preview(f.operator,f.server),{code:'ADMIN_REQUIRED'});
    await assert.rejects(f.service.preview(f.admin,{...f.server,sshAlias:'uploaded-only'}),{code:'SSH_ALIAS_NOT_CONFIGURED'});assert.equal(f.calls,0);
    const preview=await f.service.preview(f.admin,f.server);await writeFile(f.bundlePath,'changed bytes');
    await assert.rejects(f.service.install(f.admin,f.server,preview.id),{code:'RUNNER_CHANGED'});assert.equal(f.calls,1);assert.equal(f.config.targets.length,0);
    const db=new RunnerJournal(f.journal,[f.projects]);db.fence(5);db.close();
    await assert.rejects(f.service.preview(f.admin,f.server),{code:'JOURNAL_UNREGISTERED'});assert.equal(f.config.targets.length,0);
});

test('bootstrap refuses symlink installation directories and never overwrites a conflicting artifact',async t=>{
    const f=await fixture(t),preview=await f.service.preview(f.admin,f.server),outside=path.join(f.directory,'outside');await mkdir(outside);await symlink(outside,path.join(f.home,'.local'));
    await assert.rejects(f.service.install(f.admin,f.server,preview.id),/SYMLINK_DIRECTORY/u);assert.equal(f.config.targets.length,0);
    await rm(path.join(f.home,'.local'));const runner=path.join(f.journal,'installs',preview.runnerDigest,'runner.mjs');await mkdir(path.dirname(runner),{recursive:true});await writeFile(runner,'tampered');
    await assert.rejects(f.service.install(f.admin,f.server,preview.id),/IMMUTABLE_CONFLICT/u);assert.equal(await readFile(runner,'utf8'),'tampered');assert.equal(f.config.targets.length,0);
});

test('revoked administrative access leaves uploaded files inactive; a wrong journal generation cannot be downgraded',async t=>{
    const f=await fixture(t,true),preview=await f.service.preview(f.admin,f.server);
    const db=new RunnerJournal(f.journal,[f.projects]);db.fence(4);db.close();
    await assert.rejects(f.service.install(f.admin,f.server,preview.id),/JOURNAL_GENERATION/u);assert.equal(f.config.targets.length,1);
    const fresh=await fixture(t),draft=await fresh.service.preview(fresh.admin,fresh.server);
    const revoked=new WorkbenchProvisioner(fresh.store,fresh.config,{...fresh.options,transport:async(...args)=>{const receipt=await fresh.options.transport(...args);fresh.store.put('user',{...fresh.admin,role:'viewer'});return receipt;}});
    await assert.rejects(revoked.install(fresh.admin,fresh.server,draft.id),{code:'ADMIN_REQUIRED'});assert.equal(fresh.config.targets.length,0);
});

test('bootstrap programs are fixed shell-safe Node scripts; aliases and key metadata never become executable source',()=>{
    for(const program of [SERVER_PROBE_PROGRAM,SERVER_INSTALL_PROGRAM]) {assert.ok(program.length<=4096);assert.ok(!program.includes('\n'));assert.doesNotThrow(()=>new Function(program));}
});

test('a journal appearing or being replaced after preview cannot create a parallel controller domain',async t=>{
    const fresh=await fixture(t),preview=await fresh.service.preview(fresh.admin,fresh.server);
    const appeared=new RunnerJournal(fresh.journal,[fresh.projects]);appeared.fence(1);appeared.close();
    await assert.rejects(fresh.service.install(fresh.admin,fresh.server,preview.id),/JOURNAL_APPEARED/u);assert.equal(fresh.config.targets.length,0);
    const existing=await fixture(t,true),original=await existing.service.preview(existing.admin,existing.server);
    await rename(path.join(existing.journal,'receipts.sqlite'),path.join(existing.journal,'original.sqlite'));
    const replaced=new RunnerJournal(existing.journal,[existing.projects]);replaced.fence(3);replaced.close();
    await assert.rejects(existing.service.install(existing.admin,existing.server,original.id),/JOURNAL_REPLACED/u);assert.equal(existing.config.targets.length,1);
});

test('a later runner build gets a distinct immutable target while retries keep the same private server identity',async t=>{
    const f=await fixture(t),preview=await f.service.preview(f.admin,f.server),first=await f.service.install(f.admin,f.server,preview.id);
    const same=await f.service.preview(f.admin,f.server),repeat=await f.service.install(f.admin,f.server,same.id);assert.equal(repeat.id,first.id);assert.equal(f.config.targets.length,1);
    assert.equal(f.store.get<{id:string;nodeCreated:boolean}>('workbench-target','target:'+first.id)?.nodeCreated,true);
    await writeFile(f.bundlePath,'// second reviewed runner bundle\n');
    const updated=await f.service.preview(f.admin,f.server),second=await f.service.install(f.admin,f.server,updated.id);
    assert.notEqual(second.id,first.id);assert.notEqual(second.remoteRunner,first.remoteRunner);assert.equal(second.runnerStateDirectory,first.runnerStateDirectory);assert.equal(second.resourceMachineId,first.resourceMachineId);
    assert.equal(await readFile(first.remoteRunner!,'utf8'),'// fixture runner bundle\n');assert.equal(f.config.targets.length,2);
});

test('SSH provisioning discovers Node in a non-interactive home and runs the actual probe only once', async t => {
    const directory = await mkdtemp(path.join(os.tmpdir(),'yed1z-ssh-launcher-'));
    const home = path.join(directory,"User's home"), userBin = path.join(home,'.local','bin');
    const distribution = path.join(home,'.local','node-v24.18.0-linux-x64','bin');
    const remotePath = path.join(directory,'remote-path');
    for (const dir of [userBin,distribution,remotePath]) await mkdir(dir,{recursive:true});
    const oldPath = process.env.PATH;
    t.after(async () => { process.env.PATH = oldPath; await rm(directory,{force:true,recursive:true}); });
    // The local ssh fixture invokes the last argument exactly as a non-interactive remote login would.
    const hostShell = 'for cmd do :; done\nHOME='+quoteRemote(home)+' PATH='+quoteRemote(remotePath)+' exec /bin/sh -c "$cmd"';
    await writeFile(path.join(directory,'ssh'),'#!/bin/sh\n'+hostShell+'\n',{mode:0o700});
    process.env.PATH = directory+path.delimiter+(oldPath ?? '');
    const userNode = path.join(userBin,'node');
    const probe = (input: unknown = {}) => sshProvisionTransport('fixture','node',SERVER_PROBE_PROGRAM,input,AbortSignal.timeout(6000));
    await symlink(process.execPath,userNode);
    const first = await probe() as {rootPath:string;nodeVersion:string};
    assert.equal(first.rootPath,home);assert.equal(first.nodeVersion,process.version);
    await rename(userNode,path.join(distribution,'node'));
    const fallback = await probe() as {rootPath:string};
    assert.equal(fallback.rootPath,home);
    const starts = path.join(directory,'probe-calls');
    // Simulate an executable Node whose real probe fails after starting. A later candidate is still valid.
    await writeFile(userNode,'#!/bin/sh\ncase "$2" in *YED1Z_PROVISION_JSON*) echo start >> '+quoteRemote(starts)+'; exit 42;; esac\nexec '+quoteRemote(process.execPath)+' "$@"\n',{mode:0o700});
    await assert.rejects(probe(),{code:'SSH_PROVISION'});assert.equal(await readFile(starts,'utf8'),'start\n');
    // Installation cannot use a different local Node if the attested path disappears.
    await assert.rejects(sshProvisionTransport('fixture',path.join(directory,'gone'),SERVER_INSTALL_PROGRAM,{},AbortSignal.timeout(6000)));
    assert.equal(await readFile(starts,'utf8'),'start\n');
});

test('verified SSH refresh preserves existing chats and revokes drifted server policy before reinstallation',async t=>{
    const f=await fixture(t);
    const first=await f.service.preview(f.admin,f.server);
    const original=await f.service.install(f.admin,f.server,first.id);
    const server={...f.server,version:2,targetId:original.id};
    assert.equal(f.service.canUpdate(server),false);
    const policy={rpc:{nitro:{port:8547,chainId:4663}},services:{gateway:{unit:'gateway.service',restart:true}}};
    f.service.config.serverInfrastructure={[server.id]:{targetId:original.id,policy}};
    assert.equal(f.service.canUpdate(server),true);
    assert.equal(f.service.canUpdate({...server,id:'different'}),false);
    await assert.rejects(f.service.preview(f.admin,server,f.projects),{code:'TARGET_CONFLICT'});
    await writeFile(f.bundlePath,'// second fixture runner bundle\n');
    const stale=await f.service.preview(f.admin,server);
    policy.rpc.nitro.port++;
    await assert.rejects(f.service.install(f.admin,server,stale.id),{code:'TOPOLOGY_CHANGED'});
    assert.equal(f.config.targets[0].infrastructure,undefined);
    const preview=await f.service.preview(f.admin,server);
    assert.ok(preview.diagnostics.some(row=>row.includes('gateway')));
    const upgraded=await f.service.install(f.admin,server,preview.id);
    assert.equal(upgraded.id,original.id);
    assert.equal(upgraded.runnerStateDirectory,original.runnerStateDirectory);
    assert.equal(upgraded.workspaceRoot,original.workspaceRoot);
    assert.notEqual(upgraded.remoteRunner,original.remoteRunner);
    assert.equal(f.config.targets.length,1);
    const onNode=JSON.parse(await readFile(upgraded.remoteConfig!,'utf8')).targets[0];
    assert.deepEqual(onNode.infrastructure,policy);
    assert.equal(onNode.infrastructureServerId,server.id);
    assert.deepEqual(f.config.targets[0].infrastructure,policy);
    await assert.rejects(f.service.install(f.admin,server,first.id),{code:'TOPOLOGY_CHANGED'});
    const restart=()=>new WorkbenchProvisioner(f.store,{...defaultConfig(),serverInfrastructure:f.service.config.serverInfrastructure,targets:[],nodes:[]},f.options);
    assert.deepEqual(restart().config.targets[0].infrastructure,policy);
    policy.rpc.nitro.port++;
    assert.equal(restart().config.targets[0].infrastructure,undefined);
    delete f.service.config.serverInfrastructure;
    assert.equal(restart().config.targets[0].infrastructure,undefined);
});

test('same machine permits only an existing independent account refresh with the original journal',
    {skip:process.platform!=='linux'||process.getuid?.()===0},async t=>{
    const f=await fixture(t);
    const {machineFingerprint}=await import('../src/execution/workbench-fs.ts');
    const {realpath,stat}=await import('node:fs/promises');
    const machine=await machineFingerprint(),uid=process.getuid!();
    await writeFile(path.join(f.directory,'machine-id'),await readFile('/etc/machine-id'));
    const journal=new RunnerJournal(f.journal,[]);journal.fence(1);journal.close();
    const file=path.join(f.journal,'receipts.sqlite'),original=await stat(file);
    const journalIdentity=[original.dev,original.ino,original.birthtimeMs].join(':');
    const targetId='ssh_'+'a'.repeat(24),server={...f.server,version:2,targetId};
    const policy={rpc:{nitro:{port:8547,chainId:4663}}};
    const previous:ExecutionTarget={id:targetId,nodeId:'server-old',kind:'ssh',sshHost:'fixture',commands:[],
        workspaceSubdirectoriesOnly:true,workspaceRoot:f.home,runnerGeneration:1,runnerStateDirectory:f.journal,
        resourceMachineId:machine,remoteNode:await realpath(process.execPath),
        remoteRunner:path.join(f.journal,'installs','1'.repeat(64),'runner.mjs'),
        remoteConfig:path.join(f.journal,'targets',targetId,'1'.repeat(64)+'.json'),
        infrastructure:policy,infrastructureServerId:server.id};
    const attest=async(request:Parameters<typeof executeLocal>[0])=>executeLocal({...request,target:{...request.target,kind:'local'}});
    const observation=(await attest({target:previous,workspace:'.',operation:{kind:'attest-workspace'},
        signal:AbortSignal.timeout(5000),approve:async()=>false})).data as ServerAttestation;
    const registration={...server,source:'ssh-import',state:'verified',kind:'ssh',rootPath:f.home,observation};
    f.store.put('workbench-server',registration);
    f.store.put('workbench-target',{id:'target:'+targetId,schema:1,target:previous,node:{id:previous.nodeId,label:'old',kind:'server'},
        nodeCreated:true,runnerDigest:'1'.repeat(64),machineIdentity:machine,createdAt:new Date().toISOString()});
    const pin={id:'old-install',status:'installed',serverId:server.id,sshAlias:server.sshAlias,target:previous,home:f.home,
        existingJournal:true,journalDirectory:f.journal,journalIdentity,machineIdentity:machine};
    f.store.put('workbench-provision',pin);
    // A real SSH account supplies both its login home and HOME. Keep both
    // rooted in the fixture. The remote process still uses its actual UID.
    let change:(p:Record<string,unknown>)=>void=()=>{};
    const transport:ProvisionTransport=async(alias,node,program,input,signal)=>{
        const result=await f.options.transport(alias,node,program.replaceAll('os.userInfo().homedir',JSON.stringify(f.home)),input,signal);
        if(program===SERVER_PROBE_PROGRAM)change(result as Record<string,unknown>);
        return result;
    };
    const service=new WorkbenchProvisioner(f.store,{...defaultConfig(),nodes:[],targets:[],
        serverInfrastructure:{[server.id]:{targetId,policy}}},{...f.options,attest,transport});
    const preview=()=>service.preview(f.admin,server);
    await assert.rejects(preview(),{code:'LOCAL_ALIAS'}); // same authenticated account
    // Simulate the coordinator account changing while shared bind-mount names stay identical.
    t.mock.method(process,'getuid',()=>uid+10000);
    t.mock.method(process,'geteuid',()=>uid+10000);
    await assert.rejects(service.preview(f.admin,f.server),{code:'LOCAL_ALIAS'}); // no new alias
    for(const override of [{peerUid:0},{peerUid:undefined},{peerUid:uid+10000},{journalGeneration:2},{journalIdentities:{}}]){
        change=data=>Object.assign(data,override);
        await assert.rejects(preview(),{code:'LOCAL_ALIAS'});
    }
    change=data=>{data.rootPath=path.join(f.home,'.ssh')};
    await assert.rejects(preview(),{code:'PROTECTED_PATH'});
    change=()=>{};
    f.store.put('workbench-server',{...registration,observation:{...observation,directoryIdentity:'0'.repeat(64)}});
    await assert.rejects(preview(),{code:'TOPOLOGY_CHANGED'});
    f.store.put('workbench-server',registration);
    f.store.put('workbench-provision',{...pin,journalIdentity:'different'});
    await assert.rejects(preview(),{code:'LOCAL_ALIAS'});
    f.store.put('workbench-provision',pin);
    const stale=await preview();
    await rename(file,file+'.saved');
    const replacement=new RunnerJournal(f.journal,[]);replacement.fence(1);replacement.close();
    await assert.rejects(service.install(f.admin,server,stale.id),/JOURNAL_REPLACED/u);
    assert.equal(service.config.targets[0].remoteRunner,previous.remoteRunner);
    await rm(file);await rename(file+'.saved',file);
    const next=await preview();
    const upgraded=await service.install(f.admin,server,next.id);
    assert.equal(upgraded.id,targetId);assert.equal(service.config.targets.length,1);
    assert.equal(upgraded.runnerStateDirectory,f.journal);assert.equal(upgraded.runnerGeneration,1);
    assert.equal(upgraded.resourceMachineId,machine);assert.equal(upgraded.workspaceRoot,f.home);
    assert.notEqual(upgraded.remoteRunner,previous.remoteRunner);
    assert.equal((await stat(file)).ino,original.ino);
});
