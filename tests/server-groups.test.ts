import assert from 'node:assert/strict';
import test from 'node:test';
import type { WorkbenchServer } from '../src/workbench-types.ts';
import { activeRegistrationChoices, groupRegisteredServers, groupServerChoices, serverNames } from '../src/shared/server-groups.ts';

function server(id: string, label: string, fields: Partial<WorkbenchServer> = {}): WorkbenchServer {
  return {
    id, label, kind: 'ssh', source: 'manual', state: 'configured', version: 1, memberIds: [],
    canManage: false, canBrowse: true, canBind: true, diagnostics: [], ...fields,
  };
}

test('editor executor labels distinguish registered servers, previous editors and missing bindings', () => {
  const projectId = 'prj_previous', device = 'a'.repeat(64), path = '/home/ada/code';
  const spec = {capturedAt:'2026-01-01',targetId:'editor:' + projectId,routes:{primary:'chat'},verifyRecipeIds:[],
    editorWorkspace:{path,machineIdentity:'machine-sha256:' + device,directoryIdentity:'directory',windowRoot:true as const}};
  const run = {projectId,spec};
  const names = serverNames({
    registeredServers:[server('remote','Server-Dev-RPC',{targetId:'ssh-dev'})],
    projects:[{id:projectId,editorFolder:{path,host:'OTHER-EDITOR'}}],editorArchiveDevices:{[projectId]:device},
  }, 'it');
  assert.equal(names.runTarget(run),'OTHER-EDITOR');
  assert.equal(names.runTarget(run,'ssh-dev'),'Server-Dev-RPC');
  assert.equal(names.runTarget(run,'editor:prj_other'),'VS Code');
  assert.equal(names.runTarget(undefined,spec.targetId),'VS Code');
  assert.equal(serverNames({},'it').runTarget(run),'VS Code');
  assert.equal(names.runTarget({...run,spec:{...spec,targetId:undefined}}),'OTHER-EDITOR');
});

test('one physical machine keeps its current and historical registration IDs and their individual permissions', () => {
  const legacy = server('legacy', 'Different historical label', { machineKey: 'machine:x', rootPath: '/work' });
  const home = server('home', 'Server 10', {
    machineKey: 'machine:x', rootPath: '/home', defaultPath: '/home/dev', canBind: false,
    observation: {
      schema: 'yed1z.workspace.v1', targetId: 'target', machineIdentity: 'machine:x', hostname: 'server10',
      rootPath: '/home', path: '/home/dev', relativePath: 'dev', homePath: '/home/dev', checkedAt: '', directoryIdentity: 'dir',
    },
  });
  const archived = server('retired', 'Old name', { machineKey: 'machine:x', state: 'archived' });
  const second = server('two', 'server 2', { machineKey: 'machine:y' });
  const records = [legacy, archived, home, second];
  for (const language of ['it', 'en']) {
    for (const order of [records, records.toReversed()]) {
      const groups = groupRegisteredServers(order, language);
      assert.deepEqual(groups.map(group => group.label), ['server 2', 'Server 10']);
      assert.deepEqual(groupServerChoices(activeRegistrationChoices(order), language).map(group => group.label), ['server 2', 'Server 10']);
      assert.deepEqual(groups[1].roots.map(root => root.id), ['home', 'legacy']);
      assert.equal(groups[1].roots[0], home);
      assert.equal(groups[1].preferred, legacy);
      assert.equal(groups[1].roots[0].canBind, false);
    }
  }
  assert.deepEqual(records.map(record => record.id), ['legacy', 'retired', 'home', 'two']);
});

test('a restricted or unbrowsable alias cannot supply permissions to a sibling registration', () => {
  const restricted = server('restricted', 'Dev', { machineKey: 'host', rootAccess: 'restricted', rootPath: '/private' });
  const readOnly = server('read', 'Dev', { machineKey: 'host', defaultPath: '/shared', canBind: false });
  const pending = server('pending', 'Dev', { machineKey: 'host', state: 'pending', canBind: false, canBrowse: false, canManage: true });
  assert.equal(activeRegistrationChoices([restricted])[0].path, undefined);
  assert.equal(groupRegisteredServers([pending, restricted, readOnly], 'it')[0].preferred, readOnly);
  assert.equal(groupRegisteredServers([pending, restricted], 'it')[0].preferred, restricted);
  assert.equal(groupRegisteredServers([pending], 'it')[0].preferred, pending);
});

test('equal registered names are disambiguated uniformly without merging machines', () => {
  const records = [
    server('b', 'Dev', { sshAlias: 'shared-alias' }),
    server('a', 'Dev', { sshAlias: 'shared-alias' }),
    server('c', 'Dev', { hostname: 'unique-host' }),
  ];
  const registry = groupRegisteredServers(records, 'en');
  assert.deepEqual(registry.map(group => group.label), ['Dev · a', 'Dev · b', 'Dev · unique-host']);
  assert.equal(new Set(registry.map(group => group.key)).size, 3);
  assert.deepEqual(groupServerChoices(activeRegistrationChoices(records), 'en').map(group => [group.key, group.label]), [
    ['registration:a', 'Dev · a'], ['registration:b', 'Dev · b'], ['registration:c', 'Dev · unique-host'],
  ]);
});

test('node and runner labels follow the Home registration without guessing from hostnames', () => {
  const primary = server('home', 'Server-Prod-GPU', { targetId:'primary', machineKey:'gpu', defaultPath:'/home/dev' });
  const alternate = server('legacy', 'Old storage label', { targetId:'legacy', machineKey:'gpu', defaultPath:'/home/dev/old' });
  const other = server('other', 'Dev', { targetId:'other', machineKey:'dev' });
  const nodes = [{ id:'node', label:'Old display label' }];
  const targets = ['primary','legacy','other'].map(id => ({id,nodeId:'node'}));
  const names = serverNames({registeredServers:[alternate,primary],targets,nodes}, 'it');
  assert.equal(names.registration('legacy'), 'Server-Prod-GPU');
  assert.equal(names.target('legacy'), 'Server-Prod-GPU');
  assert.equal(names.node('node'), 'Server-Prod-GPU');
  assert.equal(names.target('other'), undefined);
  assert.equal(serverNames({registeredServers:[primary,other],targets,nodes}, 'it').node('node'),'Old display label');
});

test('Home includes the trusted local device as a separate choice and prefers the shortest authorized root for a tie', () => {
  const records = [
    server('long', 'Alpha', { machineKey: 'remote', rootPath: '/some/path' }),
    server('short-b', 'Alpha', { machineKey: 'remote', rootPath: '/one' }),
    server('short-a', 'Alpha', { machineKey: 'remote', rootPath: '/two' }),
  ];
  const desktop = { id: 'desktop', label: 'Questo PC', machineKey: 'device:desktop', home: true, canBrowse: true, canBind: false };
  const groups = groupServerChoices([desktop, ...activeRegistrationChoices(records)], 'it');
  assert.deepEqual(groups.map(group => group.key), ['remote', 'device:desktop']);
  assert.equal(groups[0].preferred.id, 'short-a');
  assert.equal(groups[1].preferred, desktop);
  assert.deepEqual(groupRegisteredServers(records, 'it').map(group => group.preferred.id), ['short-a']);
});
