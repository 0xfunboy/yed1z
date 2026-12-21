import cp from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { gpuSysfs } from '../adapters/local-telemetry.ts';
import { collectRpcHealth } from './infra-rpc.ts';
import { requireInfrastructureOperation, type InfrastructurePolicy, type InfrastructureRead } from './infrastructure-policy.ts';

type Binary = 'nvidia-smi' | 'ps' | 'docker' | 'systemctl' | 'journalctl';

// No inherited HOME, Docker context, bus address, shell, workspace cwd, or stderr in the receipt.
async function run(binary: Binary, args: string[], signal: AbortSignal): Promise<string> {
    signal.throwIfAborted();
    if (process.platform !== 'linux') throw new Error('Linux diagnostic unavailable.');
    const env: NodeJS.ProcessEnv = {PATH: '/usr/bin:/bin', LC_ALL: 'C'};
    if (args.includes('--user') && process.getuid) env.XDG_RUNTIME_DIR = '/run/user/' + process.getuid();
    return new Promise((resolve, reject) => {
        cp.execFile('/usr/bin/' + binary, args, {
            cwd: '/', env, signal, encoding: 'utf8', timeout: 3500, maxBuffer: 256 * 1024, killSignal: 'SIGKILL', shell: false
        }, (err, stdout) => err ? reject(Object.assign(new Error('Host diagnostic unavailable.'), {code: err.code})) : resolve(stdout)).stdin?.end();
    });
}

async function systemInfo(signal: AbortSignal) {
    const [amd, csv] = await Promise.all([gpuSysfs(), run('nvidia-smi', [
        '--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total', '--format=csv,noheader,nounits'
    ], signal).catch(() => '')]);
    const nvidia = csv.split('\n').slice(0, 16).flatMap(line => {
        const [name, ...values] = line.split(',').map(value => value.trim());
        if (!/^[\w .()+/-]{1,96}$/u.test(name) || values.length !== 4) return [];
        const [utilization, temperatureC, memoryUsedBytes, memoryTotalBytes] = values.map((value, i) =>
            /^\d{1,9}$/u.test(value) ? Number(value) * (i < 2 ? 1 : 1024 ** 2) : undefined);
        return [{name, vendor: 'nvidia', utilization, temperatureC, memoryUsedBytes, memoryTotalBytes}];
    });
    const cpu = os.cpus(), gpus = [...amd, ...nvidia];
    return {os: {platform: os.platform(), release: os.release().slice(0, 96), arch: os.arch()}, uptimeSeconds: Math.floor(os.uptime()),
        cpu: {model: cpu[0]?.model.slice(0, 120), logicalCores: cpu.length, loadAverage: os.loadavg()},
        memory: {totalBytes: os.totalmem(), freeBytes: os.freemem()}, gpus, gpuSensorAvailable: gpus.length > 0};
}

// Never try a guessed path. Keep only conventional local mountpoints, excluding sources, options and private subtrees.
function localMounts(table: string): Map<string, string> {
    const mounts = new Map<string, string>();
    for (const line of table.split('\n')) {
        const [record, fields] = line.split(' - ', 2);
        const point = record.split(' ', 6)[4], type = fields?.split(' ', 1)[0];
        if (!/^(?:ext[234]|xfs|btrfs|zfs|f2fs|vfat|exfat|ntfs3)$/u.test(type)) continue;
        if (!/^\/(?:home|var|boot|usr|opt|data|storage|(?:mnt|srv)(?:\/[A-Za-z0-9][A-Za-z0-9_-]{0,62})?)$/u.test(point)) continue;
        if (!/(secret|private|credential|token|key|password)/iu.test(point)) mounts.set(point, type);
    }
    return mounts;
}

async function usage(path: string) {
    const {blocks, bsize, bfree, bavail} = await fs.promises.statfs(path);
    return {totalBytes: blocks * bsize, usedBytes: (blocks - bfree) * bsize, availableBytes: bavail * bsize};
}

async function diskUsage(root: string, signal: AbortSignal) {
    const [system, workspace] = await Promise.all([usage('/'), usage(root)]);
    let table = '', truncated = false;
    signal.throwIfAborted();
    try {
        for await (const chunk of fs.createReadStream('/proc/self/mountinfo', {signal, encoding: 'utf8'})) {
            if (table.length + chunk.length > 512 * 1024) { truncated = true; break; }
            table += chunk;
        }
    } catch { truncated = true; }
    signal.throwIfAborted();
    const points = [...localMounts(table)];
    const mounts = await Promise.all(points.slice(0, 32).map(async ([mountpoint, filesystem]) => ({
        mountpoint, filesystem, ...await usage(mountpoint).catch(() => ({available: false}))
    })));
    return {root: system, workspace, mounts, scope: 'selectedLocalMounts', truncated: truncated || points.length > mounts.length};
}

async function processList(signal: AbortSignal) {
    const stdout = await run('ps', ['-eo', 'pid=,ppid=,state=,pcpu=,rss=,comm=', '--sort=-rss'], signal);
    const rows = stdout.trim().split('\n').filter(Boolean);
    const processes = rows.slice(0, 32).flatMap(row => {
        const match = /^\s*(\d+)\s+(\d+)\s+([A-Zt])\s+(\d+(?:\.\d+)?)\s+(\d+)\s+(.+)$/u.exec(row);
        if (!match) return [];
        const [, pid, parentPid, state, cpu, rss, name] = match;
        return [{pid: Number(pid), parentPid: Number(parentPid), state, cpuPercent: Number(cpu), residentBytes: Number(rss) * 1024,
            name: /^[\w.+:-]{1,16}$/u.test(name) ? name : undefined}];
    });
    return {processes, order: 'residentBytesDescending', truncated: rows.length > processes.length};
}

async function networkStatus(signal: AbortSignal) {
    const addresses = os.networkInterfaces();
    // Include links without configured addresses, such as a disconnected physical interface.
    const links = await fs.promises.readdir('/sys/class/net').catch(() => []);
    const names = [...new Set([...Object.keys(addresses), ...links])];
    const selected = names.filter(name => /^[\w][\w.:@-]{0,31}$/u.test(name)).slice(0, 32);
    const interfaces = await Promise.all(selected.map(async name => {
        const rows = Object.hasOwn(addresses, name) ? addresses[name] ?? [] : [];
        const state = (await fs.promises.readFile('/sys/class/net/' + name + '/operstate', {encoding: 'utf8', signal}).catch(() => '')).trim();
        return {name, state: /^(?:up|down|lowerlayerdown|dormant|notpresent|testing|unknown)$/u.test(state) ? state : undefined,
            internal: rows[0]?.internal, ipv4: rows.filter(item => item.family === 'IPv4').length, ipv6: rows.filter(item => item.family === 'IPv6').length};
    }));
    return {interfaces, truncated: names.length > interfaces.length};
}

async function containerStatus(signal: AbortSignal) {
    // /proc/self cannot contain a Docker config or CLI plugins. Pin the system socket.
    const socket = '/var/run/docker.sock';
    let stdout: string;
    try {
        stdout = await run('docker', ['--config', '/proc/self', '--host', 'unix://' + socket,
            'ps', '--last=33', '--format', '{{.ID}}\t{{.Names}}\t{{.State}}'], signal);
    } catch (error) {
        signal.throwIfAborted();
        // A missing dependency is observable. It says nothing about the number
        // of containers. Do not infer absence from a denial, timeout or stderr.
        const code = (error as {code?: unknown})?.code;
        if (code === 'ENOENT') return {engine: 'docker', available: false, containers: null, reason: 'docker_cli_missing'};
        if (typeof code === 'number' && code !== 0) {
            const missing = await fs.promises.stat(socket).then(() => false, err => err.code === 'ENOENT');
            if (missing) return {engine: 'docker', available: false, containers: null, reason: 'docker_socket_missing'};
        }
        throw error;
    }
    const rows = stdout.trim().split('\n').filter(Boolean);
    const containers = rows.slice(0, 32).flatMap(row => {
        const [id, name, state] = row.split('\t');
        if (!/^[0-9a-f]{12}$/u.test(id) || !/^(?:created|restarting|running|removing|paused|exited|dead)$/u.test(state)) return [];
        return [{id, name: /^[\w.-]{1,64}$/u.test(name) ? name : undefined, state}];
    });
    return {engine: 'docker', containers, truncated: rows.length > containers.length};
}

const stateFields = ['LoadState', 'ActiveState', 'SubState', 'UnitFileState', 'Result'];
const counters = ['MainPID', 'NRestarts', 'MemoryCurrent', 'TasksCurrent', 'CPUUsageNSec'];

async function serviceStatus(unit: string, mode: string[], signal: AbortSignal) {
    const stdout = await run('systemctl', [...mode, '--no-pager', '--no-ask-password', 'show',
        '--property=' + [...stateFields, ...counters].join(','), '--', unit], signal);
    const status: Record<string, string | number> = {};
    for (const line of stdout.split('\n')) {
        const [field, value] = line.split('=');
        if (value && stateFields.includes(field) && /^[a-z-]{1,40}$/u.test(value)) status[field] = value;
        if (counters.includes(field) && /^\d+$/u.test(value) && Number.isSafeInteger(Number(value))) status[field] = Number(value);
    }
    if (!status.ActiveState || !status.LoadState) throw new Error('Service metadata unavailable.');
    return status;
}

async function serviceLogs(unit: string, mode: string[], signal: AbortSignal) {
    const stdout = await run('journalctl', [...mode, '--no-pager', '--quiet', '--unit=' + unit, '--since=-1h',
        '--lines=100', '--output=json', '--output-fields=PRIORITY'], signal);
    const priorities = ['emergency', 'alert', 'critical', 'error', 'warning', 'notice', 'info', 'debug'];
    const counts: Record<string, number> = {};
    const rows = stdout.split('\n').filter(Boolean);
    for (const line of rows) {
        const priority = JSON.parse(line)?.PRIORITY;
        const key = typeof priority === 'string' && /^[0-7]$/u.test(priority) ? priorities[Number(priority)] : 'unknown';
        counts[key] = (counts[key] ?? 0) + 1;
    }
    return {windowSeconds: 3600, entries: rows.length, limitReached: rows.length === 100, counts};
}

export async function collectInfrastructure(tool: string, resource: string | undefined, policy: InfrastructurePolicy,
    root: string, signal: AbortSignal): Promise<unknown> {
    signal.throwIfAborted();
    requireInfrastructureOperation({kind: 'inspect-infrastructure', tool: tool as InfrastructureRead, resource}, policy);
    if (tool === 'rpc_health') return collectRpcHealth(policy.rpc![resource!], signal);
    try {
        let result;
        switch (tool) {
            case 'system_info': result = await systemInfo(signal); break;
            case 'disk_usage': result = await diskUsage(root, signal); break;
            case 'process_list': result = await processList(signal); break;
            case 'network_status': result = await networkStatus(signal); break;
            case 'container_status': result = await containerStatus(signal); break;
            case 'service_status':
            case 'service_logs': {
                const {unit, user} = policy.services![resource!];
                const probe = tool === 'service_status' ? serviceStatus : serviceLogs;
                result = await probe(unit, user ? ['--user'] : [], signal);
                break;
            }
            default: throw new Error('Unknown diagnostic.');
        }
        signal.throwIfAborted();
        return result;
    } catch {
        signal.throwIfAborted();
        throw new Error('Host diagnostic unavailable.');
    }
}
