import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { apiPath, gatewayUrl, GatewayClient, EditorConnectionDenied, consumeEvents, boundedJson } from '../vscode/src/client.ts';
import { MAX_BINARY_ATTACHMENT_BYTES } from '../src/shared/attachment-formats.ts';

test('VS Code accepts a preview digest only on scoped single-file queries',()=>{
  const project='/api/projects/p1/file?path=art%2Fimage.png';
  const server='/api/workbench/servers/configured%3Alocal/file?path=%2Fwork%2Fimage.png';
  const digest='&previewSha256='+'a'.repeat(64);
  for(const path of [project,server]){
    assert.equal(apiPath(path+digest),path+digest);
    for(const suffix of [digest+digest,digest.slice(0,-1),digest+'&path=other.png',digest+'&cursor=abc','&previewSha256='])
      assert.throws(()=>apiPath(path+suffix));
  }
  for(const path of [project.replace('/file?', '/files?'),server.replace('/file?', '/tree?'),
    project.replace('art','%2Fart'),project.replace('art','..'),server.replace('%2Fwork','work')])
    assert.throws(()=>apiPath(path+digest));
});

test('embedded Explorer accepts only one scoped file path and an explicit explorer view',()=>{
  for (const [prefix,root] of [['/api/projects/p1/file?',''],['/api/workbench/servers/configured%3Ahost/file?','%2Fhome%2F']]) {
    const query='path='+root+'cartella%20una%2Fnote.txt&view=explorer';
    assert.equal(apiPath(prefix+query),prefix+query);
    for (const invalid of ['view=explorer',query+'&view=explorer',query+'&cursor=abc',query+'&path=x',
      query+'&previewSha256='+'a'.repeat(64),query.replace('note','..%2Fnote'),query.replace('note','%00note'),
      query.replace('explorer','other'),query.replace('path=',root ? 'path=x' : 'path=%2F')])
      assert.throws(()=>apiPath(prefix+invalid));
  }
});

test('native workbench paths accept registered server IDs and bounded folder queries without broad URL escapes',()=>{
  for(const value of ['/api/workbench/servers/configured%3Alocal-fixture/tree?path=%2Fhome%2Fteam%2FProgetto%20%C3%A8',
    '/api/workbench/servers/configured%3Acuda-home/verify','/api/workbench/servers/srv_one/file?path=%2Fwork%2Fa.ts',
    '/api/workbench/servers/configured%3Alocal-fixture/repositories',
    '/api/workbench/servers/configured%3Alocal-fixture/git?path=%2Fwork%2Fmy+app&version=2',
    '/api/workbench/servers/configured%3Alocal-fixture/repositories?root=%2Fhome%2Fteam&cursor=git_'+'a'.repeat(32),
    '/api/workbench/servers/configured%3Alocal-fixture/conversations?scope=mine&limit=24',
    '/api/workbench/servers/configured%3Alocal-fixture/files/find?q=readme&path=%2Fwork',
    '/api/workbench/servers/configured%3Aremote/tree?path=%2Fwork&view=explorer&cursor=YWJj',
    '/api/workbench/servers/srv_one/files/find?q=readme&view=explorer',
    '/api/workbench/servers/srv_one/files/find?q=art.png&view=explorer&locate=1',
    '/api/projects/p1/files/find?q=art.png&view=explorer&locate=1',
    '/api/projects/p1/files?path=&view=explorer','/api/projects/p1/files/find?q=readme&view=explorer',
    '/api/workbench/servers/desktop/conversations?scope=team&device='+'a'.repeat(64),
    '/api/workbench/servers/desktop/conversations?scope=mine&archived=1&device='+'b'.repeat(64),
    '/api/workbench/servers/configured%3Aone/conversations?limit=24&scope=mine&archived=1',
    '/api/projects/p1/files?path=src&cursor=YWJj','/api/projects/p1/file?path=README.md'])assert.equal(apiPath(value),value);
  for(const value of ['/api/workbench/servers/configured%253Acuda/tree','/api/workbench/servers/configured%3Acuda%2F..%2Fkeys/tree',
    '/api/workbench/servers/configured%3Acuda/tree?path=%2Fwork&token=private','/api/projects/p1/files?path=..%2Fsecret',
    '/api/workbench/servers/configured%3Alocal-fixture/repositories?path=%2Fhome',
    '/api/workbench/servers/configured%3Alocal-fixture/git?path=%2Fhome',
    '/api/workbench/servers/configured%3Alocal-fixture/git?path=%2F..%2Fprivate&version=1',
    '/api/workbench/servers/srv_one/git?path=%2Froot&version=2&version=3',
    '/api/workbench/servers/configured%3Alocal-fixture/repositories?root=%2F..%2Fprivate',
    '/api/workbench/servers/configured%3Alocal-fixture/repositories?cursor=%2Fhome',
    '/api/workbench/servers/configured%3Ab/conversations?projectId=unrelated',
    '/api/workbench/servers/configured%3Ab/conversations?archived=all',
    '/api/workbench/servers/desktop/conversations?archived=1&archived=1',
    '/api/workbench/servers/archive/conversations?device='+'a'.repeat(64),
    '/api/conversations?archived=1',
    '/api/workbench/servers/configured%3Ab/files/find?q=readme&path=..%2Fhome',
    '/api/workbench/servers/configured%3Ab/file?path=README.md&view=explorer',
    '/api/workbench/servers/srv_one/tree?view=unknown','/api/projects/p1/files?view=explorer&view=explorer',
    '/api/projects/p1/file?path=src&view=explorer&cursor=1','/api/projects/p1/files/find?q=readme&view=unknown',
    '/api/projects/p1/files/find?q=art.png&locate=1','/api/projects/p1/files/find?q=art.png&view=explorer&locate=0',
    '/api/projects/p1/files/find?q=art.png&view=explorer&locate=1&locate=1',
    '/api/projects/p1/files?path=src&path=etc','/api/projects/p1/file?path=%00','/api/other%3Apath',
    '/api/workbench/servers/configured%3Acuda/tree?redirect=https%3A%2F%2Fevil.invalid'])assert.throws(()=>apiPath(value));
});

test('VS Code origin and API paths reject credential/redirect escape routes',()=>{
  assert.equal(gatewayUrl('http://127.0.0.1:8081/'),'http://127.0.0.1:8081');assert.equal(gatewayUrl('https://portal.example.invalid'),'https://portal.example.invalid');
  for(const value of ['https://token@portal.example.invalid','https://portal.example.invalid/path','http://public.example','https://portal.example.invalid?key=secret'])assert.throws(()=>gatewayUrl(value));
  for(const value of ['https://other/api/bootstrap','/api/../secret','/api/%2e%2e/secret','/api/ok?token=secret','//other/api/bootstrap','/api/ok\\evil'])assert.throws(()=>apiPath(value));
  assert.equal(apiPath('/api/events?after=42'),'/api/events?after=42');
});
test('native transport sends token only to configured origin and rejects redirect',async t=>{
  let seen='',redirected=false;const other=createServer((_req,res)=>{redirected=true;res.end('{}');});await new Promise<void>(resolve=>other.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise<void>(resolve=>other.close(()=>resolve())));const address2=other.address();assert.ok(address2&&typeof address2!=='string');
  const server=createServer((req,res)=>{seen=req.headers.authorization??'';if(req.url==='/api/redirect'){res.writeHead(302,{Location:`http://127.0.0.1:${address2.port}/api/steal`});res.end();}else{res.setHeader('Content-Type','application/json');res.end('{"ok":true}');}});
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));const address=server.address();assert.ok(address&&typeof address!=='string');const client=new GatewayClient(`http://127.0.0.1:${address.port}`,'private-token');
  const response=await client.request('GET','/api/bootstrap',undefined,new AbortController().signal);assert.deepEqual(await boundedJson(response),{ok:true});assert.equal(seen,'Bearer private-token');await assert.rejects(client.request('GET','/api/redirect',undefined,new AbortController().signal));assert.equal(redirected,false);
});
test('SSE handles partial UTF-8 and CRLF with bounded replay event IDs',async()=>{
  const bytes=new TextEncoder().encode(': heartbeat\r\ndata: {"id":7,"type":"message.delta","data":{"delta":"ciao è"}}\r\n\r\ndata: {"id":8,"type":"run.updated"}\n\n');
  const response=new Response(new ReadableStream({start(controller){for(let i=0;i<bytes.length;i+=3)controller.enqueue(bytes.slice(i,i+3));controller.close();}}),{headers:{'Content-Type':'text/event-stream'}});
  const events:unknown[]=[];await consumeEvents(response,event=>events.push(event),new AbortController().signal);assert.equal(events.length,2);assert.equal((events[0]as{data:{delta:string}}).data.delta,'ciao è');
});
test('SSE cancellation releases the reader',async()=>{
  let cancelled=false;const controller=new AbortController(),response=new Response(new ReadableStream({cancel(){cancelled=true;}}),{headers:{'Content-Type':'text/event-stream'}});
  const consuming=consumeEvents(response,()=>{},controller.signal);controller.abort();await assert.rejects(consuming);assert.equal(cancelled,true);
});
test('SSE cancellation skips queued frames from the previous connection',async()=>{
  const stop=new AbortController();
  const response=new Response('data: {"id":1}\n\ndata: {"id":2}\n\n',{headers:{'Content-Type':'text/event-stream'}});
  const ids:(number|undefined)[]=[];
  await assert.rejects(consumeEvents(response,event=>{ids.push(event.id);stop.abort();},stop.signal),{name:'AbortError'});
  assert.deepEqual(ids,[1]);
});
test('workspace job execution requires a positive confirmation and stops on a non-JSON denial',async t=>{
  let status=200,body='{}';
  const server=createServer((_req,res)=>{res.statusCode=status;res.end(body);});
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));
  const address=server.address();assert.ok(address&&typeof address!=='string');
  const client=new GatewayClient('http://127.0.0.1:'+address.port,'test');
  const confirm=()=>client.editorRequest('project','confirm',{jobId:'test'},AbortSignal.timeout(2000));
  for(const payload of ['{}','{"ok":false}','null','{"ok":"true"}']){
    body=payload;
    await assert.rejects(confirm(),/confermato/);
  }
  body='{"ok":true}';
  assert.deepEqual(await confirm(),{ok:true});
  status=403;body='Forbidden';
  await assert.rejects(confirm(),EditorConnectionDenied);
});

test('native transport preserves scoped history and historical source queries', () => {
  const source = '/api/projects/p1/knowledge/sources/m1?hash=' + 'a'.repeat(64);
  for (const path of [source + '&historical=true&revision=2', '/api/runs?limit=200&cursor=dGVzdA', '/api/evidence?runId=r1&limit=100']) assert.equal(apiPath(path), path);
  for (const path of [source + '&historical=false', '/api/runs?limit=200&limit=201', '/api/evidence?conversationId=c1', '/api/runs?token=x']) assert.throws(() => apiPath(path));
});

test('RC6 editor transport supports Unicode chat search and bounded task pages without permitting encoded paths or credential queries', () => {
  const query=new URLSearchParams({projectId:'p1',q:'memoria è corretta? C++',limit:'24'});
  for(const value of ['/api/conversations?'+query+'&scope=mine','/api/conversations?cursor=YWJj&limit=100','/api/conversations?projectId=p1&scope=team',
    '/api/runs/r1/tasks?limit=24&cursor=24','/api/runs/r1/tasks/t1/messages?limit=24&cursor=2']) assert.equal(apiPath(value),value);
  for(const value of ['/api/projects/p1/%2e%2e/p2','/api/conversations?token=secret','/api/conversations?limit=101',
    '/api/conversations?q='+encodeURIComponent('a'.repeat(501)),'/api/conversations?q=ok&q=else','/api/conversations?scope=all','/api/conversations?scope=mine&scope=team',
    '/api/runs/r1/tasks?cursor=notanumber','/api/runs/r1/tasks/t1/messages?secret=x']) assert.throws(()=>apiPath(value));
});

test('RC6 editor sends scoped team and grant PUTs and provider recheck POSTs with the existing credential boundary', async t => {
  const received:Array<{method:string;url:string;auth:string}>=[];
  const server=createServer((req,res)=>{received.push({method:req.method!,url:req.url!,auth:req.headers.authorization!});req.resume();res.setHeader('Content-Type','application/json');res.end('{}');});
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));
  const address=server.address();assert.ok(address&&typeof address!=='string');const client=new GatewayClient('http://127.0.0.1:'+address.port,'fixture-key');
  for(const [method,url] of [['PUT','/api/projects/p1/team-profile'],['PUT','/api/runs/r1/grants'],['POST','/api/accounts/a1/access-review'],['POST','/api/runs/r1/tasks/t1/messages']]) {
    assert.equal((await client.request(method,url,{expectedRevision:0},AbortSignal.timeout(2000))).status,200);
  }
  assert.equal(received.length,4);assert.ok(received.every(request=>request.auth==='Bearer fixture-key'));
  await assert.rejects(client.request('PUT','/api/accounts/a1/access-review',{},AbortSignal.timeout(2000)),/Metodo/);
});

test('native large draft, message and attachment bodies use scoped transport limits', async t => {
  const server = createServer(async (req, res) => {
    const buffers: Buffer[] = [];
    for await (const chunk of req) buffers.push(chunk);
    res.setHeader('Content-Type', 'application/json');
    res.end(Buffer.concat(buffers));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const client = new GatewayClient('http://127.0.0.1:' + address.port, 'fixture');
  const text = '\u0001'.repeat(999_998) + '漢è';
  for (const [method, path] of [['PUT', '/api/projects/p1/drafts/new'], ['POST', '/api/conversations/c1/messages']] as const) {
    const response = await client.request(method, path, { text }, AbortSignal.timeout(10_000));
    assert.deepEqual(await boundedJson(response), { text });
  }
  const attachment = { projectId: 'p1', name: 'document.pdf', encoding: 'base64', content: Buffer.alloc(MAX_BINARY_ATTACHMENT_BYTES).toString('base64') };
  const response = await client.request('POST', '/api/artifacts', attachment, AbortSignal.timeout(10_000));
  assert.deepEqual(await boundedJson(response), attachment);
  await assert.rejects(client.request('POST', '/api/projects', attachment, AbortSignal.timeout(10_000)), /troppo grande/);
  await assert.rejects(client.request('PATCH', '/api/me/appearance', { text }, AbortSignal.timeout(10_000)), /troppo grande/);
});

test('chat file context uses bootstrap only when an older gateway lacks the route',async t=>{
  const paths:string[]=[];
  const server=createServer((req,res)=>{
    paths.push(req.url!);
    if(req.url?.startsWith('/api/bootstrap?')) return res.end(JSON.stringify({user:{id:'owner'}}));
    res.statusCode=req.url?.includes('forbidden')?403:404;
    res.end(JSON.stringify({code:req.url?.includes('removed')?'CHAT_NOT_FOUND':'NOT_FOUND'}));
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));
  const address=server.address();assert.ok(address&&typeof address!=='string');
  const client=new GatewayClient('http://127.0.0.1:'+address.port,'token');
  await assert.rejects(client.fileContext('../admin'));
  assert.equal(await client.fileContext('removed'),undefined);
  assert.equal(await client.fileContext('forbidden'),undefined);
  assert.equal((await client.fileContext('legacy'))?.user.id,'owner');
  assert.deepEqual(paths,['/api/conversations/removed/file-context','/api/conversations/forbidden/file-context',
    '/api/conversations/legacy/file-context','/api/bootstrap?threads=index&limit=1&selected=legacy']);
});

test('Gateways without key verification must identify a non-guest user before sign-in', async t => {
  const calls:string[] = [];
  let id='guest';
  t.mock.method(globalThis,'fetch',async (url:string, init:RequestInit)=>{
    calls.push(init.method+' '+new URL(url).pathname);
    return init.method==='POST' ? new Response(null,{status:404}) : Response.json({user:{id},projects:[]});
  });
  const client = new GatewayClient('https://custom.example.test','fixture-key');
  assert.equal(await client.verifyKey(),false);
  id='operator';
  assert.equal(await client.verifyKey(),true);
  assert.deepEqual(calls,['POST /api/auth/verify','GET /api/bootstrap','POST /api/auth/verify','GET /api/bootstrap']);
});
