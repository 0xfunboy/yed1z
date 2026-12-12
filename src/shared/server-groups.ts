import type { WorkbenchServer } from '../workbench-types.ts';

const serverNameOptions = { numeric: true, sensitivity: 'base' } as const;
const serverNameCollators = {
  it: new Intl.Collator('it', serverNameOptions),
  en: new Intl.Collator('en', serverNameOptions),
};

/** Sort displayed names without changing the order used to choose a registration or root. */
export function serversByName<T extends { label: string }>(items: readonly T[], language: string): T[] {
  const { compare } = serverNameCollators[language === 'en' ? 'en' : 'it'];
  return items.toSorted((a, b) => compare(a.label, b.label));
}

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

export function groupServerChoices<T extends ServerRootChoice>(choices: readonly T[], language: string) {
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
  return groupServerChoices(activeRegistrationChoices(registrations), language).map(group => ({
    key: group.key, label: group.label, roots: group.roots.map(root => root.registration), preferred: group.preferred.registration,
  }));
}

interface ServerNameData {
  registeredServers?: readonly WorkbenchServer[];
  nodeDisplayNames?: Readonly<Record<string, string>>;
  targets?: readonly { id: string; nodeId: string }[];
  nodes?: readonly { id: string; label: string }[];
}

/** Use registration and target identities for labels. When a node represents
 * multiple machine groups, its own name is the only unambiguous node label. */
export function serverNames(data: ServerNameData, language: string) {
  type Group = ReturnType<typeof groupRegisteredServers>[number];
  const groups = groupRegisteredServers(data.registeredServers ?? [], language);
  const byRegistration = new Map<string, string>();
  const byTarget = new Map<string, Group | null>();
  const byNode = new Map<string, Group | null>();
  const nodeLabels = new Map(data.nodes?.map(node => [node.id, node.label]));
  const track = (index: Map<string, Group | null>, id: string, group: Group | null) => {
    if (!index.has(id)) index.set(id, group);
    else if (index.get(id) !== group) index.set(id, null);
  };
  for (const group of groups) {
    for (const root of group.roots) {
      byRegistration.set(root.id, group.label);
      if (root.targetId) track(byTarget, root.targetId, group);
    }
  }
  for (const target of data.targets ?? []) {
    const group = byTarget.get(target.id);
    if (group !== undefined) track(byNode, target.nodeId, group);
  }
  const registeredNode = (id: string) => byNode.get(id)?.label ??
    (data.nodeDisplayNames && Object.hasOwn(data.nodeDisplayNames,id) ? data.nodeDisplayNames[id] : undefined);
  return {
    registration: (id: string) => byRegistration.get(id),
    target: (id: string) => byTarget.get(id)?.label,
    registeredNode,
    node: (id: string) => registeredNode(id) ?? nodeLabels.get(id),
  };
}
