import assert from 'node:assert/strict';
import cp from 'node:child_process';
import fs from 'node:fs';
import { createServer, type RequestListener } from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import { Readable } from 'node:stream';
import { test, type TestContext } from 'node:test';
import { collectInfrastructure } from '../src/execution/infra-probes.ts';
import { unavailableInfrastructure } from '../src/execution/infra-prerequisites.ts';
import type { InfrastructurePolicy } from '../src/execution/infrastructure-policy.ts';

const probe = (tool: string, resource?: string, policy: InfrastructurePolicy = {}, signal = new AbortController().signal) =>
    collectInfrastructure(tool, resource, policy, os.tmpdir(), signal);

test('host prerequisite checks use fixed paths and treat a denied stat as inconclusive',t=>{
    const target = {id:'server',kind:'local' as const,nodeId:'local',workspaceRoot:os.tmpdir(),commands:[],infrastructure:{}};
    const observed:string[] = [];
    t.mock.method(fs,'statSync',(file:string)=>{
        observed.push(file);
        if (file==='/usr/bin/systemctl') throw Object.assign(Error('PRIVATE_ERROR'),{code:'EACCES'});
        if (file==='/var/run/docker.sock' || file==='/usr/bin/journalctl') return undefined;
        return {};
    });
    const unavailable = unavailableInfrastructure(target,'machine',['service_status','service_logs','container_status','process_list','disk_usage']);
    assert.deepEqual(observed.sort(),['/usr/bin/docker','/usr/bin/journalctl','/usr/bin/ps','/usr/bin/systemctl','/var/run/docker.sock']);
    assert.deepEqual(unavailable,[{name:'service_logs',reason:'journalctl_missing'},{name:'container_status',reason:'docker_socket_missing'}]);
});

test('runner refuses user paths, hostnames, arguments, inherited aliases and malformed registrations before I/O', async t => {
    const exec = t.mock.method(cp, 'execFile', () => { throw Error('unexpected command'); });
    const policy = {services: {index: {unit: 'index.service'}}, rpc: {node: {port: 8545}}};
    for (const [tool, resource] of [
        ['disk_usage', '/mnt/private'], ['network_status', 'example.invalid'], ['process_list', 'aux'],
        ['service_status', 'index.service'], ['service_logs', 'toString'], ['rpc_health', 'http://127.0.0.1:8545'],
        ['rpc_health', '__proto__'], ['rpc_health', '8545'], ['service_restart', 'index']
    ]) await assert.rejects(probe(tool, resource, policy), {code: 'INFRA_POLICY'});
    for (const port of ['8545', 0, 99999, 1.5]) {
        await assert.rejects(probe('rpc_health', 'node', {rpc: {node: {port: port as number}}}), {code: 'INFRA_POLICY'});
    }
    await assert.rejects(probe('service_logs', 'app', {services: {app: {unit: '--all.service'}}}), {code: 'INFRA_POLICY'});
    await assert.rejects(probe('process_list', undefined, {}, AbortSignal.abort()), {name: 'AbortError'});
    assert.equal(exec.mock.callCount(), 0);
});

test('disk reads use statfs only for the root, workspace and actual selected local mounts', async t => {
    const table = ['/mnt/nvme-node', '/srv/data', '/home/alice', '/mnt/secret', '/mnt/.ssh', '/srv/data/nested', '/mnt/bad\\040name']
        .map(point => '23 22 3:2 / ' + point + ' rw - ext4 /dev/PRIVATE_SOURCE rw').join('\n') +
        '\n23 22 3:1 / /mnt/network rw - nfs foreign:/file rw,password=PRIVATE_SOURCE\n';
    const read = t.mock.method(fs, 'createReadStream', () => Readable.from([table]));
    const paths: string[] = [], actual = fs.promises.statfs;
    t.mock.method(fs.promises, 'statfs', async (path: string) => {
        paths.push(path);
        if (path === '/' || path === os.tmpdir()) return actual(path);
        return {bsize: 4096, blocks: 10, bfree: 4, bavail: 3};
    });
    const result = await probe('disk_usage') as any;
    assert.equal(read.mock.calls[0].arguments[0], '/proc/self/mountinfo');
    assert.deepEqual(paths, ['/', os.tmpdir(), '/mnt/nvme-node', '/srv/data']);
    assert.ok(result.root.totalBytes > 0 && result.workspace.totalBytes > 0);
    assert.deepEqual(result.mounts[0], {mountpoint: '/mnt/nvme-node', filesystem: 'ext4', totalBytes: 40960, usedBytes: 24576, availableBytes: 12288});
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE_SOURCE|alice|secret/);
});

test('interface summaries omit addresses and network identifiers', async t => {
    t.mock.method(os, 'networkInterfaces', () => ({eth0: [
        {family: 'IPv4', internal: false, address: '192.0.2.34', mac: 'PRIVATE_MAC'},
        {family: 'IPv6', internal: false, address: '2001:db8::1'}
    ]}));
    t.mock.method(fs.promises, 'readdir', async () => ['eth0', 'eth1']);
    t.mock.method(fs.promises, 'readFile', async (path: string) => path === '/sys/class/net/eth0/operstate' ? 'up\n' : 'down\n');
    assert.deepEqual(await probe('network_status'), {interfaces: [
        {name: 'eth0', state: 'up', internal: false, ipv4: 1, ipv6: 1},
        {name: 'eth1', state: 'down', internal: undefined, ipv4: 0, ipv6: 0}
    ], truncated: false});
});

test('fixed binaries use private environments and project only safe fields with coverage limits', {skip: process.platform !== 'linux'}, async t => {
    const policy = {services: {index: {unit: 'index.service', user: true}}};
    const drm = t.mock.method(fs.promises, 'readdir', async () => []);
    syncBuiltinESMExports();
    t.after(() => { drm.mock.restore(); syncBuiltinESMExports(); });
    const outputs: Record<string, string> = {
        '/usr/bin/nvidia-smi': 'NVIDIA GPU, 50, 42, 256, 4096\n',
        '/usr/bin/ps': '4 1 S 2.5 10 indexd\n'.repeat(33),
        '/usr/bin/docker': '0123456789ab\tindex-db\trunning\n',
        '/usr/bin/systemctl': 'ActiveState=active\nLoadState=loaded\nMainPID=4\nEnvironment=PRIVATE_ENV\nExecStart=PRIVATE_COMMAND\n',
        '/usr/bin/journalctl': '{"PRIORITY":"3","MESSAGE":"PRIVATE_LOG"}\n{"PRIORITY":"5","_CMDLINE":"PRIVATE_ARGUMENTS"}\n'
    };
    const calls = t.mock.method(cp, 'execFile', (binary: string, _args: string[], _options: cp.ExecFileOptions,
        callback: (error: Error | null, stdout: string, stderr: string) => void) => {
        callback(outputs[binary] ? null : Error('PRIVATE_STDERR'), outputs[binary], 'PRIVATE_STDERR');
        return {};
    });
    const processes = await probe('process_list') as any;
    assert.equal(processes.processes.length, 32);
    assert.equal(processes.truncated, true);
    assert.deepEqual(processes.processes[0], {pid: 4, parentPid: 1, state: 'S', cpuPercent: 2.5, residentBytes: 10240, name: 'indexd'});
    assert.deepEqual(await probe('container_status'), {engine: 'docker', containers: [{id: '0123456789ab', name: 'index-db', state: 'running'}], truncated: false});
    assert.deepEqual(await probe('service_status', 'index', policy), {ActiveState: 'active', LoadState: 'loaded', MainPID: 4});
    assert.deepEqual(await probe('service_logs', 'index', policy), {entries: 2, limitReached: false, windowSeconds: 3600, counts: {error: 1, notice: 1}});
    const host = await probe('system_info') as any;
    assert.ok(host.memory.totalBytes > 0 && host.uptimeSeconds >= 0);
    assert.deepEqual(host.gpus, [{name: 'NVIDIA GPU', vendor: 'nvidia', utilization: 50, temperatureC: 42, memoryUsedBytes: 268435456, memoryTotalBytes: 4294967296}]);
    const argv = calls.mock.calls.map(call => call.arguments[1] as string[]);
    assert.deepEqual(argv[0], ['-eo', 'pid=,ppid=,state=,pcpu=,rss=,comm=', '--sort=-rss']);
    assert.ok(argv[1].includes('unix:///var/run/docker.sock'));
    assert.ok(argv[2].includes('--user') && argv[2].at(-1) === 'index.service');
    assert.ok(argv[3].includes('--output-fields=PRIORITY') && argv[3].includes('--unit=index.service'));
    for (const {arguments: [, , options]} of calls.mock.calls) {
        assert.ok(options && options.timeout && options.maxBuffer && options.env);
        assert.equal(options.cwd, '/');
        assert.equal(options.shell, false);
        assert.ok(options.timeout <= 5000 && options.maxBuffer <= 256 * 1024);
        assert.ok(Object.keys(options.env).every(k => ['LC_ALL', 'PATH', 'XDG_RUNTIME_DIR'].includes(k)));
    }
    delete outputs['/usr/bin/docker'];
    await assert.rejects(probe('container_status'), {message: 'Host diagnostic unavailable.'});
});

test('Docker absence differs from an empty list and never swallows cancellation or access errors',
    {skip: process.platform !== 'linux'}, async t => {
    let status: number | string | undefined;
    const calls = t.mock.method(cp, 'execFile', (binary: string, _args: string[], _options: cp.ExecFileOptions,
        callback: (error: Error | null, stdout: string, stderr: string) => void) => {
        assert.equal(binary, '/usr/bin/docker');
        callback(status === undefined ? null : Object.assign(Error('PRIVATE_ERROR'), {code: status}), '', 'PRIVATE_STDERR');
        return {};
    });
    let socketError = 'ENOENT';
    const stat = t.mock.method(fs.promises, 'stat', async (file: string) => {
        assert.equal(file, '/var/run/docker.sock');
        throw Object.assign(Error('PRIVATE_PATH'), {code: socketError});
    });
    assert.deepEqual(await probe('container_status'), {engine: 'docker', containers: [], truncated: false});
    status = 'ENOENT';
    assert.deepEqual(await probe('container_status'), {engine: 'docker', available: false, containers: null, reason: 'docker_cli_missing'});
    assert.equal(stat.mock.callCount(), 0);
    status = 1;
    assert.deepEqual(await probe('container_status'), {engine: 'docker', available: false, containers: null, reason: 'docker_socket_missing'});
    socketError = 'EACCES';
    await assert.rejects(probe('container_status'), {message: 'Host diagnostic unavailable.'});
    for (status of ['EACCES', 'ETIMEDOUT']) await assert.rejects(probe('container_status'), {message: 'Host diagnostic unavailable.'});
    assert.equal(stat.mock.callCount(), 2);
    await assert.rejects(probe('container_status', undefined, {}, AbortSignal.abort()), {name: 'AbortError'});
    assert.equal(calls.mock.callCount(), 6);
});

async function fixture(t: TestContext, handler: RequestListener): Promise<InfrastructurePolicy> {
    const server = createServer(handler);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => { server.closeAllConnections(); server.close(); });
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    return {rpc: {node: {port: address.port, chainId: 1}}};
}

test('loopback JSON-RPC is method-bound, validates chain identity, and observes head movement', async t => {
    const calls: string[] = [];
    const policy = await fixture(t, async (req, res) => {
        assert.equal(req.method, 'POST');
        assert.equal(req.url, '/');
        assert.equal(req.headers.authorization, undefined);
        assert.equal(req.headers.cookie, undefined);
        let body = '';
        for await (const part of req) body += part;
        const {id, method} = JSON.parse(body);
        assert.deepEqual(JSON.parse(body), {jsonrpc: '2.0', id, method, params: []});
        calls.push(method);
        const result = ['0xa', '0x10', {startingBlock: '0x0', currentBlock: '0x10', highestBlock: '0x20', extra: 'PRIVATE_SYNC'}, '0x6', '0x11'][id - 1];
        res.end(JSON.stringify({jsonrpc: '2.0', id, result, note: 'PRIVATE_RESPONSE'}));
    });
    const result = await probe('rpc_health', 'node', policy) as any;
    assert.deepEqual(calls, ['eth_chainId', 'eth_blockNumber', 'eth_syncing', 'net_peerCount', 'eth_blockNumber']);
    assert.ok(result.headSample.elapsedMs >= 1150);
    assert.deepEqual(result, {chainId: 10, expectedChainId: 1, chainMatches: false, blockNumber: 17,
        syncing: {startingBlock: 0, currentBlock: 16, highestBlock: 32}, peerCount: 6,
        headSample: {firstBlock: 16, delta: 1, elapsedMs: result.headSample.elapsedMs}});
});

test('RPC rejects redirects, oversized and invalid results, and cancels a stalled response without exposing payloads', async t => {
    const replies = [
        '{"jsonrpc":"2.0","id":2,"result":"0x1"}',
        '{"jsonrpc":"2.0","id":1,"result":"0x1","error":{"message":"PRIVATE_ERROR"}}',
        '{"jsonrpc":"2.0","id":1,"result":["0x1"]}',
        '{"jsonrpc":"2.0","id":1,"result":"0x001"}',
        '{"jsonrpc":"2.0","id":1,"result":"0x20000000000000"}',
        'PRIVATE_RESPONSE'.repeat(2000)
    ];
    const controller = new AbortController();
    let requests = 0;
    const policy = await fixture(t, (req, res) => {
        requests++;
        assert.equal(req.url, '/');
        if (requests === 1) return res.writeHead(307, {location: '/redirect'}).end();
        if (requests <= replies.length + 1) return res.end(replies[requests - 2]);
        res.write('{"jsonrpc":');
        controller.abort();
    });
    for (let i = 0; i <= replies.length; i++) {
        await assert.rejects(probe('rpc_health', 'node', policy), {message: 'RPC health check unavailable or invalid.'});
    }
    await assert.rejects(probe('rpc_health', 'node', policy, controller.signal), {name: 'AbortError'});
    assert.equal(requests, replies.length + 2);
});

test('optional RPC failures preserve head evidence and never imply zero peers or completed synchronization', async t => {
    await Promise.all(['partial', 'inactive', 'malformed', 'timeout'].map(async mode => {
        const policy = await fixture(t, async (req, res) => {
            let body = '';
            for await (const part of req) body += part;
            const {id} = JSON.parse(body);
            if (id === 3 && mode === 'malformed') return res.end('{"jsonrpc":"2.0","id":9,"error":{"code":-32601,"message":"unknown"}}');
            if (id === 3 && mode === 'timeout') return;
            if ((id === 3 || id === 4) && mode === 'partial') {
                return res.end(JSON.stringify({jsonrpc: '2.0', id, error: {code: id === 3 ? -32000 : -32601, message: 'PRIVATE_RPC_ERROR'}}));
            }
            res.end(JSON.stringify({jsonrpc: '2.0', id, result: id === 3 ? false : id === 4 ? '0x0' : '0x1'}));
        });
        if (mode === 'malformed') return assert.rejects(probe('rpc_health', 'node', policy), /unavailable or invalid/);
        const result = await probe('rpc_health', 'node', policy) as any;
        assert.equal(result.chainMatches, true);
        assert.equal(result.blockNumber, 1);
        assert.equal(result.headSample.delta, 0);
        assert.equal(result.syncing, mode === 'inactive' ? false : null);
        assert.equal(result.peerCount, mode === 'partial' ? null : 0);
        assert.deepEqual(result.unavailable, mode === 'partial' ? {eth_syncing: 'unavailable', net_peerCount: 'unsupported'} :
            mode === 'timeout' ? {eth_syncing: 'timeout'} : undefined);
        assert.doesNotMatch(JSON.stringify(result), /PRIVATE_RPC_ERROR/);
    }));
});
