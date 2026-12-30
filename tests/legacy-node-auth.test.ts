import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
const script=fileURLToPath(new URL('../scripts/accelerator-node-agent.py',import.meta.url));
const python=spawnSync('python3',['--version'],{encoding:'utf8'}).status===0;
async function fixture(t:test.TestContext,token:string){
  const source=`import importlib.util,json\nfrom http.server import HTTPServer\ns=importlib.util.spec_from_file_location('legacy',${JSON.stringify(script)})\nm=importlib.util.module_from_spec(s)\ns.loader.exec_module(m)\nm.start_strata_engine=lambda model:(True,'fixture only, no engine process launched')\nm.stop_strata_engine=lambda:None\nh=HTTPServer(('127.0.0.1',0),m.NodeAgentHandler)\nprint(json.dumps({'port':h.server_port,'bind':m.BIND}),flush=True)\nh.serve_forever()\n`;
  const child=spawn('python3',['-u','-c',source],{env:{...process.env,ACCELERATOR_NODE_CONTROL_TOKEN:token,ACCELERATOR_NODE_BIND:''},stdio:['ignore','pipe','pipe']});
  const input=createInterface({input:child.stdout});
  t.after(async()=>{input.close();if(child.exitCode===null){const closed=new Promise<void>(r=>child.once('close',()=>r()));child.kill();await closed;}});
  const first=await new Promise<any>((resolve,reject)=>{input.once('line',line=>{try{resolve(JSON.parse(line));}catch(e){reject(e);}});child.once('error',reject);child.once('exit',code=>reject(new Error('Fixture exited '+code)));});
  return 'http://127.0.0.1:'+first.port;
}
test('legacy switch and stop reject missing credentials and accept only the configured control credential',{skip:!python},async t=>{
  const token='legacy-control-test-credential-12345',base=await fixture(t,token);
  for(const endpoint of ['/switch','/api/switch','/stop','/api/stop']){
    assert.equal((await fetch(base+endpoint,{method:'POST',body:'{}'})).status,401);
    assert.equal((await fetch(base+endpoint,{method:'POST',headers:{authorization:'Bearer wrong'},body:'{}'})).status,401);
    const authorized=await fetch(base+endpoint,{method:'POST',headers:{authorization:'Bearer '+token},body:'{}'});assert.equal(authorized.status,200);assert.equal((await authorized.json()).ok,true);
  }
  assert.equal((await fetch(base+'/switch',{method:'POST',headers:{authorization:'Bearer '+token},body:'not JSON'})).status,400);
});
test('legacy mutation remains unavailable if no service credential was configured',{skip:!python},async t=>{
  const base=await fixture(t,'');assert.equal((await fetch(base+'/switch',{method:'POST',body:'{}'})).status,503);
});
