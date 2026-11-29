import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import {runtimeIdentity,verifyRuntime} from '../src/runtime-identity.ts';

test('runtime startup binds the full shipped tree to the pinned artifact and version',t=>{
    const dir=mkdtempSync(path.join(tmpdir(),'yed1z-dist-'));
    t.after(()=>rmSync(dir,{recursive:true,force:true}));
    writeFileSync(path.join(dir,'app.js'),'release one');
    const manifest={version:'rc',...runtimeIdentity(dir)};
    writeFileSync(path.join(dir,'build.json'),JSON.stringify(manifest));
    assert.equal(verifyRuntime(dir,'rc',manifest.artifactDigest),manifest.artifactDigest);
    assert.throws(()=>verifyRuntime(dir,'other',manifest.artifactDigest));
    assert.throws(()=>verifyRuntime(dir,'rc','0'.repeat(64)));
    writeFileSync(path.join(dir,'app.js'),'altered');
    assert.throws(()=>verifyRuntime(dir,'rc',manifest.artifactDigest));
    writeFileSync(path.join(dir,'build.json'),JSON.stringify({version:'rc',...runtimeIdentity(dir)}));
    assert.throws(()=>verifyRuntime(dir,'rc',manifest.artifactDigest));
});
