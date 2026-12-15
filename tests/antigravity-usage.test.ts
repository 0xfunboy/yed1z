import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { antigravityUsageResult, checkAntigravityUsage } from '../src/adapters/antigravity-usage.ts';
import { AntigravitySandboxUnavailable, withAntigravityText } from '../src/adapters/antigravity-text.ts';
import { Catalog } from '../src/catalog.ts';
import { defaultConfig } from '../src/config.ts';
import { Scheduler } from '../src/scheduler.ts';
import { Store } from '../src/store.ts';
import type { Account } from '../src/contracts.ts';

const bucket = (id: string, window: string, remaining_fraction: number, reset_time: string) => ({ id, window, remaining_fraction, reset_time });
const sample = (buckets: unknown[], status = 'SUCCESS') => JSON.stringify({ status, command: { name: 'usage', data: { groups: [{ buckets }] } } });

test('Antigravity exposes Google profile lookup only to isolated usage and classifies CLI failures privately', async t => {
    const root = await mkdtemp(path.join(tmpdir(), 'yed1z-agy-usage-'));
    t.after(() => rm(root,{recursive:true,force:true}));
    const dir = path.join(root,'gemini/antigravity-cli');
    await mkdir(dir,{recursive:true,mode:0o700});
    await writeFile(path.join(dir,'antigravity-oauth-token'),'fixture',{mode:0o600});
    const cli = path.join(root,'agy');
    const connection = {id:'fixture',kind:'antigravity' as const,label:'Fixture',command:cli,isolatedProfilePath:root};
    const script = `#!/runtime/node
const args=require('node:process').argv.slice(2);
if(args.includes('--help')) { console.log('  --agent   Agent');process.exit(0); }
if(args[0]==='agents') { console.log('yed1z-web');process.exit(0); }
require('node:assert/strict').deepEqual(args,['usage','--json']);
require('node:assert/strict').equal(JSON.parse(require('node:fs').readFileSync('/home/agent/.gemini/antigravity-cli/settings.json','utf8')).useG1Credits,false);
`;
    const data = sample([bucket('gemini-5h','5h',0.68,'1970-01-01T00:00:00Z')]);
    await writeFile(cli,script+'console.log('+JSON.stringify(data)+');',{mode:0o700});
    const signal=AbortSignal.timeout(20_000);
    try {
        for(const action of ['usage','chat','web'] as const) {
            await withAntigravityText(connection,signal,async launch=>{
                const hosts=launch.args[launch.args.lastIndexOf('-e')+2].split(',');
                assert.equal(hosts.includes('www.googleapis.com'),action==='usage');
                assert(!hosts.includes('play.googleapis.com'));
                assert(hosts.includes('daily-cloudcode-pa.googleapis.com'));
            },action);
        }
        const check=await checkAntigravityUsage(connection,signal);
        assert.equal(check.state,'quota-observed');
        assert.equal(check.quota.buckets?.[0].windows[0].remainingPercent,68);
        for(const [message,reason] of [
            ['Error: Please sign in to view account usage.','sign-in-required'],
            ['unknown command "usage"','unsupported'],
            ['unexpected EOF','unavailable'],
            ['','invalid-response'],
        ]) {
            await writeFile(cli,script+'console.error('+JSON.stringify(message+' PRIVATE')+');process.exit('+(message?1:0)+');');
            assert.deepEqual(await checkAntigravityUsage(connection,signal),{state:'unknown',reason});
        }
    } catch (error) {
        if (!(error instanceof AntigravitySandboxUnavailable)) throw error;
        t.skip('Host lacks isolated Antigravity sandbox: '+error.prerequisite);
    }
});

test('Antigravity quota uses the official zero-turn CLI envelope and keeps provider buckets separate', () => {
    const reset = '2026-12-08T20:01:00Z';
    const parsed = antigravityUsageResult(true, sample([
        bucket('gemini-5h', '5h', 0, reset),
        bucket('gemini-weekly', 'weekly', 0.25, reset),
        bucket('3p-5h', '5h', 1, '1970-01-01T00:00:00Z'),
        bucket('3p-weekly', 'weekly', 0.5, reset),
        bucket('unknown-5h', '5h', 0, reset),
    ]), '');
    assert.equal(parsed.state, 'quota-observed');
    assert.equal(parsed.quota.state, 'known');
    assert.equal(parsed.quota.source, 'official-runtime');
    assert.deepEqual(parsed.quota.buckets, [
        { id: 'antigravity-gemini', label: 'Gemini', windows: [
            { name: '5h', windowMinutes: 300, usedPercent: 100, remainingPercent: 0, resetsAt: Date.parse(reset) / 1000 },
            { name: 'weekly', windowMinutes: 10080, usedPercent: 75, remainingPercent: 25, resetsAt: Date.parse(reset) / 1000 },
        ]},
        { id: 'antigravity-third-party', label: 'Claude / GPT', windows: [
            { name: '5h', windowMinutes: 300, usedPercent: 0, remainingPercent: 100 },
            { name: 'weekly', windowMinutes: 10080, usedPercent: 50, remainingPercent: 50, resetsAt: Date.parse(reset) / 1000 },
        ]},
    ]);
});

test('Antigravity quota ignores unsupported, contradictory and malformed observations', () => {
    const reset = '2026-12-08T20:01:00Z';
    assert.deepEqual(antigravityUsageResult(true, sample([
        bucket('gemini-5h', '5h', 1, reset), bucket('gemini-5h', '5h', 0, reset),
        bucket('gemini-weekly', 'weekly', -0.5, reset), bucket('3p-5h', 'weekly', 1, reset),
        { ...bucket('3p-weekly', 'weekly', 0, reset), remaining_fraction: '0' },
    ]), ''), { state: 'unknown' });
    assert.deepEqual(antigravityUsageResult(true, sample([bucket('3p-5h', '5h', 1, reset)], 'ERROR'), ''), { state: 'unknown' });
});

test('Antigravity quota exhaustion stays within the model group and background retries are bounded', async t => {
    const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-antigravity-quota-'));
    const store = new Store(directory);
    t.after(async () => { store.close(); await rm(directory, { recursive: true, force: true }); });
    const owner = store.createUser('Owner', 'operator').user;
    const config = defaultConfig();
    config.isolatedAntigravityText = true;
    config.providers = [{ id: 'antigravity', label: 'Antigravity', kind: 'antigravity', command: path.join(directory, 'missing', 'agy'), enabled: true, nodeIds: [], resourceGroupIds: [] }];
    const catalog = new Catalog(store, config, new Scheduler(config.resourceGroups));
    catalog.seed(owner);
    const account = store.all<Account>('account')[0];
    const observed = antigravityUsageResult(true, sample([
        bucket('gemini-5h', '5h', 0, new Date(Date.now() + 500_000).toISOString()),
        bucket('3p-5h', '5h', 1, '1970-01-01T00:00:00Z'),
    ]), '');
    assert.equal(observed.state, 'quota-observed');
    store.put('account', { ...account, catalogAttemptedAt: observed.quota.observedAt });
    catalog.quota(account, observed.quota);
    const saved = store.require<Account>('account', account.id);
    assert.equal(saved.status, 'ready');
    assert.equal(saved.quota?.cooldownUntil, undefined);
    assert.equal(saved.quota?.windows?.length, 2);
    const usage = t.mock.method(catalog, 'observeAntigravityUsage');
    const discover = t.mock.method(catalog, 'discover');
    for (let n = 0; n < 2; n++) assert.equal(await catalog.refreshDueAccount(AbortSignal.timeout(1000)), undefined);
    assert.equal(usage.mock.callCount(), 1);
    assert.equal(discover.mock.callCount(), 0);
    assert.deepEqual(store.require<Account>('account', account.id).quota, saved.quota);
});
