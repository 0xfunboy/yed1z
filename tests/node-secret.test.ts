import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chmod, link, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nodeSecret } from '../src/node-secret.ts';
import { engineObservationHeaders, ensureHttpEngine, nodeEngineSpec } from '../src/adapters/lifecycle.ts';

const credential = 'model-fixture-secret-for-private-loopback';
async function fixture(t: test.TestContext) {
    const root = await mkdtemp(join(tmpdir(), 'yed1z-node-secret-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const file = join(root, 'api.key');
    await writeFile(file, '  # Primary\n\n' + credential + '\n', { mode: 0o600 });
    return { file, root };
}

test('engine key must be a bounded private regular file and errors do not disclose the path or contents', async t => {
    const { file, root } = await fixture(t);
    const reject = (name: string) => assert.throws(() => nodeSecret(name), { message: 'Credenziale privata del motore non disponibile.' });
    assert.equal(nodeSecret(file), credential);
    reject('api.key');
    reject(root);
    reject(join(root, 'missing'));
    await symlink(file, join(root, 'link'));
    reject(join(root, 'link'));
    await symlink(root, join(root, 'dir'));
    reject(join(root, 'dir', 'api.key'));
    await chmod(file, 0o640);
    reject(file);
    await chmod(file, 0o600);
    for (const invalid of ['', '# ' + credential, 'too-short', credential + ' space', credential + '\0', credential + '\n' + '#'.repeat(4096)]) {
        await writeFile(file, invalid);
        reject(file);
    }
    await writeFile(file, credential);
    await link(file, join(root, 'hardlink'));
    reject(file);
});

test('only a configured bridge can use a model key file and a rotated key never reaches the switch endpoint', async t => {
    const { file } = await fixture(t);
    const seen: [string, string | undefined][] = [];
    let active = false;
    const server = createServer(async (req, res) => {
        seen.push([req.url!, req.headers.authorization]);
        res.setHeader('content-type', 'application/json');
        if (req.url === '/switch') {
            active = true;
            await writeFile(file, credential + '-rotated');
            res.end('{"ok":true}');
        } else res.end(JSON.stringify({data: active ? [{id:'m'}] : []}));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => { server.closeAllConnections(); server.close(); });
    const address = server.address();
    assert(address && typeof address !== 'string');
    const base = 'http://127.0.0.1:' + address.port;
    const spec = { modelsUrl: base + '/v1/models', expectedModel: 'm', switchUrl: base + '/switch',
        switchSecret: 'switch-only', modelsSecretFile: file, timeoutMs: 2000, pollMs: 25 };
    const signal = AbortSignal.timeout(3000);
    await assert.rejects(ensureHttpEngine(JSON.parse(JSON.stringify(nodeEngineSpec(spec))), signal), /local node/);
    assert.throws(() => engineObservationHeaders(nodeEngineSpec({...spec, modelsSecretEnv: 'FOO'})), /local node/);
    assert.throws(() => engineObservationHeaders(nodeEngineSpec({...spec, modelsUrl:'http://192.0.2.1:8080/v1/models'})), /local node/);
    await assert.rejects(ensureHttpEngine(nodeEngineSpec({...spec, modelsSecretFile: file + '-missing'}), signal), /Credenziale privata/);
    assert.deepEqual(seen, []);
    await ensureHttpEngine(nodeEngineSpec(spec), signal);
    assert.deepEqual(seen, [
        ['/v1/models', 'Bearer ' + credential],
        ['/switch', 'Bearer switch-only'],
        ['/v1/models', 'Bearer ' + credential + '-rotated']
    ]);
});
