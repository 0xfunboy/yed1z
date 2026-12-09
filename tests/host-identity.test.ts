import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { syncBuiltinESMExports } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { localHostIdentity, isKnownLocalHost } from '../src/host-identity.ts';
import { assertWorkspaceCompatibility } from '../src/project-workspaces.ts';
import { defaultConfig } from '../src/config.ts';
import { Store } from '../src/store.ts';
import type { Project } from '../src/contracts.ts';

test('missing interface observations preserve known identity and never prove an arbitrary address remote', () => {
    const identity = localHostIdentity(() => { throw new Error('interface enumeration denied'); });
    assert.equal(identity.interfacesObserved, false);
    assert.equal(isKnownLocalHost(identity, 'service@[::1]'), true);
    assert.equal(isKnownLocalHost(identity, 'service@127.0.0.2'), true);
    assert.equal(isKnownLocalHost(identity, '192.0.2.10'), false);
});

test('workspace claims survive denied interface enumeration; uncertain SSH aliases require explicit physical identity', async t => {
    const mocked = t.mock.method(os, 'networkInterfaces', () => { throw new Error('interface enumeration denied'); });
    syncBuiltinESMExports();
    t.after(() => { mocked.mock.restore(); syncBuiltinESMExports(); });
    const root = await mkdtemp(path.join(os.tmpdir(), 'yed1z-host-identity-'));
    const store = new Store(path.join(root, 'state'));
    t.after(async () => { store.close(); await rm(root, {recursive:true,force:true}); });
    const config = defaultConfig();
    config.nodes = []; config.targets = [{id:'local',nodeId:'here',kind:'local',workspaceRoot:root,commands:[]}];
    const project: Project = {id:'one',ownerId:'user',memberIds:[],name:'RC1',description:'',targetId:'local',workspace:'one',routes:{},verifyRecipeIds:[],createdAt:'2026',updatedAt:'2026'};
    store.put('project', project);
    await assertWorkspaceCompatibility(store,config,{...project,id:'two',workspace:'two'});
    config.targets.push({id:'unknown-alias',nodeId:'other',kind:'ssh',sshHost:'192.0.2.10',workspaceRoot:root,commands:[]});
    await assert.rejects(assertWorkspaceCompatibility(store,config,{...project,id:'two',workspace:'two'}), {code:'TOPOLOGY_UNVERIFIED'});
    config.targets[1].resourceMachineId = 'node:remote';
    await assertWorkspaceCompatibility(store,config,{...project,id:'two',workspace:'two'});
    config.targets[1].sshHost = 'service@[::1]';
    await assert.rejects(assertWorkspaceCompatibility(store,config,{...project,id:'two',targetId:'unknown-alias',workspace:'one/sub'}), {code:'WORKSPACE_OVERLAP'});
});
