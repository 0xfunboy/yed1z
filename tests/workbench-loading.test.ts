import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureApi, setup } from './fixtures/control-room.ts';

class WorkbenchApi extends FixtureApi {
  gates = new Map<string,Promise<void>>();
  constructor() {
    super();
    this.state.workbenchFeatures = {serverConversations:true};
    this.state.projects = [];
    this.state.conversations = [];
    this.state.registeredServers = ['alpha','beta','readonly'].map(id=>({
      id, targetId:id, label:id.toUpperCase(), kind:'ssh', source:'configured',
      rootPath:'/'+id, memberIds:[], version:1, canBrowse:true, canBind:id!=='readonly',
      canManage:false, diagnostics:[], state:'verified',
    }));
  }
  override async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (!path.startsWith('/api/workbench/')) return super.request(method,path,body);
    this.calls.push({method,path,body});
    if (path==='/api/workbench/terminals') return {sessions:[]} as T;
    const [,id,kind] = /servers\/([^/]+)\/(\w+)/.exec(path) ?? [];
    const rootPath = '/'+id;
    if (kind==='conversations') return {items:[],total:0,nextCursor:null} as T;
    if (kind==='tree') {
      await this.gates.get(id);
      return {serverId:id,rootPath,path:rootPath,entries:[{name:id+'.txt',path:rootPath+'/'+id+'.txt',kind:'file'}],omitted:0} as T;
    }
    if (kind==='repositories') return {rootPath,entries:[],truncated:false} as T;
    if (kind==='terminals') return {id:'term-'+id,serverId:id,status:'running',cwd:rootPath,cols:80,rows:24} as T;
    return {} as T;
  }
}

test('server change warms both histories, Explorer, Git and PTY once and ignores stale completions',async t=>{
  const api = new WorkbenchApi();
  const a = Promise.withResolvers<void>(), b = Promise.withResolvers<void>();
  api.gates.set('alpha',a.promise);
  api.gates.set('beta',b.promise);
  const f = await setup(t,api,undefined,'#view=home');
  const loading = f.root.querySelector<HTMLElement>('#workbench-loading')!;
  const surface = f.root.querySelector<HTMLElement>('.control-room-interface')!;
  assert.ok(loading.hidden);
  assert.ok(!api.calls.some(call=>call.path.endsWith('/terminals')));
  f.click('#native-start [data-start-server="alpha"]');
  await f.flush();
  assert.equal(loading.hidden,false);
  assert.ok(surface.inert);
  for (const suffix of ['scope=mine','scope=team','/tree?','/repositories','/terminals']) {
    assert.equal(api.calls.filter(c=>c.path.includes('/servers/alpha/') && c.path.includes(suffix)).length,1,suffix);
  }
  assert.equal(api.calls.find(c=>c.method==='POST' && c.path.endsWith('/terminals'))?.body.reuse,true);
  f.click('#project-select');
  f.click('#working-folder-picker [data-start-server="beta"]');
  await f.flush();
  a.resolve();
  await f.flush();
  assert.match(loading.textContent!,/BETA/);
  assert.equal(loading.hidden,false);
  assert.ok(surface.inert);
  b.resolve();
  await f.flush();
  assert.ok(loading.hidden);
  assert.equal(surface.inert,false);
  f.click('[data-activity="explorer"]');
  await f.flush();
  assert.match(f.root.textContent!,/beta\.txt/);
  assert.doesNotMatch(f.root.textContent!,/alpha\.txt/);
  assert.equal(api.calls.filter(c=>c.path.includes('/servers/beta/tree?')).length,1);
  f.click('#project-select');
  f.click('#working-folder-picker [data-start-server="readonly"]');
  await f.flush();
  assert.ok(api.calls.some(c=>c.path.includes('/servers/readonly/tree?')));
  assert.ok(!api.calls.some(c=>c.path.endsWith('/servers/readonly/terminals')));
});

test('Git page progress cannot extend the absolute server deadline, then reuses the completed index',async t=>{
  const pages=[Promise.withResolvers<void>(),Promise.withResolvers<void>()];
  let reads=0;
  class PagedApi extends WorkbenchApi {
    override async request<T>(method:string,path:string,body?:unknown):Promise<T> {
      if (!path.includes('/repositories')) return super.request<T>(method,path,body);
      const n=reads++;
      if (n>0) await pages[n-1]!.promise;
      return {rootPath:'/alpha',entries:n===2 ? [{name:'last',path:'/alpha/last',kind:'directory'}] : [],
        truncated:false,nextCursor:n<2 ? 'next'+n : undefined} as T;
    }
  }
  const f=await setup(t,new PagedApi(),undefined,'#view=home');
  const loading=f.root.querySelector<HTMLElement>('#workbench-loading')!;
  const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()});
  f.click('#native-start [data-start-server="alpha"]');
  await flush();
  assert.equal(reads,2);
  await f.app.refresh();
  assert.ok(f.root.querySelector<HTMLElement>('.control-room-interface')!.inert);
  t.mock.timers.tick(20_000);
  assert.equal(loading.hidden,false);
  pages[0]!.resolve();
  await flush();
  assert.equal(reads,3);
  t.mock.timers.tick(10_000);
  assert.equal(loading.hidden,true);
  pages[1]!.resolve();
  await flush();
  assert.equal(loading.hidden,true);
  f.click('[data-activity="git"]');
  assert.match(f.root.querySelector('.wb-repositories')!.textContent!,/last/);
  assert.equal(reads,3);
});

test('Git releases a stalled spinner and shares the pending scan with the sidebar',async t=>{
  const page=Promise.withResolvers<void>();
  let reads=0;
  class StalledApi extends WorkbenchApi {
    override async request<T>(method:string,path:string,body?:unknown):Promise<T> {
      if (path.includes('/repositories')) {
        reads++;
        await page.promise;
      }
      return super.request<T>(method,path,body);
    }
  }
  const f=await setup(t,new StalledApi(),undefined,'#view=home');
  const loading=f.root.querySelector<HTMLElement>('#workbench-loading')!;
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()});
  f.click('#native-start [data-start-server="alpha"]');
  await new Promise<void>(resolve=>setImmediate(resolve));
  t.mock.timers.tick(2999);
  assert.equal(loading.hidden,false);
  assert.ok(!loading.querySelector('button'));
  t.mock.timers.tick(1);
  f.click('#workbench-loading .server-enter');
  assert.equal(loading.hidden,true);
  f.click('[data-activity="git"]');
  page.resolve();
  await new Promise<void>(resolve=>setImmediate(resolve));
  assert.equal(reads,1);
  assert.match(f.root.querySelector('.wb-repositories')!.textContent!,/Nessun repository/);
});
