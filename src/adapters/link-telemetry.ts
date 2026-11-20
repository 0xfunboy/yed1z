import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { isIP, isIPv4 } from 'node:net';
import { promisify } from 'node:util';
import type { NetworkLink } from '../contracts.ts';
import type { NetworkInterfaceTelemetry } from './local-telemetry.ts';

const exec = promisify(execFile);
export type LinkMeasurement = Pick<NetworkLink, 'rttMs' | 'rttObservedAt' | 'rttStatus' | 'speedMbps' | 'speedObservedAt'>;

/** A link address can also be a routed peer. Report an IPv4 subnet only if
 * exactly one distinct observed interface prefix contains that peer. */
export function observedSubnet(peer: string, interfaces: NetworkInterfaceTelemetry[]): string | undefined {
  if (!isIPv4(peer)) return;
  const integer = (address: string) => address.split('.').reduce((value, octet) => value * 256 + Number(octet), 0);
  const remote = integer(peer), networks = new Set<string>();
  for (const iface of interfaces) {
    if (iface.up === false) continue;
    for (const cidr of iface.addresses ?? []) {
      const pieces = cidr.split('/');
      if (pieces.length !== 2) continue;
      const [address, bits] = pieces;
      if (!isIPv4(address) || address === peer || !/^\d{1,2}$/.test(bits)) continue;
      const prefix = Number(bits);
      if (prefix < 1 || prefix > 32) continue;
      const block = 2 ** (32 - prefix);
      const network = Math.floor(integer(address) / block);
      if (Math.floor(remote / block) !== network) continue;
      const base = network * block;
      networks.add([24,16,8,0].map(shift => (base >>> shift) & 255).join('.') + '/' + prefix);
    }
  }
  if (networks.size === 1) return networks.values().next().value;
}

/** Linux iputils min/avg/max/mdev summary (milliseconds). */
export function parsePing(output: string): number | undefined {
  const match = /(?:rtt|round-trip) [^=\n]+?=\s*[\d.]+\/([\d.]+)\/[\d.]+\/[\d.]+\s+ms/.exec(output);
  const value = Number(match?.[1]);
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

export async function sampleLink(address: string, signal: AbortSignal): Promise<LinkMeasurement> {
  if (!isIP(address)) return { rttStatus: 'unknown' };
  const options = { timeout: 1900, maxBuffer: 16 * 1024, signal, env: { PATH: '/usr/sbin:/usr/bin:/sbin:/bin', LC_ALL: 'C' } };
  const [ping, speed] = await Promise.allSettled([
    exec('ping', ['-n', '-c', '1', '-W', '1', address], options),
    (async () => {
      const { stdout } = await exec('ip', ['-j', 'route', 'get', address], options);
      const dev: unknown = JSON.parse(stdout)?.[0]?.dev;
      if (typeof dev !== 'string' || !/^[a-zA-Z0-9_.:@-]{1,64}$/.test(dev) || dev === '..' || dev === '.') return;
      const value = Number((await readFile(`/sys/class/net/${dev}/speed`, 'utf8')).trim());
      return Number.isFinite(value) && value > 0 ? value : undefined;
    })()
  ]);
  signal.throwIfAborted();
  const rttMs = ping.status === 'fulfilled' ? parsePing(ping.value.stdout) : undefined;
  const speedMbps = speed.status === 'fulfilled' ? speed.value : undefined;
  const time = new Date().toISOString();
  // iputils exit 1 means that no replies arrived. Other failures, such as a
  // missing ping binary or denied ICMP, do not establish link reachability.
  const rttStatus = rttMs !== undefined ? 'online' : ping.status === 'rejected' && ping.reason?.code === 1 ? 'offline' : 'unknown';
  return { rttStatus, ...(rttMs !== undefined && { rttMs, rttObservedAt: time }), ...(speedMbps !== undefined && { speedMbps, speedObservedAt: time }) };
}
