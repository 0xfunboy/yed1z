import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultConsultationPolicy } from '../src/shared/consultation-policy.ts';
import { FixtureApi, setup } from './fixtures/control-room.ts';

for (const native of [true,false]) {
    test((native ? 'VS Code' : 'web')+' exposes consultation policy and per-turn budgets in chat settings',async t=>{
        const api = new FixtureApi();
        api.native = native;
        const {click, root, flush, setLanguage}=await setup(t,api);
        if (native) setLanguage('en');
        click('#chat-options');
        click('#chat-consultation');
        const dialog=root.querySelector('dialog[open]')!;
        assert.match(dialog.textContent!,native ? /Model consultations/ : /Consultazione di altri modelli/);
        const policy=dialog.querySelector<HTMLSelectElement>('select')!;
        const [calls,tokens]=dialog.querySelectorAll<HTMLInputElement>('input[type=number]');
        assert.equal(policy.value,'ask');
        assert.equal(calls.value,'10');
        assert.equal(tokens.value,'100000');
        policy.value='local-only'; calls.value='4'; tokens.value='8192';
        click('dialog[open] button[type=submit]');
        await flush();
        assert.deepEqual(api.calls.find(c=>c.method==='PATCH' && c.path.endsWith('/consultation')),{
            method:'PATCH',path:'/api/projects/p1/consultation',
            body:{expected:defaultConsultationPolicy,policy:{dataPolicy:'local-only',maxCalls:4,maxTokens:8192}}
        });
    });
}

test('other team members can inspect the policy but cannot enable unprompted cloud use',async t=>{
    const api=new FixtureApi();
    api.state.projects[0].ownerId='someone-else';
    api.state.projects[0].memberIds=[api.state.user.id];
    api.state.projects[0].consultation={...defaultConsultationPolicy,dataPolicy:'local-only'};
    const {root,click}=await setup(t,api);
    click('#chat-options');
    click('#chat-consultation');
    assert.equal(root.querySelector<HTMLSelectElement>('dialog[open] select:disabled')?.value,'local-only');
    assert.equal(root.querySelector('dialog[open] button[type=submit]'),null);
});
