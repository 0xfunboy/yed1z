import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('legacy controller checks its own credential before either lifecycle action',()=>{
    const fixture = `
import http.client, importlib.util, json, os, sys, threading, urllib.error, urllib.request
spec=importlib.util.spec_from_file_location('legacy',sys.argv[1])
agent=importlib.util.module_from_spec(spec)
spec.loader.exec_module(agent)
calls=[]
agent.start_strata_engine=lambda name: (calls.append(name) is None, 'fixture')
agent.stop_strata_engine=lambda: calls.append('stop')
agent.is_strata_running=lambda: ('idle','none',{},8080)
server=agent.HTTPServer(('127.0.0.1',0),agent.NodeAgentHandler)
thread=threading.Thread(target=server.serve_forever,daemon=True)
thread.start()
def post(path,token=''):
  data=json.dumps({'model':'fixture'}).encode()
  req=urllib.request.Request('http://127.0.0.1:'+str(server.server_port)+path,data=data,headers={'Authorization':'Bearer '+token})
  try:
    with urllib.request.urlopen(req,timeout=2) as res:return res.status
  except urllib.error.HTTPError as err:return err.code
try:
  os.environ.pop('YED1Z_LIFECYCLE_TOKEN',None)
  assert post('/stop')==503 and not calls
  os.environ['YED1Z_LIFECYCLE_TOKEN']='fixture-only-node-secret-123456'
  catalog_client=http.client.HTTPConnection('127.0.0.1',server.server_port,timeout=2)
  try:
    catalog_client.request('GET','/health')
    health=catalog_client.getresponse()
    assert health.status==200 and json.loads(health.read())['status']=='healthy'
    for path in ['/stop','/switch','/api/stop','/api/switch']:assert post(path,'unrelated')==401
  finally:
    catalog_client.close()
  assert not calls
  assert post('/switch',os.environ['YED1Z_LIFECYCLE_TOKEN'])==200 and post('/stop',os.environ['YED1Z_LIFECYCLE_TOKEN'])==200
  assert calls==['fixture','stop']
finally:
  server.shutdown();thread.join();server.server_close()
`;
    const result=spawnSync('python3',['-B','-c',fixture,fileURLToPath(new URL('../scripts/accelerator-node-agent.py',import.meta.url))],{encoding:'utf8',timeout:10000});
    assert.equal(result.status,0,result.stderr);
});
