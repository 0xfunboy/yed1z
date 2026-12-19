import type { Bootstrap, Conversation, Project } from '../../src/contracts.ts';
import type { WorkbenchServer } from '../../src/workbench-types.ts';
import type { HostContext } from '../api.ts';

/** "local" means local to the coordinator. Only a verified machine can connect
 * that registration (or an SSH alias) to the current editor window. */
export function editorOwnsServer(host: HostContext | undefined, data: Bootstrap, server: WorkbenchServer,
  project?: Project, scope?: Conversation['serverScope']): boolean {
  const identity = host?.editorMachineIdentity;
  if (!host?.trusted || !host.workspaceHost || host.remoteName && host.remoteName !== 'ssh-remote' ||
      !identity || !/^machine-sha256:[a-f0-9]{64}$/u.test(identity)) return false;
  if (!server.canBrowse || !server.targetId || server.state === 'archived' ||
      server.state === 'pending' || server.state === 'unavailable') return false;
  if (scope && (scope.serverId !== server.id || scope.targetId !== server.targetId)) return false;
  if (project?.serverId && project.serverId !== server.id || project?.targetId && project.targetId !== server.targetId) return false;
  const observed = server.observation;
  if (observed && observed.targetId !== server.targetId) return false;
  const coordinator = server.kind === 'local' ? data.coordinatorMachineIdentity : undefined;
  const directory = project?.targetId === server.targetId ? project.serverDirectory : undefined;
  const proofs = [coordinator, observed?.machineIdentity, directory?.machineIdentity, scope?.machineIdentity];
  return proofs.includes(identity) && proofs.every(proof => proof === undefined || proof === identity);
}
