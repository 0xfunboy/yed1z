import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import type { Approval, Evidence, Run } from '../src/contracts.ts';
import { conversationDestination } from '../src/shared/conversation-destination.ts';
import { execute, type ExecutionRequest, type ExecutionTarget } from '../src/execution/index.ts';
import { infrastructureAgreement, restartApproval } from '../src/execution/infrastructure.ts';
import { unavailableInfrastructure } from '../src/execution/infra-prerequisites.ts';
import { RunnerJournal } from '../src/execution/runner-journal.ts';
import { sha256 } from '../src/execution/workspace.ts';

const unix = {skip: process.platform === 'win32'};
const inspect = {kind:'inspect-infrastructure',tool:'network_status'} as const;
const restart = {kind:'restart-service',resource:'demo'} as const;

async function fixture(t:test.TestContext, outcome:'success'|'failed'|'timeout'='success') {
    const root = await mkdtemp(path.join(os.tmpdir(),'yed1z-infra-'));
    const config = path.join(root,'node.json'), journal = path.join(root,'receipts'), ssh = path.join(root,'ssh');
    const target:ExecutionTarget = {
        id:'fixture', nodeId:'fixture-node', kind:'ssh', sshHost:'fixture', commands:[],
        workspaceRoot:root, workspaceSubdirectoriesOnly:true, runnerStateDirectory:journal,
        infrastructure:{services:{demo:{unit:'demo-worker.service',restart:true,user:true}, passive:{unit:'passive.service'}}}
    };
    const save = (node:ExecutionTarget=target) => writeFile(config, JSON.stringify({targets:[node]}));
    await save();
    const previous = process.env.PATH;
    t.after(async()=>{
        if (previous === undefined) delete process.env.PATH; else process.env.PATH = previous;
        await rm(root,{recursive:true,force:true});
    });
    // The SSH fixture is the only program on PATH. It loads the actual runner
    // and replaces the gated child with a harmless Node process before launch.
    process.env.PATH = root;
    const entry = new URL('../src/execution/runner-entry.ts',import.meta.url);
    const effect = path.join(root,'observed-argv');
    const peer = (code:string) => writeFile(ssh,`#!${process.execPath}\n${code}\n`,{mode:0o700});
    await peer(`
        const cp = require('node:child_process'), spawn = cp.spawn;
        const timer = setTimeout;
        global.setTimeout = (fn,ms,...rest) => timer(fn, ms === 30000 && '${outcome}' === 'timeout' ? 100 : ms, ...rest);
        require('node:os').networkInterfaces = () => ({sample:[{family:'IPv4',internal:false,address:'fixture-private-address'}]});
        const fs = require('node:fs/promises'), {readdir,readFile} = fs;
        const sync = require('node:fs'), {statSync} = sync;
        sync.statSync = (file, ...rest) => file === '/usr/bin/docker' ? undefined :
            file === '/usr/bin/systemctl' ? statSync(process.execPath) : statSync(file,...rest);
        fs.readdir = async (dir,...rest) => dir === '/sys/class/net' ? ['sample'] : readdir(dir,...rest);
        fs.readFile = async (file,...rest) => file === '/etc/machine-id' ? 'a'.repeat(32) :
            file === '/sys/class/net/sample/operstate' ? 'up' : readFile(file,...rest);
        const execFile = cp.execFile;
        cp.execFile = (file, ...args) => {
            if (file !== '/usr/bin/docker') return execFile(file, ...args);
            args.at(-1)(Object.assign(Error('PRIVATE_ERROR'), {code:'ENOENT'}), '', 'PRIVATE_STDERR');
            return {};
        };
        cp.spawn = (executable,args,options) => {
            if (executable !== process.execPath || args[0] !== '-e' || options.shell || options.cwd !== '/' ||
                options.stdio[3] !== 'pipe' || options.env.DBUS_SESSION_BUS_ADDRESS) throw Error('Unexpected spawn');
            const argv = JSON.parse(args[2]);
            require('node:fs').appendFileSync(${JSON.stringify(effect)},JSON.stringify(argv)+'\\n');
            const replacement = [process.execPath,'-e',${JSON.stringify(outcome==='timeout' ? 'setInterval(()=>{},1000)' :
                `console.error('sensitive output');process.exit(${outcome==='failed'?1:0})`)}];
            return spawn(process.execPath,[args[0],args[1],JSON.stringify(replacement),args[3]],options);
        };
        require('node:module').syncBuiltinESMExports();
        process.argv = [process.execPath,'runner','--config',${JSON.stringify(config)},'--target','fixture'];
        import(${JSON.stringify(entry.href)});
    `);
    const run = (overrides:Partial<ExecutionRequest>={}) => execute({target,signal:AbortSignal.timeout(10_000),operation:inspect,
        approve:async()=>assert.fail('Unexpected approval'),...overrides});
    const receipt = (id:string) => {
        const db = new RunnerJournal(journal,[]);
        try { return db.get(id); } finally { db.close(); }
    };
    return {root,ssh,target,save,run,peer,receipt,effect};
}

test('SSH host observation binds the configured node and policy, checks read grants twice and verifies receipts',unix,async t=>{
    const f = await fixture(t);
    let grants = 0;
    const observed = await f.run({assertReadable:()=>{grants++;}});
    assert.equal(grants,2);
    assert.deepEqual(JSON.parse(observed.output), {interfaces:[{name:'sample',state:'up',internal:false,ipv4:1,ipv6:0}],truncated:false});
    assert.equal(observed.evidence[0].kind,'network_status');
    assert.equal(observed.evidence[0].outputSha256,sha256(observed.output));
    assert.deepEqual(observed.evidence[0].infrastructure,inspect);
    assert.doesNotMatch(JSON.stringify(observed),/fixture-private-address/);
    await assert.rejects(f.run({assertReadable:()=>{if (++grants === 4) throw Error('revoked');}}),/revoked/);
    const disabled = {...f.target,infrastructure:undefined};
    await assert.rejects(f.run({target:disabled}),{code:'INFRA_POLICY'});
    for (const node of [disabled,{...f.target,nodeId:'other-node'},{...f.target,workspaceRoot:'/'},
        {...f.target,infrastructure:{services:{demo:{unit:'demo-worker.service',restart:true,user:true,automatic:true}}}}]) {
        await f.save(node);
        await assert.rejects(f.run({operation:restart,operationId:'policy'}),{code:'INFRA_POLICY',effectDispatched:false});
    }
    assert.equal(f.receipt('policy'),undefined);
    await assert.rejects(f.run({target:{...f.target,kind:'local'},operation:restart,operationId:'local'}));
    await assert.rejects(f.run({operation:restart}),/operation ID/);
});

test('SSH attestation delivers private prerequisite hints only for the matching target, policy and machine',unix,async t=>{
    const f = await fixture(t);
    const operation = {kind:'attest-workspace'} as const;
    const proof = await f.run({operation});
    assert.equal(proof.ok,true);
    assert.doesNotMatch(JSON.stringify(proof),/docker_cli|inventoryBinding|journalctl_missing/);
    const {machineIdentity} = proof.data as {machineIdentity:string};
    const hints = (machine=machineIdentity) => unavailableInfrastructure(f.target,machine,['container_status','service_status']);
    assert.deepEqual(hints(),[{name:'container_status',reason:'docker_cli_missing'}]);
    assert.deepEqual(hints('other-machine'),[]);
    f.target.sshHost = 'replaced';
    assert.deepEqual(hints(),[]);
    f.target.sshHost = 'fixture';
    const mismatched = {...f.target,infrastructure:{}};
    await f.save(mismatched);
    const refreshed = await f.run({operation});
    assert.equal(refreshed.ok,true);
    assert.deepEqual(hints(),[]);
    await f.save();
    let checks = 0;
    await assert.rejects(f.run({operation,assertReadable:()=>{if (++checks === 2) throw Error('revoked');}}),/revoked/);
    assert.deepEqual(hints(),[]);
});

test('SSH runner reports missing Docker as a bounded observation and rechecks authorization',
    {skip:process.platform !== 'linux'},async t=>{
    const f = await fixture(t);
    const operation = {kind:'inspect-infrastructure',tool:'container_status'} as const;
    const result = await f.run({operation});
    assert.equal(result.ok,true);
    assert.deepEqual(result.data,{engine:'docker',available:false,containers:null,reason:'docker_cli_missing'});
    assert.deepEqual(JSON.parse(result.output),result.data);
    assert.deepEqual(result.evidence[0].infrastructure,operation);
    assert.equal(result.evidence[0].outputSha256,sha256(result.output));
    assert.doesNotMatch(JSON.stringify(result),/PRIVATE_/);
    let checks = 0;
    await assert.rejects(f.run({operation,assertReadable:()=>{if (++checks === 2) throw Error('revoked');}}),/revoked/);
});

for (const json of [false,true]) test('SSH server chat omits unavailable Docker and keeps authorized alternatives via '+(json?'JSON':'native tools'),unix,async t=>{
    const f = await fixture(t);
    const directory = await mkdtemp(path.join(os.tmpdir(),'yed1z-inventory-app-'));
    let turns = 0;
    const app = new Application({
        directory, config:{...defaultConfig(),port:0,nodes:[],links:[],resourceGroups:[],targets:[f.target],
            providers:[{id:'infra-fixture',label:'Fixture',kind:'openai-compatible',baseUrl:'http://127.0.0.1:1/v1',
                enabled:true,nodeIds:[],resourceGroupIds:[],models:[{model:'chat',label:'Chat',contextWindow:32768,
                    capabilities:json?['chat']:['chat','tools']}]}]},
        complete:async request=>{
            turns++;
            const text = request.messages.map(m=>m.content).join('\n');
            assert.match(text,/docker_cli_missing/);
            if (json) {
                const schema = text.split('\n').find(line=>line.startsWith('Allowed tools'));
                assert.ok(schema);
                assert.match(schema,/service_status/);
                assert.doesNotMatch(schema,/container_status/);
            } else {
                assert.equal(request.tools?.some(item=>item.name==='container_status'),false);
                assert.equal(request.tools?.some(item=>item.name==='service_status'),true);
            }
            const answer = 'Il conteggio dei container non è disponibile.';
            return {text:json?JSON.stringify({answer}):answer,toolCalls:[],finishReason:'stop',usage:{inputTokens:10,outputTokens:10},
                metrics:{totalMs:1,sources:{usage:'provider',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}},
                quota:{state:'unknown',source:'unknown',observedAt:new Date().toISOString()}};
        }
    });
    try {
        const owner = app.store.createUser('Server owner','admin');
        app.catalog.seed(owner.user);
        const routeId = app.catalog.models(owner.user)[0]!.id;
        const port = await app.listen();
        const api = async (endpoint:string,body:unknown,status:number)=>{
            const response = await fetch('http://127.0.0.1:'+port+endpoint,{method:'POST',
                headers:{Authorization:'Bearer '+owner.token,'Content-Type':'application/json'},body:JSON.stringify(body)});
            const data = await response.json();
            assert.equal(response.status,status,JSON.stringify(data));
            return data;
        };
        const {project,conversation} = await api('/api/workbench/servers/configured%3Afixture/conversations',{routeId,visibility:'private'},201);
        const accepted:Run = await api('/api/conversations/'+conversation.id+'/messages',{
            text:'Quanti container Docker sono in esecuzione sul server?',routeId,mode:'chat',expectedWorkspace:conversationDestination(project,conversation),
            permissions:{write:false,commands:false,deploy:false},routing:{strategy:'pinned',fallbackRouteIds:[],automaticFallback:false}
        },202);
        await app.orchestrator.idle(accepted.id);
        const run=app.store.require<Run>('run',accepted.id);
        assert.equal(run.status,'succeeded',run.error);
        assert.equal(turns,1);
        assert.equal(run.infrastructurePrivate,true);
        assert.equal(app.store.all<Evidence>('evidence').some(e=>e.runId===run.id && e.title==='container_status'),false);
    } finally { await app.close(); await rm(directory,{recursive:true,force:true}); }
});

test('runner refuses legacy and malformed infrastructure requests before journal admission',unix,async t=>{
    const f = await fixture(t);
    const hello = {type:'hello',protocol:2,generation:1};
    const negotiated = {...hello,infrastructureBinding:infrastructureAgreement(f.target)};
    const start = {type:'start',protocol:2,workspace:'.',operationId:'invalid',operation:restart};
    for (const [frame,operation,code] of [
        [undefined,inspect,'RUNNER_PROTOCOL_REQUIRED'], [hello,restart,'RUNNER_PROTOCOL_REQUIRED'],
        [negotiated,{...inspect,path:'forbidden'},'INFRA_POLICY'], [negotiated,{...restart,automatic:true},'INFRA_POLICY'],
        [negotiated,{...restart,resource:'passive'},'INFRA_POLICY'], [negotiated,{...restart,resource:'--now'},'INFRA_POLICY'],
        [negotiated,{...restart,argv:['unexpected']},'INFRA_POLICY'], [negotiated,{kind:'command',recipeId:'demo'},'RUNNER_PROTOCOL_REQUIRED']
    ] as const) {
        const frames = [frame,{...start,operation}].filter(Boolean).map(data=>JSON.stringify(data)).join('\n')+'\n';
        const child = spawnSync(process.execPath,[f.ssh],{input:frames,encoding:'utf8',timeout:5000});
        assert.equal(child.status,1,child.stderr);
        assert.equal(JSON.parse(child.stdout.trim().split('\n').at(-1)!).code,code,child.stdout);
        assert.doesNotMatch(child.stdout,/"type":"approval"/);
    }
    assert.equal(f.receipt('invalid'),undefined);
});

test('a pinned document is read by alias and never reveals its host path or a later revision',
    {skip:process.platform !== 'linux' || !/^\/home\/[A-Za-z0-9][A-Za-z0-9_.-]*$/u.test(os.homedir())},async t=>{
    const f = await fixture(t);
    const dir = await mkdtemp(path.join(os.homedir(),'yed1z-infra-fixture-'));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    const file = path.join(dir,'status.md');
    const body = '\uFEFFGuida di prova, versione autorizzata.\n';
    await writeFile(file,body);
    f.target.infrastructure!.files = {notes:{path:file,sha256:sha256(body)}};
    await f.save();
    const operation = {kind:'inspect-infrastructure',tool:'infra_read_file',resource:'notes'} as const;
    const result = await f.run({operation});
    assert.deepEqual(result.data,{resource:'notes',text:body,verified:true});
    assert.equal(JSON.stringify(result).includes(file),false);
    await writeFile(file,'unexpected revision');
    await assert.rejects(f.run({operation}),{message:'Remote infrastructure operation failed.'});
});

test('host tools send no operation to older runners and reject altered or oversized observations',unix,async t=>{
    const f = await fixture(t);
    const marker = path.join(f.root,'sent');
    const capabilities = ['durable-receipts','workspace-admission','artifact-snapshot','version-health','step-receipts'];
    const peer = (result?:unknown) => f.peer(`
        require('readline').createInterface({input:process.stdin}).on('line',line=>{
            const frame = JSON.parse(line);
            if(frame.type==='hello') console.log(JSON.stringify({...frame,capabilities:${JSON.stringify(result?[...capabilities,'infrastructure-v1']:capabilities)}}));
            else {
                require('fs').writeFileSync(${JSON.stringify(marker)},'sent');
                console.log(JSON.stringify({type:'result',result:${JSON.stringify(result)}}));
            }
        });
    `);
    await peer();
    await assert.rejects(f.run(),/capabilities/);
    await assert.rejects(readFile(marker),{code:'ENOENT'});
    const observed = {ok:true,output:'{}',data:{},evidence:[{kind:inspect.tool,targetId:f.target.id,workspace:'.',
        startedAt:new Date().toISOString(),finishedAt:new Date().toISOString(),operationId:'read',infrastructure:inspect,outputSha256:sha256('{}')}]};
    await peer({...observed,evidence:[{...observed.evidence[0],infrastructure:{...inspect,tool:'system_info'}}]});
    await assert.rejects(f.run({operationId:'read'}),/receipt/);
    await peer({...observed,data:{text:'x'.repeat(64_001)}});
    await assert.rejects(f.run({operationId:'read'}),/oversized/);
    f.target.infrastructure!.files = {notes:{path:'/home/fixture/notes.md',sha256:sha256('original')}};
    const operation = {kind:'inspect-infrastructure',tool:'infra_read_file',resource:'notes'} as const;
    const data = {resource:'notes',text:'changed',verified:true}, output = JSON.stringify(data);
    await peer({...observed,output,data,evidence:[{...observed.evidence[0],kind:operation.tool,
        infrastructure:operation,outputSha256:sha256(output)}]});
    await assert.rejects(f.run({operation,operationId:'read'}),/authorized version/);
});

test('journalled restart at a browsing root gates the configured unit, rejects replay and preserves other write guards',unix,async t=>{
    const f = await fixture(t);
    const denied = await f.run({operation:restart,operationId:'denied',approve:async approval=>{
        assert.equal(approval.requiresExplicitApproval,true);
        assert.equal(approval.kind,'command');
        assert.match(approval.detail,/demo-worker\.service \(user\)/);
        return false;
    }});
    assert.equal(denied.denied,true);
    assert.equal(f.receipt('denied')?.state,'denied');
    assert.deepEqual(f.receipt('denied')?.processes,[]);
    await assert.rejects(readFile(f.effect),{code:'ENOENT'});
    let granted = false, checkedAfterGrant = false;
    const executeRestart = () => f.run({operation:restart,operationId:'once',approve:async()=>granted=true,
        assertWritable:async()=>{if(granted) checkedAfterGrant=true;}});
    const result = await executeRestart();
    assert.equal(checkedAfterGrant,true);
    assert.equal(result.ok,true);
    assert.deepEqual(result.data,{service:'demo',status:'restarted'});
    assert.deepEqual(result.evidence[0].infrastructure,restart);
    const receipt = f.receipt('once')!;
    assert.equal(receipt.state,'succeeded');
    assert.ok(receipt.processes[0].closedAt);
    assert.doesNotMatch(JSON.stringify(receipt),/sensitive output/);
    await assert.rejects(executeRestart(),{code:'REMOTE_UNCERTAIN',operationId:'once'});
    assert.deepEqual(JSON.parse(await readFile(f.effect,'utf8')),
        ['/usr/bin/systemctl','--user','--no-ask-password','--no-pager','restart','--','demo-worker.service']);
    await assert.rejects(f.run({operation:{kind:'command',recipeId:'demo'}}),{code:'WORKSPACE_SCOPE'});
});

test('a remote peer cannot weaken the approval requirement or report success without a decision',unix,async t=>{
    const f = await fixture(t);
    const approval = restartApproval({target:f.target},restart);
    delete approval.requiresExplicitApproval;
    let called = false;
    const run = () => f.run({operation:restart,operationId:'manual',approve:async()=>called=true});
    for (const response of [{type:'approval',id:'manual',approval},{type:'result',result:{ok:true,output:'{}',data:{},evidence:[]}}]) {
        await f.peer(`
            require('readline').createInterface({input:process.stdin}).on('line',line=>{
                const frame = JSON.parse(line);
                console.log(JSON.stringify(frame.type==='hello' ? {...frame,capabilities:['durable-receipts','workspace-admission',
                    'artifact-snapshot','version-health','step-receipts','infrastructure-v1']} : ${JSON.stringify(response)}));
            });
        `);
        await assert.rejects(run(),{code:'REMOTE_UNCERTAIN',operationId:'manual'});
    }
    assert.equal(called,false);
});

for (const outcome of ['failed','timeout'] as const) {
    test(`a ${outcome} restart stays uncertain across workspaces and cannot be repeated`,unix,async t=>{
        const f = await fixture(t,outcome);
        await mkdir(path.join(f.root,'app')); await mkdir(path.join(f.root,'docs'));
        f.target.infrastructure!.services!.demo.automatic = true;
        await f.save();
        const result = await f.run({operation:restart,operationId:outcome,workspace:'app',approve:async approval=>{
            assert.equal(approval.requiresExplicitApproval,undefined);
            return true;
        }});
        assert.equal(result.ok,false);
        assert.equal(result.evidence[0].uncertain,true);
        assert.equal(result.evidence[0].timedOut,outcome === 'timeout');
        assert.equal(f.receipt(outcome)?.state,'uncertain');
        await assert.rejects(f.run({operation:restart,operationId:'retry',workspace:'docs'}),{code:'RESOURCE_QUARANTINED'});
        assert.equal(f.receipt('retry'),undefined);
        assert.doesNotMatch(JSON.stringify(result),/sensitive output/);
    });
}

test('changing node policy during approval never launches a process',unix,async t=>{
    const f = await fixture(t);
    await assert.rejects(f.run({operation:restart,operationId:'changed',approve:async()=>{
        await f.save({...f.target,infrastructure:{}});
        return true;
    }}),{code:'REMOTE_UNCERTAIN'});
    assert.deepEqual(f.receipt('changed')?.processes,[]);
    await assert.rejects(readFile(f.effect),{code:'ENOENT'});
});

for (const {scenario,automatic,commands,decision,failed,full} of [
    {scenario:'Full Access inherits the automatic service grant',automatic:true,commands:true,decision:undefined,full:true},
    {scenario:'Full Access honors manual service policy',automatic:false,commands:true,decision:false,full:true},
    {scenario:'manual approval',automatic:true,commands:false,decision:true},
    {scenario:'automatic grant',automatic:true,commands:true,decision:undefined},
    {scenario:'automatic grant and failed restart',automatic:true,commands:true,decision:undefined,failed:true},
    {scenario:'automatic grant excluded by service policy and explicit refusal',automatic:false,commands:true,decision:false}
]) test('HTTP admin chat service_restart with '+scenario,unix,async t=>{
    const f = await fixture(t,failed?'failed':'success');
    f.target.infrastructure!.services!.demo.automatic = automatic;
    await f.save();
    const directory = await mkdtemp(path.join(os.tmpdir(),'yed1z-infra-app-'));
    const app = new Application({
        directory, config:{...defaultConfig(),port:0,nodes:[],links:[],resourceGroups:[],targets:[f.target],
            providers:[{id:'infra-fixture',label:'Fixture',kind:'openai-compatible',baseUrl:'http://127.0.0.1:1/v1',
                enabled:true,nodeIds:[],resourceGroupIds:[],models:[{model:'chat',label:'Chat',contextWindow:32768,capabilities:['chat','tools']}]}]},
        complete:async request=>{
            const result = request.messages.find(message=>message.role==='tool');
            if (!result) {
                const tool = request.tools?.find(item=>item.name==='service_restart');
                assert.deepEqual(tool?.parameters.properties,{resource:{type:'string',enum:['demo']}});
                assert.equal(request.tools?.some(item=>item.name==='run_command'),false);
                assert.doesNotMatch(JSON.stringify(request.messages),/docker_cli_missing/);
            }
            return {
                text:result ? 'Esito registrato.' : '',
                toolCalls:result ? [] : [{id:'restart-proposal',name:'service_restart',arguments:'{"resource":"demo"}'}],
                finishReason:result ? 'stop' : 'tool_calls',usage:{inputTokens:10,outputTokens:10},
                metrics:{totalMs:1,sources:{usage:'provider',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}},
                quota:{state:'unknown',source:'unknown',observedAt:new Date().toISOString()}
            };
        }
    });
    try {
        const owner = app.store.createUser('Server owner','admin');
        const other = app.store.createUser('Other admin','admin');
        app.catalog.seed(owner.user);
        const routeId = app.catalog.models(owner.user)[0]!.id;
        const port = await app.listen();
        const api = async (endpoint:string,body:unknown,status:number,token=owner.token)=>{
            const response = await fetch('http://127.0.0.1:'+port+endpoint,{method:'POST',
                headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
            const data = await response.json();
            assert.equal(response.status,status,JSON.stringify(data));
            return data;
        };
        const {project,conversation} = await api('/api/workbench/servers/configured%3Afixture/conversations',{routeId,visibility:'private'},201);
        const grant=full ? await api('/api/conversations/'+conversation.id+'/full-access',{
            confirm:true,expectedWorkspace:conversationDestination(project,conversation),durationMinutes:60
        },200) : undefined;
        const accepted:Run = await api('/api/conversations/'+conversation.id+'/messages',{
            fullAccessGrantId:grant?.grant.id,
            text:'Riavvia il servizio demo',routeId,mode:'chat',expectedWorkspace:conversationDestination(project,conversation),
            permissions:{write:commands,commands,deploy:false},routing:{strategy:'pinned',fallbackRouteIds:[],automaticFallback:false}
        },202);
        const current = ()=>app.store.require<Run>('run',accepted.id);
        const approvals = ()=>app.store.all<Approval>('approval').filter(entry=>entry.runId===accepted.id);
        const deadline = Date.now()+15_000;
        while (!approvals().length && !['failed','succeeded','cancelled','interrupted'].includes(current().status)) {
            assert.ok(Date.now()<deadline,current().status);
            await delay(10);
        }
        if (decision !== undefined) {
            const pending = approvals()[0];
            assert.equal(pending?.status,'pending',current().error);
            assert.equal(pending.kind,'command');
            assert.match(pending.detail,/demo-worker\.service/);
            assert.equal(current().tasks[0].actions?.[0]?.status,'awaiting_approval');
            await assert.rejects(readFile(f.effect),{code:'ENOENT'});
            const endpoint = '/api/approvals/'+pending.id;
            await api(endpoint,{approved:true},404,other.token);
            await api(endpoint,{approved:decision},200);
        } else assert.equal(approvals().length,0);
        await app.orchestrator.idle(accepted.id);
        const run = current(), expected = failed ? 'uncertain' : decision === false ? 'denied' : 'succeeded';
        assert.equal(!!run.operations?.[0]?.fullAccessApproved,!!full && decision===undefined);
        const evidence = app.store.all<Evidence>('evidence').filter(proof=>proof.runId===run.id && proof.kind==='tool' && proof.title==='service_restart');
        assert.equal(evidence.length,1,run.error);
        assert.equal(evidence[0].ok,expected === 'succeeded');
        assert.equal(run.operations?.length,1);
        assert.equal(run.operations[0].state,expected);
        assert.equal(evidence[0].details?.operationId,run.operations[0].id);
        const receipt = f.receipt(run.operations[0].id);
        assert.equal(receipt?.state,expected);
        assert.deepEqual(evidence[0].details?.execution,receipt?.result?.evidence);
        assert.equal(run.tasks[0].actions?.[0].invocation,'service_restart(resource="demo")');
        const grants = app.store.replay(owner.user.id).filter(event=>event.runId===run.id && event.type==='approval.granted' && event.data?.source===(full?'full-access':'run-grant'));
        assert.equal(grants.length,decision===undefined?1:0);
        if (expected !== 'denied') {
            assert.equal(run.status,failed?'interrupted':'succeeded',run.error);
            if (failed) assert.equal(run.errorCode,'EXECUTION_UNCERTAIN');
            assert.equal(JSON.parse(await readFile(f.effect,'utf8')).at(-1),'demo-worker.service');
        } else {
            assert.equal(evidence[0].details?.denied,true);
            await assert.rejects(readFile(f.effect),{code:'ENOENT'});
        }
    } finally { await app.close(); await rm(directory,{recursive:true,force:true}); }
});
