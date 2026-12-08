import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { createServer } from 'node:net';
import { AntigravitySandboxUnavailable, assertAntigravityTextSandbox, withAntigravityText } from '../src/adapters/antigravity-text.ts';

// Exercise the same launcher used by the official CLI, without credentials or a provider call.
test('Antigravity text namespace hides the project, protects the working directory and isolates host loopback', async t => {
    try { await assertAntigravityTextSandbox(new AbortController().signal); }
    catch (error) {
        if (!(error instanceof AntigravitySandboxUnavailable)) throw error;
        t.skip('Sandbox prerequisite unavailable in this host: ' + error.prerequisite + '. The namespace isolation gate is NOT executed; no unisolated fallback.');
        return;
    }
    const temp = await mkdtemp(path.join(tmpdir(), 'yed1z-text-case-'));
    t.after(() => rm(temp, {recursive:true, force:true}));
    const profile = path.join(temp, 'profile');
    await mkdir(path.join(profile, 'gemini/antigravity-cli'), {recursive:true});
    const token = path.join(profile, 'gemini/antigravity-cli/antigravity-oauth-token');
    await writeFile(token, 'fixture', {mode:0o600});
    const marker = path.join(temp, 'project.txt'); await writeFile(marker, 'intact');
    const cli = path.join(temp, 'agy'); await symlink(process.execPath, cli);
    const host = createServer(socket => socket.end()); await new Promise<void>(resolve => host.listen(0, '127.0.0.1', resolve));
    t.after(() => host.close());
    const address = host.address(); assert.ok(address && typeof address !== 'string');
    const connection = {kind:'antigravity' as const,id:'test',label:'test',command:cli,isolatedProfilePath:profile,includedUsageOnly:true};
    let workspace = '';
    try { await withAntigravityText(connection, new AbortController().signal, async launch => {
        workspace = launch.cwd;
        const script = `const fs = require('fs'); const {connect} = require('net');
            if (fs.existsSync(process.argv[1])) process.exit(1);
            try { fs.writeFileSync('probe', 'test'); process.exit(2); } catch(e) { if(e.code !== 'EROFS') throw e; }
            const settings = '/home/agent/.gemini/antigravity-cli/settings.json';
            if (JSON.parse(fs.readFileSync(settings, 'utf8')).useG1Credits !== false) process.exit(4);
            try { fs.writeFileSync(settings, '{"useG1Credits":true}'); process.exit(5); } catch(e) { if(e.code !== 'EROFS') throw e; }
            const socket = connect(Number(process.argv[2]), '127.0.0.1');
            socket.once('connect', () => process.exit(3)); socket.once('error', error => { if(error.code !== 'ECONNREFUSED') throw error; });`;
        await promisify(execFile)(launch.command, [...launch.args.slice(0,launch.args.indexOf('--')+1), '/runtime/node', '-e',script,marker,String(address.port)], {cwd:launch.cwd, timeout:8000});
    }); } catch (error) {
        if (!(error instanceof AntigravitySandboxUnavailable) || error.prerequisite !== 'channels') throw error;
        t.skip('Host denies local Unix channels. The namespace isolation gate is NOT executed; no unisolated fallback.');
        return;
    }
    assert.equal(await readFile(marker,'utf8'), 'intact');
    await assert.rejects(access(workspace));
    await chmod(token,0o644);
    await assert.rejects(withAntigravityText(connection,new AbortController().signal,async()=>{throw new Error('launched');}),/privata/);
});

test('Antigravity text sandbox preflight aborts promptly and never starts a CLI without its verified boundary', async () => {
    const abort = new AbortController(); abort.abort();
    await assert.rejects(assertAntigravityTextSandbox(abort.signal), { name: 'AbortError' });
    try { await assertAntigravityTextSandbox(new AbortController().signal); }
    catch (error) {
        assert(error instanceof AntigravitySandboxUnavailable);
        assert.equal(error.code, 'ANTIGRAVITY_SANDBOX_UNAVAILABLE');
        assert.match(error.message, /Nessuna esecuzione senza isolamento/);
    }
});
