import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createNodeBridge } from '../src/node-bridge.ts';
import { NodeAdmission, type NodeJob } from '../src/node-admission.ts';
import { nativeAdmissionServer } from '../src/native-admission.ts';
import { taskIdentity } from '../src/native-process.ts';

const controlSource = `from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
import json,os,subprocess,sys,time
root=Path(os.environ['FIXTURE_ROOT']); engine_port=int(os.environ['ENGINE_PORT']); ENGINE_PROCESS=None; extra=None
def engine_pids():
    return [p.pid for p in (ENGINE_PROCESS,extra) if p and p.poll() is None]
class Control(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def reply(self,code,obj):
        raw=json.dumps(obj).encode(); self.send_response(code); self.send_header('Content-Type','application/json'); self.send_header('Content-Length',str(len(raw))); self.end_headers(); self.wfile.write(raw)
    def do_GET(self):
        running=bool(engine_pids()); self.reply(200,{'active_model':'m' if running else 'none','strata_state':'running' if running else 'idle'})
    def do_POST(self):
        global ENGINE_PROCESS,extra
        if self.headers.get('Authorization') != 'Bearer ' + os.environ['YED1Z_LIFECYCLE_TOKEN']:
            return self.reply(401,{'error':'auth'})
        body=json.loads(self.rfile.read(int(self.headers['Content-Length']))); mode=body.get('model','')
        if self.path=='/stop':
            if ENGINE_PROCESS and ENGINE_PROCESS.poll() is None: ENGINE_PROCESS.terminate(); ENGINE_PROCESS.wait(2)
            ENGINE_PROCESS=None; return self.reply(200,{'ok':True})
        if mode=='fence': (root/'stale-dispatch').touch()
        if mode=='seed-extra':
            extra=subprocess.Popen([sys.executable,'-c','import time;time.sleep(60)'])
        if mode=='replace-keep-worker':
            ENGINE_PROCESS.terminate(); ENGINE_PROCESS.wait(2); ENGINE_PROCESS=None
        if mode=='fail-after-effect':
            (root/'effect').touch(); return self.reply(400,{'ok':False})
        if mode=='held':
            (root/'entered').touch()
            while not (root/'release').exists(): time.sleep(.015)
        if mode=='pretend-cold':
            return self.reply(200,{'ok':True,'target':'m','message':'starting replacement'})
        if not ENGINE_PROCESS or ENGINE_PROCESS.poll() is not None:
            ENGINE_PROCESS=subprocess.Popen([sys.executable,str(root/'engine.py'),str(engine_port)])
            return self.reply(200,{'ok':True,'target':'m','message':'starting'})
        self.reply(200,{'ok':True,'target':'m','message':'già attivo su porta'})
ThreadingHTTPServer(('127.0.0.1',int(os.environ['CONTROL_PORT'])),Control).serve_forever()`;
const engineSource = `from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
import sys,json,time
class Engine(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_GET(self):
        root=Path(__file__).parent
        if (root/'api.key').exists() and self.headers.get('Authorization')!='Bearer '+(root/'api.key').read_text().strip():
            return self.send_error(401)
        if (root/'pause-catalog').exists():
            (root/'waiting-catalog').touch()
            while not (root/'resume-catalog').exists(): time.sleep(.015)
        loaded=not Path(__file__).with_name('unloaded').exists(); raw=json.dumps({'data':[{'id':'m','status':{'value':'loaded' if loaded else 'unloaded'}}]}).encode(); self.send_response(200); self.send_header('Content-Type','application/json'); self.send_header('Content-Length',str(len(raw))); self.end_headers(); self.wfile.write(raw)
ThreadingHTTPServer(('127.0.0.1',int(sys.argv[1])),Engine).serve_forever()`;

async function address(s:Server){s.listen(0,'127.0.0.1');await once(s,'listening');return (s.address() as {port:number}).port;}
async function close(s:Server){s.closeAllConnections();await new Promise<void>(resolve=>s.close(()=>resolve()));}
async function freePort(){const s=createServer();const p=await address(s);await close(s);return p;}
async function waitFor<T>(probe:()=>Promise<T|undefined>):Promise<T>{
    for(let i=0;i<160;i++){const result=await probe();if(result!==undefined)return result;await delay(20);}
    throw new Error('Expected the fixture to reach an observed state');
}
// A bound socket without listen() reserves a genuinely idle port while other
// test processes and the bridge itself allocate ephemeral listeners.
async function idleEnginePort(t:test.TestContext):Promise<number>{
    const guard=spawn('python3',['-u','-c',`import socket,sys
with socket.socket() as reservation:
    reservation.bind(('127.0.0.1',0))
    print(reservation.getsockname()[1])
    sys.stdin.buffer.read()`]);
    const closed=once(guard,'close');
    t.after(async()=>{guard.stdin.end();await closed;});
    const [chunk]=await once(guard.stdout,'data',{signal:AbortSignal.timeout(5000)});
    const port=Number(chunk);
    assert.ok(Number.isInteger(port)&&port>0&&port<=65535);
    return port;
}

async function fixture(t:test.TestContext,privateEngine=false,reservedEnginePort?:number){
    const root=await mkdtemp(path.join(tmpdir(),'yed1z-control-'));const source=path.join(root,'control.py');
    await Promise.all([writeFile(source,controlSource),writeFile(path.join(root,'engine.py'),engineSource)]);
    const modelsSecretFile=privateEngine?path.join(root,'api.key'):undefined;
    if(modelsSecretFile)await writeFile(modelsSecretFile,'private-fixture-engine-key-for-qwen\n',{mode:0o600});
    const [rawPort,enginePort,brokerPort]=await Promise.all([freePort(),reservedEnginePort??freePort(),freePort()]);
    const base='http://127.0.0.1:'+rawPort,engine='http://127.0.0.1:'+enginePort;
    const register='control-fixture-private-register-bearer',legacy='control-fixture-original-credential',admin='control-fixture-bridge-administrative-token',user='control-fixture-bridge-observer-token';
    const tokenEnv='YED1Z_NATIVE_TEST_'+brokerPort;process.env[tokenEnv]=register;
    const bridge=createNodeBridge({kind:'openai',upstream:engine+'/v1',token:user,adminToken:admin,
        admission:{statePath:path.join(root,'journal.sqlite'),resources:[{id:'gpu',capacity:1}]},
        nativeAdmission:{port:brokerPort,tokenEnv,resources:['gpu'],confirmMs:800,control:{healthUrl:base+'/health',models:[{aliases:['m'],expected:'m',modelsUrl:engine+'/v1/models',modelsSecretFile}]}},
        lifecycleActions:{load:{kind:'switch',spec:{switchUrl:base+'/switch',switchSecret:legacy,modelsUrl:engine+'/v1/models',expectedModel:'m',modelsSecretFile,pollMs:25,timeoutMs:3000,body:{model:'m'}}},stop:{kind:'stop',spec:{url:base+'/stop',secret:legacy,healthUrl:base+'/health'}}}});
    const api='http://127.0.0.1:'+await address(bridge);
    const control=spawn('python3',[path.resolve('integrations/native-http/legacy_entry.py'),source],{detached:true,stdio:'ignore',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1',FIXTURE_ROOT:root,CONTROL_PORT:String(rawPort),ENGINE_PORT:String(enginePort),YED1Z_NATIVE_CONTROL_PATH:source,YED1Z_NATIVE_ADMISSION_PORT:String(brokerPort),YED1Z_NATIVE_ADMISSION_TOKEN:register,YED1Z_LIFECYCLE_TOKEN:legacy}});
    const exit=once(control,'exit');
    t.after(async()=>{try{process.kill(-control.pid!,'SIGKILL');}catch{}await exit;await close(bridge);delete process.env[tokenEnv];await rm(root,{recursive:true,force:true});});
    await waitFor(async()=>{try{const r=await fetch(base+'/health');return r.headers.get('x-yed1z-native-admission')==='1'?true:undefined;}catch{return;}});
    const post=(url:string,auth:string,data:unknown,headers:Record<string,string>={})=>fetch(url,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+auth,...headers},body:JSON.stringify(data),signal:AbortSignal.timeout(5000)});
    const raw=(route:string,model='',credential=legacy)=>post(base+route,credential,{model});
    const managed=(action:string,id:string)=>post(api+'/node/v1/lifecycle/'+action,admin,{},{'x-yed1z-node-generation':String(bridge.admission.generation),'x-yed1z-job-id':id});
    const receipt=async(id:string,status:NodeJob['status'])=>waitFor(async()=>{
        const r=await fetch(api+'/node/v1/jobs/'+encodeURIComponent(id),{headers:{authorization:'Bearer '+user}});
        if(!r.ok)return;const job=(await r.json()).job as NodeJob;return job.status===status?job:undefined;
    });
    function idOf(response:Response){const id=response.headers.get('x-yed1z-job-id');assert.ok(id);assert.equal(response.headers.get('x-yed1z-node-generation'),String(bridge.admission.generation));return id;}
    return {root,raw,managed,receipt,idOf,bridge};
}

test('engine file credential is used both to identify a warm native worker and attest a cold delegated switch',async t=>{
    const f=await fixture(t,true);
    const started=await f.managed('load','load-private');
    assert.equal(started.status,200);
    await f.receipt('load-private','completed');
    const warm=await f.raw('/switch','m');
    assert.equal(warm.status,200);
    await f.receipt(f.idOf(warm),'completed');
    assert.doesNotMatch(JSON.stringify(f.bridge.admission.jobs()),/api\.key|private-fixture/);
});

test('a missing key refuses a direct switch before the worker can change the engine',async t=>{
    const f=await fixture(t,true);
    await rm(path.join(f.root,'api.key'));
    const denied=await f.raw('/switch','fail-after-effect');
    assert.equal(denied.status,503);
    await assert.rejects(readFile(path.join(f.root,'effect')),{code:'ENOENT'});
    assert.equal(f.bridge.admission.jobs('failed').length,1);
    assert.equal(f.bridge.admission.snapshot().capacity,1);
    assert.equal((await f.raw('/stop')).status,200);
});

test('physical veto checks direct native grants under reservation and never rechecks a parent delegation',async t=>{
    const admission=new NodeAdmission(':memory:',[{id:'gpu',capacity:1}]);
    const tokenEnv='YED1Z_TEST_NATIVE_VETO', key='fixture-private-broker-registration-only';
    process.env[tokenEnv]=key;
    const url='http://127.0.0.1:'+await freePort();
    const attempts:string[]=[];
    let active=0,underLease=false;
    const native=nativeAdmissionServer(admission,{port:await freePort(),tokenEnv,resources:['gpu'],
        control:{healthUrl:url+'/health',models:[{aliases:['m'],expected:'m',modelsUrl:url+'/v1/models'}]}},
        async(job,action,signal)=>{
            signal.throwIfAborted();
            attempts.push(action);
            active=admission.snapshot().activeRequests;
            underLease=admission.get(job.id)?.status==='running' && job.source==='native';
            throw new Error('do not expose the diagnostic');
        });
    const broker='http://127.0.0.1:'+await address(native.server);
    t.after(async()=>{await close(native.server);admission.close();delete process.env[tokenEnv];});
    const pid=process.pid, start=taskIdentity(pid,pid);
    const post=(route:string,action:string,delegation?:string)=>fetch(broker+route,{
        method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},
        body:JSON.stringify({action,delegation,pid,tid:pid,start,enginePids:[]}),signal:AbortSignal.timeout(3000)});
    for (const action of ['switch','stop']) {
        const denied=await post('/begin',action);
        assert.equal(denied.status,503);
        assert.deepEqual(await denied.json(),{code:'NODE_BUSY'});
        assert.equal(active,1);
        assert.equal(underLease,true);
        assert.equal(admission.snapshot().activeRequests,0);
        assert.equal(admission.snapshot().uncertainRequests,0);
    }
    assert.equal(admission.jobs('failed').length,2);
    assert.doesNotMatch(JSON.stringify(admission.jobs()),/diagnostic/);
    const parent=admission.begin({kind:'lifecycle',requestDigest:'a'.repeat(64)}).job;
    const delegation=native.delegate(parent,'switch',url+'/switch');
    const allowed=await post('/parent','switch',delegation);
    assert.equal(allowed.status,200);
    assert.equal((await allowed.json()).id,parent.id);
    assert.deepEqual(attempts,['switch','stop']);
    native.revoke(parent);
    admission.settle(parent.id,'cancelled');
});

test('legacy and managed lifecycle share a physical reservation and publish correlated receipts',async t=>{
    const f=await fixture(t);
    assert.equal((await f.raw('/switch','m','invalid-credential')).status,401);assert.equal(f.bridge.admission.jobs().length,0);
    const first=f.raw('/switch','held');await waitFor(async()=>{try{await readFile(path.join(f.root,'entered'));return true;}catch{return;}});
    const concurrent=await f.managed('stop','concurrent-stop');assert.equal(concurrent.status,503);assert.equal(f.bridge.admission.jobs().length,1);
    await writeFile(path.join(f.root,'release'),'');const accepted=await first;assert.equal(accepted.status,200);
    const job=await f.receipt(f.idOf(accepted),'completed');assert.equal(job.source,'native');assert.deepEqual(job.resources,['gpu']);
    const warm=await f.raw('/switch','m');await f.receipt(f.idOf(warm),'completed');
    const stopped=await f.managed('stop','operator-stop');assert.equal(stopped.status,200);assert.equal((await stopped.json()).terminationConfirmed,true);await f.receipt('operator-stop','completed');
    const started=await f.managed('load','operator-load');assert.equal(started.status,200);assert.equal((await started.json()).terminationConfirmed,true);await f.receipt('operator-load','completed');
    assert.equal(f.bridge.admission.jobs().length,4);
});

test('a post-dispatch 400 from the native control agent keeps the resource quarantined',async t=>{
    const f=await fixture(t,false,await idleEnginePort(t));
    const response=await f.raw('/switch','fail-after-effect');
    assert.equal(response.status,400,await response.text());
    await readFile(path.join(f.root,'effect'));await f.receipt(f.idOf(response),'uncertain');assert.equal((await f.managed('load','other')).status,423);
});

test('an existing matching listener does not attest a replacement that returned success',async t=>{
    const f=await fixture(t);const resident=await f.raw('/switch','m');await f.receipt(f.idOf(resident),'completed');
    const ambiguous=await f.raw('/switch','pretend-cold');assert.equal(ambiguous.status,200);await f.receipt(f.idOf(ambiguous),'uncertain');
    assert.equal((await f.raw('/stop')).status,423);
});

test('a warm acknowledgement cannot use a catalog entry whose nested status is unloaded',async t=>{
    const f=await fixture(t);const start=await f.raw('/switch','m');await f.receipt(f.idOf(start),'completed');
    await writeFile(path.join(f.root,'unloaded'),'');const warm=await f.raw('/switch','m');assert.equal(warm.status,200);
    await f.receipt(f.idOf(warm),'uncertain');
});

test('a matching new listener cannot release a cold switch while an earlier engine worker is alive',async t=>{
    const f=await fixture(t);const seed=await f.raw('/switch','seed-extra');await f.receipt(f.idOf(seed),'completed');
    const changed=await f.raw('/switch','replace-keep-worker');assert.equal(changed.status,200);
    await f.receipt(f.idOf(changed),'uncertain');assert.equal((await f.managed('stop','blocked')).status,423);
});

test('a controller fenced while checking a warm listener cannot hand off the old request',async t=>{
    const f=await fixture(t);const resident=await f.raw('/switch','m');await f.receipt(f.idOf(resident),'completed');
    await writeFile(path.join(f.root,'pause-catalog'),'');
    const pending=f.raw('/switch','fence');
    await waitFor(async()=>{try{await readFile(path.join(f.root,'waiting-catalog'));return true;}catch{return;}});
    const next=new NodeAdmission(path.join(f.root,'journal.sqlite'),[{id:'gpu',capacity:1}]);t.after(()=>next.close());
    await writeFile(path.join(f.root,'resume-catalog'),'');assert.equal((await pending).status,409);
    await assert.rejects(readFile(path.join(f.root,'stale-dispatch')),{code:'ENOENT'});
    assert.equal(next.jobs('uncertain').length,1);assert.equal(next.snapshot().resources[0].quarantined,true);
});
