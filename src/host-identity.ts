import { hostname, networkInterfaces } from 'node:os';

export interface LocalHostIdentity { names: Set<string>; interfacesObserved: boolean; }

export function normalizeHost(value: string): string {
    return value.toLowerCase().split('@').at(-1)!.replace(/^\[(.*)\]$/u, '$1');
}

/** Interface enumeration may be denied by a container. Its failure is missing
 * evidence, not a reason to crash unrelated local workspace/Git operations. */
export function localHostIdentity(probe = networkInterfaces): LocalHostIdentity {
    const name = hostname().toLowerCase();
    const names = new Set(['localhost', '127.0.0.1', '::1', name, name.split('.')[0]]);
    try {
        for (const entries of Object.values(probe())) for (const entry of entries ?? []) names.add(normalizeHost(entry.address));
        return { names, interfacesObserved: true };
    } catch {
        return { names, interfacesObserved: false };
    }
}

export function isKnownLocalHost(identity: LocalHostIdentity, host: string): boolean {
    const normalized = normalizeHost(host);
    return identity.names.has(normalized) || /^127\./u.test(normalized);
}
