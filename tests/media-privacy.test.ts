import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setImmediate} from 'node:timers/promises';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {defaultConfig,loadConfig} from '../src/config.ts';
import {id} from '../src/util.ts';
import {mediaEndpoint} from '../src/media/worker.ts';
import {installedFinishing,studioUsers} from '../src/studio/finishing.ts';

test('remote media accepts only an explicit SSH alias and a shell-safe absolute directory',()=>{
    const directory='/srv/media/staging-v2.1',alias='worker_2';
    const target=mediaEndpoint(alias,directory);
    assert.equal(target?.directory,directory);
    assert.equal(target?.remote.at(-1),alias);
    assert.ok(target?.remote.includes('StrictHostKeyChecking=yes'));
    assert.ok(target?.remote.includes('ForwardAgent=no'));
    for(const host of [undefined,'','-p','user@host','media.example','host:22','a\n','a b','a'.repeat(64)])
        assert.equal(mediaEndpoint(host,directory),undefined);
    for(const value of [undefined,'','relative','/','//srv','/dir/','/a/.','/../b','/srv/a b','/srv/a;id',
        '/srv/a\n','/srv/$(id)','/a/*','/a/'+'b'.repeat(101)])
        assert.equal(mediaEndpoint(alias,value),undefined);
});

test('missing media endpoint never dispatches SSH or certifies a previously running job as idle',async()=>{
    const saved=process.env.YED1Z_MEDIA_HOST;
    try{
        delete process.env.YED1Z_MEDIA_HOST;
        const {awaitIdle,runOnEvo,mediaConfigured}=await import('../src/media/worker.ts?missing');
        assert.equal(mediaConfigured,false);
        const stop=new AbortController();
        await assert.rejects(runOnEvo({},stop.signal,()=>{}),{code:'MEDIA_CONFIG'});
        let released=false;
        const proof=awaitIdle(stop.signal).finally(()=>{released=true;});
        await setImmediate();
        assert.equal(released,false);
        stop.abort();
        await assert.rejects(proof,{name:'AbortError'});
        await assert.rejects(awaitIdle(stop.signal),{name:'AbortError'});
    }finally{
        if(saved!==undefined)process.env.YED1Z_MEDIA_HOST=saved;
    }
});

test('Studio scope is optional and any malformed member disables startup of the CPU runtime',()=>{
    const a=id('usr'),b=id('usr');
    assert.equal(studioUsers(undefined),undefined);
    assert.deepEqual(studioUsers(a+','+b),new Set([a,b]));
    for(const raw of ['','*',' ',a+',',a+', '+b,a+','+a,a+'\n','admin',a+',guest',id('other'),
        Array.from({length:129},()=>id('usr')).join(',')]){
        assert.throws(()=>installedFinishing('/unused',undefined,undefined,raw),{code:'STUDIO_CONFIG'});
    }
});

test('the sample topology contains no connection targets and a private deployment can supply them',t=>{
    const {nodes,links}=defaultConfig();
    assert.ok(nodes.every(n=>n.host===undefined));
    assert.ok(links.every(l=>l.address===undefined&&l.status==='unknown'));
    const dir=mkdtempSync(join(tmpdir(),'yed1z-config-'));
    t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const path=join(dir,'private.json');
    nodes[1].host='worker-fixture';
    links[0].address='192.0.2.2';
    links[0].status='configured';
    writeFileSync(path,JSON.stringify({nodes,links}),{mode:0o600});
    const config=loadConfig(path);
    assert.deepEqual(config.nodes,nodes);
    assert.deepEqual(config.links,links);
});
