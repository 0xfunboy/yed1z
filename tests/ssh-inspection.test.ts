import assert from 'node:assert/strict';
import test from 'node:test';
import { SshInspector } from '../src/ssh-inspection.ts';
import type { ExecutionTarget } from '../src/execution/types.ts';

const target: ExecutionTarget = { id:'server-a', nodeId:'node-a', kind:'ssh', workspaceRoot:'/projects', commands:[] };
test('SSH checks coalesce per target, require a telemetry response, and expose bounded diagnostics', async () => {
    let calls = 0;
    const inspector = new SshInspector(async req => {
        calls++;
        assert.deepEqual(req.operation, {kind:'telemetry'});
        assert.equal(req.workspace, undefined);
        assert.equal(await req.approve({kind:'command',title:'',detail:'',targetId:target.id,workspace:'.',digest:''}), false);
        await new Promise(resolve => setImmediate(resolve));
        if (calls === 2) throw new Error('Host key verification failed. Private user /tmp/fixture.');
        return {ok:true,output:'private node data',data: calls === 1 ? {schema:'yed1z.telemetry.v1',observedAt:new Date().toISOString()} : {},evidence:[]};
    });
    const signal = new AbortController().signal;
    const [a,b] = await Promise.all([inspector.inspect(target,signal),inspector.inspect(target,signal)]);
    assert.equal(calls,1); assert.deepEqual(a,b); assert.equal(a.issue, undefined);
    const failed = await inspector.inspect(target,signal);
    assert.equal(failed.issue,'host-key'); assert.doesNotMatch(JSON.stringify(failed),/private/i);
    assert.equal(inspector.last(target.id), failed);
    assert.equal((await inspector.inspect(target,signal)).issue,'runner');
});
