import fs from 'node:fs';
import { infrastructureAgreement } from './infrastructure.ts';
import type { ExecutionTarget } from './types.ts';
import type { InfrastructureTool } from './infrastructure-policy.ts';

const prerequisites = {
    ps_missing: '/usr/bin/ps',
    docker_cli_missing: '/usr/bin/docker',
    docker_socket_missing: '/var/run/docker.sock',
    systemctl_missing: '/usr/bin/systemctl',
    journalctl_missing: '/usr/bin/journalctl'
} as const;
type Missing = keyof typeof prerequisites;
const required: Partial<Record<InfrastructureTool, Missing[]>> = {
    process_list: ['ps_missing'],
    container_status: ['docker_cli_missing', 'docker_socket_missing'],
    service_status: ['systemctl_missing'],
    service_restart: ['systemctl_missing'],
    service_logs: ['journalctl_missing']
};

/** A prerequisite check runs no commands, opens no sockets and reads no service data.
 * EACCES, transient errors and permission to execute are not proof of absence. */
export function missingPrerequisites(): Missing[] {
    return (Object.keys(prerequisites) as Missing[]).filter(key => {
        try {
            return !fs.statSync(prerequisites[key], {throwIfNoEntry:false});
        } catch { return false; }
    });
}

type Snapshot = {machine:string; binding:string; missing:Missing[]; expires:number};
const observations = new WeakMap<ExecutionTarget, Snapshot>();
function binding(target:ExecutionTarget):string {
    return JSON.stringify([infrastructureAgreement(target), target.sshHost, target.sshPort, target.remoteConfig,
        target.remoteNode, target.remoteRunner, target.runnerGeneration, target.resourceMachineId]);
}

/** A private side channel on the existing SSH attestation. Never attach these facts
 * to a public ServerAttestation or persist them in a server registration. */
export function rememberPrerequisites(target:ExecutionTarget, machine:unknown, missing:unknown):void {
    observations.delete(target);
    if (!target.infrastructure || target.kind !== 'ssh' || typeof machine !== 'string' || !machine ||
        !Array.isArray(missing) || missing.length > Object.keys(prerequisites).length ||
        !missing.every(key=>typeof key==='string' && Object.hasOwn(prerequisites,key))) return;
    observations.set(target,{machine,binding:binding(target),missing:[...missing],expires:Date.now()+60_000});
}

/** These observations can suppress offers only. An unknown prerequisite leaves
 * normal runner checks in force, including for previous protocol-2 runners. */
export function unavailableInfrastructure(target:ExecutionTarget, machine:string, offered:InfrastructureTool[]) {
    const snapshot = observations.get(target);
    const missing = target.kind==='local' ? missingPrerequisites()
        : snapshot && snapshot.machine === machine && snapshot.expires > Date.now() &&
          snapshot.binding === binding(target) ? snapshot.missing : [];
    return offered.flatMap(name => {
        const reason = required[name]?.find(key=>missing.includes(key));
        return reason ? [{name,reason}] : [];
    });
}
