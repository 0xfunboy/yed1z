import { readFileSync, readdirSync, readlinkSync } from 'node:fs';
export interface NativeProcess {
    pid: number;
    start: string;
}
export function identity(pid: unknown): NativeProcess | undefined {
    if (typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid <= 0)
        return;
    try {
        const stat = readFileSync('/proc/' + pid + '/stat', 'utf8');
        const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
        if (fields[0] === 'Z')
            return;
        return { pid, start: fields[19] };
    }
    catch {
        return;
    }
}
export function sameProcess(a: NativeProcess, b?: NativeProcess): boolean { return Boolean(b && a.pid === b.pid && a.start === b.start); }
function sockets(port: number): Set<string> {
    const matches = new Set<string>();
    for (const table of ['tcp', 'tcp6']) {
        const lines = readFileSync('/proc/net/' + table, 'utf8').trim().split('\n').slice(1);
        for (const line of lines) {
            const fields = line.trim().split(/\s+/);
            if (fields[3] === '0A' && parseInt(fields[1].split(':')[1], 16) === port)
                matches.add('socket:[' + fields[9] + ']');
        }
    }
    return matches;
}
export function listenerOwned(port: number, process: NativeProcess): boolean {
    if (!sameProcess(process, identity(process.pid)))
        return false;
    try {
        const sock = sockets(port), dir = '/proc/' + process.pid + '/fd/';
        return sock.size > 0 && readdirSync(dir).some(fd => { try {
            return sock.has(readlinkSync(dir + fd));
        }
        catch {
            return false;
        } });
    }
    catch {
        return false;
    }
}
export function closedListener(port: number): boolean { try {
    return sockets(port).size === 0;
}
catch {
    return false;
} }
export function taskIdentity(pid: number, tid: number): string | undefined {
    try {
        const stat = readFileSync('/proc/' + pid + '/task/' + tid + '/stat', 'utf8');
        return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
    }
    catch {
        return;
    }
}
