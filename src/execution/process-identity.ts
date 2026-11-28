import { readFileSync, readdirSync } from 'node:fs';

export function processIdentity(pid: number): string | undefined {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8'), tail = stat.slice(stat.lastIndexOf(') ') + 2).trim().split(/\s+/u);
    return readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim() + ':' + tail[19];
  } catch { return undefined; }
}

export function processStillRunning(pid: number, identity?: string): boolean {
  try { process.kill(pid, 0); } catch (cause) { return (cause as NodeJS.ErrnoException).code === 'EPERM'; }
  const current = processIdentity(pid);
  return !identity || !current || identity === current;
}

/** Linux zombies cannot execute; PID reuse is treated conservatively. A child
 * that deliberately escapes this process group requires the operator evidence
 * already required by reconciliation. This is not a container/VM boundary. */
export function processGroupStillRunning(groupId: number): boolean {
  if (process.platform === 'linux') {
    try {
      for (const entry of readdirSync('/proc')) {
        if (!/^\d+$/u.test(entry)) continue;
        try {
          const stat = readFileSync(`/proc/${entry}/stat`, 'utf8'), tail = stat.slice(stat.lastIndexOf(') ') + 2).trim().split(/\s+/u);
          if (Number(tail[2]) === groupId && tail[0] !== 'Z' && tail[0] !== 'X') return true;
        } catch { /* Process exited while inspected. */ }
      }
      return false;
    } catch { /* Fall back conservatively to the kernel group probe. */ }
  }
  try { process.kill(process.platform === 'win32' ? groupId : -groupId, 0); return true; }
  catch (cause) { return (cause as NodeJS.ErrnoException).code === 'EPERM'; }
}
