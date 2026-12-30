import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {auditBundles,inventory} from '../scripts/studio-dependencies.ts';

const raw=JSON.stringify({packages:{
    '':{dependencies:{'@test/a':'1.0.0'}},
    'node_modules/@test/a':{version:'1.0.0',integrity:'test-hash'}
}});

test('License declarations apply to one exact media lock and never cover missing integrity',()=>{
    const evidence={lockSha256:createHash('sha256').update(raw).digest('hex'),licenseByName:{'@test/a':'MIT'}};
    assert.throws(()=>inventory(raw),/Missing/);
    assert.throws(()=>inventory(raw.replace('1.0.0','1.0.1'),evidence),/Review media licenses/);
    const missing=JSON.parse(raw);
    missing.packages['node_modules/@test/a']={version:'1.0.0',license:'MIT'};
    assert.throws(()=>inventory(JSON.stringify(missing)),/Missing/);
    const [item]=inventory(raw,evidence);
    assert.equal(item.direct,true);
    assert.equal(item.purl,'pkg:npm/%40test/a@1.0.0');
    assert.equal(item.licenseSource,'npm-registry');
});

test('Offline inventory links shipped modules to each importing target across development flags',async()=>{
    const {bundled,modules,mediaLock,inputSha256}=await auditBundles();
    const consumers=(name:string)=>modules.find(p=>p.name===name)?.bundledBy;
    assert.deepEqual(consumers('saxes'),['src/server.ts']);
    assert.deepEqual(consumers('xmlchars'),['src/server.ts']);
    assert.deepEqual(consumers('marked'),['web/app.ts']);
    assert.deepEqual(consumers('typescript'),['src/execution/typescript-worker.ts']);
    assert.deepEqual(bundled.filter(b=>b.restricted).map(b=>b.entry),['ops/studio3d/main.ts','ops/studio-unreal/main.ts']);
    assert.deepEqual(bundled.find(b=>b.entry==='ops/media/run.ts')?.external,['sharp']);
    assert.equal(mediaLock.find(p=>p.name==='sharp')?.license,'Apache-2.0');
    for(const pkg of [...modules,...mediaLock]){
        assert.ok(pkg.license&&pkg.integrity);
        assert.deepEqual(pkg.bundledBy,bundled.filter(b=>b.packages.includes(pkg.location+'@'+pkg.version)).map(b=>b.entry));
    }
    assert.match(inputSha256['THIRD_PARTY_NOTICES.md'],/^[0-9a-f]{64}$/);
});

test('XML library notices retain the full upstream texts',async()=>{
    const notices=await readFile(new URL('../THIRD_PARTY_NOTICES.md',import.meta.url),'utf8');
    const texts=[...notices.matchAll(/\x60{3}text\n([\s\S]*?)\x60{3}/g)].map(m=>createHash('sha256').update(m[1]).digest('hex'));
    assert.ok(texts.includes('0fac2374380621b22e6b50451057721a9c52935b02d16d106a9f04897f061d0e'));
    assert.ok(texts.includes('45d196313c2647d313cc65ca9b093d2d6974b64d35ee7346f2c60c9d518dff2c'));
});
