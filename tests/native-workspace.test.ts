import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureApi, setup } from './fixtures/control-room.ts';

test('native workspace delegates fixed IDE views and contextual portal links without loading filesystem or gateway Git credentials',async t=>{
  const api=new FixtureApi();api.native=true;const actions:unknown[]=[];
  Object.assign(api,{ideSurfaces:async()=>['explorer','sourceControl','remoteExplorer'].map(surface=>({surface,available:true})),
    openIdeSurface:async(surface:string)=>{actions.push(surface);},openControlRoom:async(link:unknown)=>{actions.push(link);}});
  const f=await setup(t,api);f.click('[data-view="workspace"]');await f.flush();
  assert.ok(f.root.querySelector('.native-workspace'));assert.equal(f.root.querySelector('.workspace-git'),null);
  for(const text of ['Apri Explorer di VS Code','Apri Source Control di VS Code','Apri Remote Explorer di VS Code','Gestisci server nel portale','Gestisci Git remoto nel portale']){f.buttonText(text).click();await f.flush();}
  assert.deepEqual(actions,['explorer','sourceControl','remoteExplorer',{view:'servers',projectId:'p1'},{view:'workspace',projectId:'p1'}]);
  assert.equal(api.calls.some(c=>c.path.includes('/git')||c.path.includes('/tree')||c.path.includes('/files')),false);
});

test('native IDE availability can be retried after an extension activates or the host check fails',async t=>{
  const api=new FixtureApi();api.native=true;let available=false,fail=true,requests=0;
  Object.assign(api,{ideSurfaces:async()=>{requests++;if(fail)throw Error('host temporarily unavailable');return [{surface:'remoteExplorer',available,reason:'command-unavailable'}];},openIdeSurface:async()=>{}});
  const f=await setup(t,api);f.click('[data-view="workspace"]');await f.flush();
  const remote=f.buttonText('Apri Remote Explorer di VS Code');assert.equal(remote.disabled,true);
  assert.match(f.root.querySelector('.native-workspace [role="status"]')!.textContent!,/Aggiorna viste/);
  fail=false;f.buttonText('Aggiorna viste dell’editor').click();await f.flush();assert.equal(remote.disabled,true);assert.doesNotMatch(remote.title,/command-unavailable/);
  available=true;f.buttonText('Aggiorna viste dell’editor').click();await f.flush();assert.equal(remote.disabled,false);assert.equal(requests,3);
});

test('native project view shows the actual editor folder paths even when the workspace display name differs',async t=>{
  const api=new FixtureApi();api.native=true;
  Object.assign(api,{onHost(handler:(value:unknown)=>void){handler({host:'Remote SSH',machine:'editor-machine',workspace:'friendly.code-workspace',folders:[{name:'checkout',path:'/srv/team/existing-checkout',scheme:'file'}]});return()=>{};}});
  const f=await setup(t,api);f.click('[data-view="workspace"]');await f.flush();
  const panel=f.root.querySelector('.native-workspace')!;assert.match(panel.textContent!,/editor-machine · \/srv\/team\/existing-checkout/);
  assert.equal(api.calls.some(c=>c.method!=='GET'&&c.path.includes('/workspace/')),false);
});
