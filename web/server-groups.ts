import type { WorkbenchServer } from '../src/workbench-types.ts';
import { serversByName } from './language.ts';

export interface ServerRootChoice {
  id: string;
  label: string;
  machineKey: string;
  endpoint?: string;
  path?: string;
  home: boolean;
  canBrowse: boolean;
  canBind: boolean;
  rootRestricted?: boolean;
}

export function activeRegistrationChoices(registrations: readonly WorkbenchServer[]) {
  return registrations.filter(server => server.state !== 'archived').map(registration => {
    const path = registration.defaultPath ?? registration.rootPath;
    const rootRestricted = registration.rootAccess === 'restricted';
    return {
      id: registration.id, label: registration.label, machineKey: registration.machineKey ?? 'registration:' + registration.id,
      endpoint: registration.sshAlias ?? registration.hostname, path: rootRestricted ? undefined : path,
      home: !!registration.observation?.homePath && registration.observation.homePath === path,
      canBrowse: registration.canBrowse, canBind: registration.canBind, rootRestricted, registration,
    };
  });
}

export function groupServerChoices<T extends ServerRootChoice>(choices: readonly T[], language: string, disambiguateNames = true) {
  const grouped = new Map<string, T[]>();
  for (const root of choices) {
    const roots = grouped.get(root.machineKey);
    if (roots) roots.push(root);
    else grouped.set(root.machineKey, [root]);
  }
  const machines = [...grouped].map(([key, roots]) => {
    roots.sort((a, b) => Number(b.home) - Number(a.home)
      || (a.path?.length ?? Infinity) - (b.path?.length ?? Infinity) || a.id.localeCompare(b.id));
    const first = roots[0]!;
    const preferred = roots.find(root => root.canBind && !root.rootRestricted)
      ?? roots.find(root => root.canBrowse && !root.rootRestricted)
      ?? roots.find(root => root.canBrowse) ?? first;
    return { key, label: first.label, roots, preferred };
  });
  if (!disambiguateNames) return serversByName(machines, language);
  const named = machines.map(machine => {
    const sameName = machines.filter(other => other !== machine && other.label === machine.label);
    if (!sameName.length) return machine;
    const first = machine.roots[0]!;
    const distinctEndpoint = first.endpoint && !sameName.some(other => other.roots[0]!.endpoint === first.endpoint);
    return { ...machine, label: machine.label + ' · ' + (distinctEndpoint ? first.endpoint : first.id) };
  });
  return serversByName(named, language);
}

/** Machine keys identify display groups. Actions always target an individual registration. */
export function groupRegisteredServers(registrations: readonly WorkbenchServer[], language: string) {
  return groupServerChoices(activeRegistrationChoices(registrations), language, false).map(group => ({
    key: group.key, label: group.label, roots: group.roots.map(root => root.registration), preferred: group.preferred.registration,
  }));
}
