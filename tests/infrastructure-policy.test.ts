import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { loadConfig } from '../src/config.ts';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { validateActionArguments } from '../src/action-validation.ts';
import { setConversationVisibility } from '../src/chat-archive.ts';
import type { Conversation, Project, Run, RunSpec, User } from '../src/contracts.ts';
import {
    infrastructurePolicyDigest, infrastructureReads, requireInfrastructureOperation, validateInfrastructurePolicy,
    type InfrastructureOperation, type InfrastructurePolicy
} from '../src/execution/infrastructure-policy.ts';
import type { ExecutionTarget, ToolDefinition } from '../src/execution/types.ts';
import { infrastructureInventory, infrastructureTools, isInfrastructureTool, requestedDiagnostics, requestedService } from '../src/orchestration/infrastructure-tools.ts';
import { rememberPrerequisites } from '../src/execution/infra-prerequisites.ts';
import { Store } from '../src/store.ts';

const digest = 'b'.repeat(64);
test('operator configuration binds a managed policy to a durable SSH target and rejects unknown fields', async t=>{
    const root=await mkdtemp(path.join(tmpdir(),'yed1z-policy-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    const file=path.join(root,'config.json');
    const targetId='ssh_'+'a'.repeat(24);
    const save=(value:unknown)=>writeFile(file,JSON.stringify({serverInfrastructure:{srv_sample:value}}));
    await save({targetId,policy});
    assert.deepEqual(loadConfig(file).serverInfrastructure?.srv_sample,{targetId,policy});
    for (const data of [{targetId,policy,allowShell:true},{targetId:'ssh_other',policy},{targetId,policy:{rpc:{nitro:{port:8547,host:'remote'}}}}]) {
        await save(data);
        assert.throws(()=>loadConfig(file));
    }
});
const policy: InfrastructurePolicy = {
    services: {
        primary: {unit: 'index-worker.service', restart: true, user: true},
        backup: {unit: 'archive-worker.service', restart: true, automatic: true},
        monitor: {unit: 'monitor-only.service'}
    },
    rpc: {chain: {port: 8545, chainId: 1}},
    files: {guide: {path: '/srv/operator/guide.md', sha256: digest}}
};
const denied = {code: 'INFRA_POLICY', effectDispatched: false};

test('infrastructure policies bind resources independently of key order and reject untrusted configuration', () => {
    const original = infrastructurePolicyDigest(policy);
    assert.match(original, /^[0-9a-f]{64}$/u);
    assert.equal(infrastructurePolicyDigest({files: policy.files, rpc: {chain: {chainId: 1, port: 8545}}, services: policy.services}), original);
    assert.notEqual(infrastructurePolicyDigest({...policy, rpc: {chain: {port: 8546, chainId: 1}}}), original);
    assert.notEqual(infrastructurePolicyDigest({...policy, readers: {member: ['disk_usage']}}), original);
    assert.notEqual(infrastructurePolicyDigest(), infrastructurePolicyDigest({}));
    for (const invalid of [
        null, [], {commands: []}, {readers: {u: ['service_restart']}}, {readers: {u: 'system_info'}},
        {services: {x: {unit: 'x.service', automatic: true}}}, {services: {x: {unit: 'x.service', restart: 1}}},
        {services: {x: {unit: 'x.service'}, y: {unit: 'x.service', user: false}}},
        ...['-s.service', 'a@.service', 'a..b.service', 'x*', '/srv/x.service'].map(unit => ({services: {x: {unit}}})),
        {rpc: {chain: {port: 8545, url: 'http://example.invalid'}}}, {rpc: {chain: {port: 8545, chainId: 0}}},
        {rpc: {constructor: {port: 1}}}, {rpc: {'a/b': {port: 1}}}, {rpc: Object.create({chain: {port: 1}})},
        {rpc: Object.fromEntries(Array.from({length: 65}, (_, n) => ['chain' + n, {port: 1}]))},
        {files: {guide: {path: '/srv/guide.md', sha256: 'bad'}}},
        ...['/etc/shadow', '/srv/../etc/file', '/home/user/.ssh/config', '/srv/private.pem', '/tmp/doc'].map(path => ({files: {x: {path, sha256: digest}}}))
    ]) assert.throws(() => validateInfrastructurePolicy(invalid as InfrastructurePolicy), denied);
});

test('host operation admission requires a policy and a resource of the correct kind', () => {
    const read = {kind: 'inspect-infrastructure', tool: 'rpc_health', resource: 'chain'} as const;
    const restart = {kind: 'restart-service', resource: 'primary'} as const;
    assert.equal(requireInfrastructureOperation(read, policy), policy);
    assert.equal(requireInfrastructureOperation(restart, policy), policy);
    assert.throws(() => requireInfrastructureOperation(read), denied);
    for (const invalid of [
        {...read, resource: 'guide'}, {...read, resource: undefined}, {...read, port: 8545}, {...read, method: 'eth_chainId'},
        {...read, tool: 'disk_usage'}, {...read, tool: 'service_restart', resource: 'primary'},
        {...read, tool: 'infra_read_file', resource: policy.files!.guide.path}, {...read, tool: 'service_status', resource: 'index-worker.service'},
        {...restart, resource: 'monitor'}, {...restart, automatic: true}, {...restart, argv: []}
    ]) assert.throws(() => requireInfrastructureOperation(invalid as InfrastructureOperation, policy), denied);
});

async function fixture(t: test.TestContext) {
    const dir = await mkdtemp(path.join(tmpdir(), 'yed1z-infra-policy-'));
    const store = new Store(dir);
    t.after(async () => { store.close(); await rm(dir, {recursive: true, force: true}); });
    const admin = store.createUser('Owner', 'admin').user, member = store.createUser('Member', 'member').user;
    const operator = store.createUser('Operator', 'operator').user, viewer = store.createUser('Viewer', 'viewer').user;
    const stamp = new Date().toISOString();
    const target: ExecutionTarget = {
        id: 'target', nodeId: 'node', kind: 'ssh', workspaceRoot: '/srv/fixture', commands: [], infrastructureServerId: 'server',
        infrastructure: {...policy, readers: {[member.id]: ['disk_usage', 'rpc_health'], [viewer.id]: ['system_info']}}
    };
    const serverDirectory = {path: target.workspaceRoot, machineIdentity: 'machine', directoryIdentity: 'directory'};
    const project = store.put<Project>('project', {
        id: 'project', name: 'Test', description: '', visibility: 'private', ownerId: admin.id, memberIds: [member.id, operator.id, viewer.id],
        targetId: target.id, serverId: 'server', serverDirectory, routes: {}, verifyRecipeIds: [], createdAt: stamp, updatedAt: stamp
    });
    const spec: RunSpec = {serverId: project.serverId, serverDirectory, targetId: target.id, capturedAt: stamp, routes: {}, verifyRecipeIds: [], workspaceActions: true};
    function createRun(actor: User): Run {
        const chat = store.put<Conversation>('conversation', {
            id: 'chat-' + actor.id, ownerId: actor.id, projectId: project.id, title: 'Private', messages: [], createdAt: stamp, updatedAt: stamp
        });
        return {id: 'run-' + actor.id, ownerId: actor.id, projectId: project.id, conversationId: chat.id, mode: 'chat',
            goal: 'Riavvia il servizio primary', spec, status: 'executing', phase: 'test', routeId: 'route', tasks: [],
            iteration: 0, maxIterations: 1, maxParallel: 1, budget: {callsUsed: 0, outputTokensUsed: 0, maxModelCalls: 2, maxOutputTokens: 200},
            permissions: {write: true, commands: true, deploy: false}, createdAt: stamp, updatedAt: stamp};
    }
    const run = createRun(admin);
    const tools = (turn = run, server = target, allowWrites = true) => infrastructureTools(store, turn, server, allowWrites);
    return {store, project, target, run, spec, admin, member, operator, viewer, createRun, tools};
}

const names = (tools: ToolDefinition[]) => tools.map(tool => tool.name);

test('the per-turn host inventory filters only authorized tools and never publishes untrusted SSH data', async t=>{
    const {store,run,target,member,viewer,createRun,tools} = await fixture(t);
    const inventory = (turn=run) => infrastructureInventory(store,turn,target,true);
    assert.deepEqual(inventory().tools,tools());
    rememberPrerequisites(target,'machine',['docker_cli_missing','systemctl_missing','ps_missing']);
    const initial = inventory();
    assert.deepEqual(initial.unavailable,[
        {name:'process_list',reason:'ps_missing'},
        {name:'container_status',reason:'docker_cli_missing'},
        {name:'service_status',reason:'systemctl_missing'},
        {name:'service_restart',reason:'systemctl_missing'}
    ]);
    assert.deepEqual(names(initial.tools),['system_info','disk_usage','network_status','service_logs','rpc_health','infra_read_file']);
    const delegated = inventory(createRun(member));
    assert.deepEqual(names(delegated.tools),['disk_usage','rpc_health']);
    assert.deepEqual(delegated.unavailable,[]);
    assert.deepEqual(inventory(createRun(viewer)),{tools:[],unavailable:[]});
    rememberPrerequisites(target,'machine',['docker_socket_missing','journalctl_missing']);
    assert.deepEqual(inventory().unavailable,[{name:'container_status',reason:'docker_socket_missing'},
        {name:'service_logs',reason:'journalctl_missing'}]);
    assert.equal(initial.unavailable[1].reason,'docker_cli_missing');
    const now=Date.now();
    const clock=t.mock.method(Date,'now',()=>now+61_000);
    assert.deepEqual(inventory().unavailable,[]);
    clock.mock.restore();
    for (const data of [['ps_missing','PRIVATE_ERROR'],['__proto__'],{reason:'PRIVATE_ERROR'},undefined]) {
        rememberPrerequisites(target,'machine',data);
        assert.deepEqual(inventory(),{tools:tools(),unavailable:[]});
    }
});

test('the inventory follows current membership, ownership, visibility, role and explicit reader grants', async t => {
    const {store, project, target, run, admin, member, operator, viewer, createRun, tools} = await fixture(t);
    const turn = createRun(member);
    assert.deepEqual(names(tools(turn)), ['disk_usage', 'rpc_health']);
    assert.deepEqual(tools(createRun(operator)), []);
    assert.deepEqual(tools(createRun(viewer)), []);
    assert.deepEqual(tools(turn, {...target, infrastructure: policy}), []);
    assert.deepEqual(names(tools(turn, {...target, infrastructure: {readers: {[member.id]: ['disk_usage', 'rpc_health']}}})), ['disk_usage']);
    assert.deepEqual(tools({...run, ownerId: 'deleted'}), []);
    assert.deepEqual(tools({...run, conversationId: 'deleted'}), []);
    assert.deepEqual(tools({...run, conversationId: turn.conversationId}), []);
    assert.deepEqual(tools({...turn, projectId: 'unrelated'}), []);
    setConversationVisibility(store, member, turn.conversationId, 'project', 0);
    assert.deepEqual(tools(turn), []);
    setConversationVisibility(store, member, turn.conversationId, 'private', 1);
    assert.deepEqual(names(tools(turn)), ['disk_usage', 'rpc_health']);
    store.put('project', {...project, memberIds: []});
    assert.deepEqual(tools(turn), []);
    store.put('project', project);
    store.put('user', {...member, role: 'viewer'});
    assert.deepEqual(tools(turn), []);
    setConversationVisibility(store, admin, run.conversationId, 'project', 0);
    assert.deepEqual(tools(), []);
});

test('host tools stay on the registered server and are excluded from missions, terminal sessions and unattested folders', async t => {
    const {store, run, target, spec, tools} = await fixture(t);
    assert.deepEqual(names(tools()), [...infrastructureReads, 'service_restart']);
    const staticTarget = {...target, infrastructureServerId: undefined};
    assert.deepEqual(names(tools(run, staticTarget)), names(tools()));
    assert.deepEqual(tools(run, {...staticTarget, id: 'other-target'}), []);
    assert.deepEqual(names(tools(run, {...target, infrastructure: {}})), ['system_info', 'disk_usage', 'process_list', 'network_status', 'container_status']);
    assert.deepEqual(infrastructureTools(store, run, undefined, true), []);
    for (const changes of [{infrastructure: undefined}, {kind: 'editor' as const}, {infrastructureServerId: 'other'}, {id: 'alias'}])
        assert.deepEqual(tools(run, {...target, ...changes}), []);
    for (const changes of [{serverDirectory: undefined}, {serverId: undefined}, {serverId: 'other'}, {terminal: {kind: 'recipe' as const, recipeId: 'test', timeoutMs: 100}}])
        assert.deepEqual(tools({...run, spec: {...spec, ...changes}}), []);
    assert.deepEqual(tools({...run, mode: 'mission'}), []);
});

test('tool schemas publish only aliases and bind restart to one explicitly requested eligible service', async t => {
    const {tools, run, spec, target} = await fixture(t);
    const offered = tools();
    assert.doesNotMatch(JSON.stringify(offered), /index-worker|archive-worker|monitor-only|8545|\/srv\/operator|bbbbbbbb/);
    const valid: Record<string, string[]> = {service_status: ['primary', 'backup', 'monitor'], service_logs: ['primary', 'backup', 'monitor'],
        rpc_health: ['chain'], infra_read_file: ['guide'], service_restart: ['primary']};
    for (const tool of offered) {
        assert.ok(isInfrastructureTool(tool.name));
        const values = valid[tool.name];
        for (const args of values ? values.map(resource => ({resource})) : [{}]) assert.deepEqual(validateActionArguments(tool, args), args);
        for (const args of [{path: '/'}, {resource: 'unknown'}, {resource: 'primary', argv: []}, ...(values ? [{}] : [{resource: 'primary'}])])
            assert.throws(() => validateActionArguments(tool, args), {code: 'ACTION_ARGUMENTS_INVALID'});
    }
    assert.equal(isInfrastructureTool('constructor'), false);
    const restart = offered.find(tool => tool.name === 'service_restart')!;
    assert.throws(() => validateActionArguments(restart, {resource: 'backup'}), {code: 'ACTION_ARGUMENTS_INVALID'});
    assert.equal(requestedService('Please restart the service backup!'), 'backup');
    assert.equal(requestedService('Per favore, riavvia il servizio primary'), 'primary');
    for (const goal of ['Non riavviare il servizio primary', 'restart service primary and backup', 'restart service primary\nreboot', 'restart service --all'])
        assert.equal(requestedService(goal), undefined);
    for (const inventory of [tools(run, target, false), tools({...run, spec: {...spec, workspaceActions: undefined}}),
        tools({...run, goal: 'restart service monitor'}), tools({...run, goal: 'Explain restart service primary'}), tools(run, {...target, kind: 'local'})])
        assert.ok(!names(inventory).includes('service_restart'));
});

test('automatic RPC observations use current read grants and never guess between registered nodes', async t => {
    const {tools, run, target} = await fixture(t);
    const offered = tools();
    const rpc = {name: 'rpc_health', arguments: '{"resource":"chain"}'}, disk = {name: 'disk_usage', arguments: '{}'};
    assert.deepEqual(requestedDiagnostics('Il mio RPC funziona? Quanto spazio è libero su /mnt/nvme-node?', offered), [rpc, disk]);
    assert.deepEqual(requestedDiagnostics('Is RPC running?', offered), [rpc]);
    assert.deepEqual(requestedDiagnostics('RPC health and disk space', offered.filter(tool => tool.name === 'disk_usage')), [disk]);
    assert.deepEqual(requestedDiagnostics('RPC health and disk space', []), []);
    const multi = tools(run, {...target, infrastructure: {...policy, rpc: {...policy.rpc, second: {port: 8546}}}});
    assert.deepEqual(requestedDiagnostics('RPC health', multi), []);
    for (const text of ['Non verificare lo stato RPC', 'Do not check RPC health', 'RPC status http://example.invalid',
        'RPC status 127.0.0.1:8545', 'What is RPC?', 'Service status', 'RPC status ' + 'x'.repeat(500)])
        assert.deepEqual(requestedDiagnostics(text, offered), []);
});

test('RPC reachability questions keep internal service names out of implicit web searches',async t=>{
    const {tools}=await fixture(t);
    const {webSearchRequest}=await import('../src/shared/web-research.ts');
    for(const text of ['Controlla se RPC è online','Check if RPC is online','L’RPC non funziona, verifica lo stato','RPC status without internet']) {
        assert.equal(webSearchRequest(text),undefined,text);
        assert.equal(requestedDiagnostics(text,tools())[0]?.name,'rpc_health',text);
    }
    assert.deepEqual(requestedDiagnostics('Come funziona RPC?',tools()),[]);
    assert.ok(webSearchRequest('Cerca sul web la documentazione RPC'));
});
