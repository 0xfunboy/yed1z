import { needsStrixReclaim } from './strix-cold.ts';
import { execFile } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

type NodeName = '01-COMPUTE' | '02-COMPUTE';
type Profile = 'strix-nixlab1214' | 'strix-qwen';
type Resident = Profile | 'none' | 'transition' | 'conflict';
const pair: NodeName[] = ['01-COMPUTE', '02-COMPUTE'];
const GiB = 1024 * 1024; // All kernel memory figures below are KiB.

export interface NodePressureSample {
    node: NodeName;
    guardActive: boolean;
    archiving: boolean;
    cooldownSeconds: number;
    resident: Resident;
    availableKiB: number;
    freeKiB: number;
    cmaFreeKiB: number;
    swapFreeKiB: number;
    gpuActiveKiB: number;
    normalReserveKiB: number;
    reclaimReady?: boolean;
    psiFull10: number;
    cpuMilliC: number;
}
export interface NodePressureAssessment {
    ok: boolean;
    reason: string;
    nodes: NodePressureSample[];
}

// Self-contained TypeScript. Type stripping and the production bundle both
// yield a plain function we can send on stdin to the two managed Node hosts.
// No HTTP data, credentials or per-call parameters become part of the script.
async function collect(verifyStop: boolean): Promise<void> {
    const { readFileSync, readdirSync, statSync } = await import('node:fs');
    const { execFileSync } = await import('node:child_process');
    const read = (file: string) => readFileSync(file, 'utf8').trim();
    const node = read('/proc/sys/kernel/hostname');
    const uid = process.getuid!();
    const runtime = '/run/user/' + uid;
    const app = '/sys/fs/cgroup/user.slice/user-' + uid + '.slice/user@' + uid + '.service/app.slice/';
    if (!statSync(runtime).isDirectory()) throw new Error();
    const units: Record<string, string> = node === '01-COMPUTE'
        ? { 'strix-nixlab1214': 'yed1z-evo-resident.service', 'strix-qwen': 'qwen-gufo.service' }
        : { 'strix-nixlab1214': 'yed1z-evo-resident-rank1.service' };
    const guard = 'evo-guard.service';
    const proofFields = verifyStop ? ['--all', '-p', 'LoadState', '-p', 'Job', '-p', 'MainPID', '-p', 'ControlPID'] : [];
    const raw = execFileSync('/usr/bin/systemctl', ['--user', 'show', '-p', 'Id', '-p', 'ActiveState', ...proofFields, '--', guard, ...Object.values(units)], {
        timeout: 350, killSignal: 'SIGKILL', encoding: 'utf8', env: { XDG_RUNTIME_DIR: runtime, LC_ALL: 'C' }
    });
    const states = new Map(raw.trim().split('\n\n').map(block => {
        const fields = Object.fromEntries(block.split('\n').map(line => line.split('=')));
        return [fields.Id, fields];
    }));
    const populated = (unit: string) => {
        if (!statSync(app + unit, { throwIfNoEntry: false })) return false;
        const events = read(app + unit + '/cgroup.events');
        if (!/^frozen 0$/m.test(events) || !/^populated [01]$/m.test(events)) throw new Error();
        return /^populated 1$/m.test(events);
    };
    const guardActive = states.get(guard)?.ActiveState === 'active' && populated(guard);
    const active: string[] = [];
    for (const [profile, unit] of Object.entries(units)) {
        const state = states.get(unit)?.ActiveState;
        const used = populated(unit);
        if (state === 'active' && used) active.push(profile);
        else if (used || (state !== 'inactive' && state !== 'failed')) active.push('transition');
    }
    const resident = active.length > 1 ? 'conflict' : active[0] ?? 'none';
    let unitsStopped, listenersClear;
    if (verifyStop) {
        unitsStopped = Object.values(units).every(unit => {
            const fields = states.get(unit);
            // The rank services are transient and are collected on stop.
            const collected = unit.startsWith('yed1z-evo-resident') && fields?.LoadState === 'not-found' && fields.ActiveState === 'inactive';
            return (fields?.LoadState === 'loaded' || collected) && fields.Job === '' && fields.MainPID === '0' && fields.ControlPID === '0';
        });
        // StrixFold control and data channels, plus the two HTTP engines on rank 0.
        const ports = [19951, 19952, 19960];
        if (node === '01-COMPUTE') ports.push(18239, 18562);
        const filter = ports.map(port => 'sport = :' + port).join(' or ');
        listenersClear = execFileSync('/usr/bin/ss', ['-H', '-ltn', filter], {
            timeout: 150, killSignal: 'SIGKILL', encoding: 'utf8', env: { LC_ALL: 'C' }
        }).trim() === '';
    }
    const archiving = readdirSync(app).some(unit => /^archivio-(?:evo|gufo)-.*\.service$/.test(unit) && populated(unit));
    const marker = statSync(runtime + '/evo-guard.cooldown', { throwIfNoEntry: false });
    const cooldownSeconds = marker ? Math.max(0, Math.min(600, Math.ceil((marker.mtimeMs + 600000 - Date.now()) / 1000))) : 0;
    const sensors = '/sys/class/hwmon/';
    const cpu = readdirSync(sensors).find(hw => read(sensors + hw + '/name') === 'k10temp');
    if (!cpu || read(sensors + cpu + '/temp1_label') !== 'Tctl') throw new Error();
    const cpuMilliC = Number(read(sensors + cpu + '/temp1_input'));

    // Keep Normal independent of DMA32. Subtract the zone's CMA and minimum
    // watermark, not the global reserve. Read GPUActive without waking the GPU.
    const pageKiB = Number(execFileSync('/usr/bin/getconf', ['PAGESIZE'], { timeout: 100, encoding: 'utf8' })) / 1024;
    const zones = read('/proc/zoneinfo').split(/^Node /m).filter(block => /^\d+, zone\s+Normal$/m.test(block));
    const margins = zones.map(block => {
        const pages = Number(/^\s*pages free\s+(\d+)$/m.exec(block)?.[1]);
        const cma = Number(/^\s*nr_free_cma\s+(\d+)$/m.exec(block)?.[1]);
        const min = Number(/^\s*min\s+(\d+)$/m.exec(block)?.[1]);
        return (pages - cma - min) * pageKiB;
    });
    const normalReserveKiB = Math.max(0, Math.min(...margins));
    const socket = statSync('/run/yed1z-evo-reclaim.sock', { throwIfNoEntry: false });
    let reclaimReady = false;
    if (socket?.isSocket() === true && socket.uid === uid && (socket.mode & 0o777) === 0o600) {
        try {
            // A listening socket alone cannot prove systemd can spawn the
            // worker. The original one-task sandbox failed during setup.
            const unit = read('/etc/systemd/system/yed1z-evo-reclaim@.service');
            reclaimReady = Number(/^TasksMax=(\d+)$/m.exec(unit)?.[1]) >= 8;
        } catch { /* Missing worker only vetoes launches needing reclamation. */ }
    }
    const mem = Object.fromEntries(Array.from(read('/proc/meminfo').matchAll(/^(\w+):\s+(\d+) kB$/gm), m => [m[1], Number(m[2])]));
    const psiFull10 = Number(/^full avg10=([\d.]+) /m.exec(read('/proc/pressure/memory'))?.[1]);
    console.log(JSON.stringify({ node, guardActive, archiving, cooldownSeconds, resident, unitsStopped, listenersClear,
        availableKiB: mem.MemAvailable, freeKiB: mem.MemFree, cmaFreeKiB: mem.CmaFree, swapFreeKiB: mem.SwapFree,
        gpuActiveKiB: mem.GPUActive, normalReserveKiB, reclaimReady, psiFull10, cpuMilliC }));
}
const script = 'await (' + collect.toString() + ')';

const peerHost = process.env.YED1Z_STRIX_PEER_HOST;
export function strixPeerArguments(host?: string): string[] {
    if (!host || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/.test(host)) throw new Error('Missing or invalid Strix peer alias');
    return [
        '-T', '-S', 'none', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=1', '-o', 'ConnectionAttempts=1',
        '-o', 'StrictHostKeyChecking=yes', '-o', 'UpdateHostKeys=no', '-o', 'ClearAllForwardings=yes',
        '-o', 'ForwardAgent=no', host, '/usr/bin/env -i PATH=/usr/bin:/bin LC_ALL=C /usr/bin/node --input-type=module -'
    ];
}

function probe(node: NodeName, verifyStop = false, signal?: AbortSignal): Promise<string> {
    const local = node === pair[0];
    const args = local ? ['--input-type=module', '-'] : strixPeerArguments(peerHost);
    return new Promise((resolve, reject) => {
        const child = execFile(local ? '/usr/bin/node' : '/usr/bin/ssh', args, {
            timeout: local ? 650 : 850, killSignal: 'SIGKILL', maxBuffer: 4096, signal,
            env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' }, encoding: 'utf8'
        }, (err, stdout) => err ? reject(err) : resolve(stdout));
        child.stdin?.on('error', reject).end(script + (verifyStop ? '(true);\n' : '(false);\n'));
    });
}

const numeric = ['availableKiB', 'freeKiB', 'cmaFreeKiB', 'swapFreeKiB', 'gpuActiveKiB', 'normalReserveKiB', 'cpuMilliC', 'cooldownSeconds'] as const;
function parse(node: NodeName, raw: string, verifyStop = false): NodePressureSample {
    const s = JSON.parse(raw);
    if (s?.node !== node || typeof s.guardActive !== 'boolean' || typeof s.archiving !== 'boolean' ||
        (s.reclaimReady !== undefined && typeof s.reclaimReady !== 'boolean') ||
        (verifyStop && (s.unitsStopped !== true || s.listenersClear !== true)) ||
        !['none', 'transition', 'conflict', 'strix-qwen', 'strix-nixlab1214'].includes(s.resident) ||
        numeric.some(k => !Number.isSafeInteger(s[k]) || s[k] < 0) || s.cooldownSeconds > 600 ||
        !Number.isFinite(s.psiFull10) || s.psiFull10 < 0 || s.psiFull10 > 100 ||
        s.cpuMilliC < 1000 || s.cpuMilliC > 140000) throw new Error('Invalid node sample');
    // Return only validated fields, never remote diagnostics or extra properties.
    return Object.freeze({ node, guardActive: s.guardActive, archiving: s.archiving, resident: s.resident,
        cooldownSeconds: s.cooldownSeconds, availableKiB: s.availableKiB, freeKiB: s.freeKiB,
        cmaFreeKiB: s.cmaFreeKiB, swapFreeKiB: s.swapFreeKiB, gpuActiveKiB: s.gpuActiveKiB,
        normalReserveKiB: s.normalReserveKiB, reclaimReady: s.reclaimReady, psiFull10: s.psiFull10, cpuMilliC: s.cpuMilliC });
}

function resident(nodes: NodePressureSample[]): Profile | 'none' | 'conflict' {
    const [a, b] = nodes;
    if (a?.node !== pair[0] || b?.node !== pair[1]) return 'conflict';
    if (a.resident === 'strix-nixlab1214' && b.resident === a.resident) return a.resident;
    if (b.resident === 'none' && (a.resident === 'none' || a.resident === 'strix-qwen')) return a.resident;
    return 'conflict';
}

function unavailable(nodes: NodePressureSample[]): string | undefined {
    if (nodes.length !== 2) return nodes[0]?.node === pair[0] ? 'PRESSURE_SAMPLE_02' : 'PRESSURE_SAMPLE_01';
    if (nodes.some(n => !n.guardActive)) return 'PRESSURE_GUARD';
    if (nodes.some(n => n.cooldownSeconds)) return 'PRESSURE_COOLDOWN';
    if (nodes.some(n => n.archiving)) return 'PRESSURE_ARCHIVE';
    if (resident(nodes) === 'conflict') return 'PRESSURE_RESIDENT_CONFLICT';
}

// Admission is deliberately earlier than the independent emergency watchdog.
// File cache may shrink MemFree substantially. Never use MemFree alone.
function pressure(n: NodePressureSample): string | undefined {
    const net = n.availableKiB - n.cmaFreeKiB;
    const spare = n.freeKiB - n.cmaFreeKiB;
    if (n.cpuMilliC >= 95000) return 'PRESSURE_THERMAL';
    if (n.gpuActiveKiB >= 110 * GiB || (n.gpuActiveKiB >= 107 * GiB && n.cmaFreeKiB > 5 * GiB && net < 3 * GiB)) return 'PRESSURE_GPU';
    if (n.normalReserveKiB === 0 || (n.normalReserveKiB < 256 * 1024 && (net < 2 * GiB || n.psiFull10 >= 1 || n.swapFreeKiB < 2 * GiB))) return 'PRESSURE_NORMAL';
    if (n.availableKiB < 8 * GiB || (net < 1.5 * GiB && spare < 2 * GiB)) return 'PRESSURE_RAM';
    if ((n.psiFull10 >= 0.5 && n.swapFreeKiB < 3.25 * GiB && n.availableKiB < 18 * GiB) ||
        n.psiFull10 >= 5 || (n.psiFull10 >= 1 && (n.swapFreeKiB < 4 * GiB || n.availableKiB < 18 * GiB || net < 5 * GiB))) return 'PRESSURE_PSI';
    if (n.swapFreeKiB < 2 * GiB && n.availableKiB < 18 * GiB) return 'PRESSURE_SWAP';
}

// Preflight the cold side of a recipe. A healthy outgoing model must be
// allowed to drain first. The systemd start hook repeats the cold check
// after release, just before allocating the new model.
function cold(n: NodePressureSample, target: Profile): string | undefined {
    if (target === 'strix-qwen' && n.node === pair[1]) return;
    const ds = target === 'strix-nixlab1214';
    if (ds && n.reclaimReady === false && needsStrixReclaim(n.resident,n.normalReserveKiB,n.gpuActiveKiB)) return 'PRESSURE_COLD_NORMAL';
    if (n.resident !== 'none') return;
    if (n.availableKiB < (ds ? 115 : 100) * GiB || n.availableKiB - n.cmaFreeKiB < (ds ? 102 : 88) * GiB) return 'PRESSURE_COLD_RAM';
    if (n.swapFreeKiB < 4 * GiB) return 'PRESSURE_COLD_SWAP';
    if (n.gpuActiveKiB > 2 * GiB) return 'PRESSURE_COLD_GPU';
    if (n.psiFull10 >= 1) return 'PRESSURE_COLD_PSI';
}

export function hasResident({ nodes }: NodePressureAssessment): boolean {
    const profile = resident(nodes);
    return profile !== 'none' && profile !== 'conflict';
}

export function shouldDrain({ nodes, ok, reason }: NodePressureAssessment): boolean {
    return !ok && !unavailable(nodes) && nodes.some(n => n.resident !== 'none' && pressure(n) === reason);
}

function assess(nodes: NodePressureSample[], target?: Profile, operation?: 'recipe' | 'inference'): NodePressureAssessment {
    let reason = unavailable(nodes) || nodes.map(pressure).find(Boolean);
    if (!reason && target && operation === 'inference' && target !== resident(nodes)) reason = 'PRESSURE_RESIDENT_MISMATCH';
    if (!reason && target && operation === 'recipe') reason = nodes.map(n => cold(n, target)).find(Boolean);
    return { ok: !reason, reason: reason ?? 'OK', nodes: [...nodes] };
}

export class NodePressureGuard {
    private readonly read: typeof probe;
    private pending?: Promise<NodePressureSample[] | undefined>;
    private cached?: { until: number; nodes: NodePressureSample[] };

    constructor(read: typeof probe = probe) { this.read = read; }

    /** Never share a stop proof with a probe already in flight at controller exit.
     * The OS cooldown and residual pressure still veto any subsequent admission. */
    async confirmStopped(signal: AbortSignal): Promise<boolean> {
        const start = performance.now();
        const samples = Promise.all(pair.map(async node => {
            try {
                const s = parse(node, await this.read(node, true, signal), true);
                return s.guardActive && !s.archiving && s.resident === 'none' && s.gpuActiveKiB <= 2 * GiB;
            } catch { return false; }
        }));
        const result = await Promise.race([samples, delay(1000, undefined, { signal, ref: false })]);
        return !signal.aborted && performance.now() - start < 1000 && result?.every(Boolean) === true;
    }

    async check(fresh = false, target?: Profile, operation?: 'recipe' | 'inference'): Promise<NodePressureAssessment> {
        // Coalesce all readers, including fresh admissions, but cache measurements
        // only. A /load decision must never authorize a different recipe.
        const now = performance.now();
        if (!this.pending && !fresh && this.cached && this.cached.until > now) return assess(this.cached.nodes, target, operation);
        this.pending ??= Promise.all(pair.map(async node => {
            try { return parse(node, await this.read(node)); }
            catch { return undefined; }
        })).then(samples => {
            // A stalled event loop can delay both the child timer and its exit
            // callback. Never authorize work from that late result or an older cache.
            if (performance.now() - now >= 1000) {
                this.cached = undefined;
                return undefined;
            }
            const nodes = samples.filter((s): s is NodePressureSample => !!s);
            this.cached = { nodes, until: now + 2000 };
            return nodes;
        }).finally(() => { this.pending = undefined; });
        const nodes = await this.pending;
        return nodes ? assess(nodes, target, operation) : { ok: false, reason: 'PRESSURE_SAMPLE_STALE', nodes: [] };
    }
}
