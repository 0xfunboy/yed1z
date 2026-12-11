import test from 'node:test';
import assert from 'node:assert/strict';
import {FixtureApi,setup} from './fixtures/control-room.ts';

class MissionApi extends FixtureApi {
    constructor(native=false) {
        super();this.native=native;
        Object.assign(this.state.providers.find(provider=>provider.id==='gemrouter')!,{kind:'antigravity'});
        Object.assign(this.state.accounts.find(account=>account.id==='work')!,{hasSecret:false,nativeProfile:'isolated',teamSubscription:true,canConfigureIsolatedMissions:true,quota:undefined});
    }
    override async request<T>(method:string,path:string,body?:unknown):Promise<T> {
        if(path==='/api/accounts/work/isolated-missions') {
            this.calls.push({method,path,body});
            return {eligible:[{id:'u1',name:'Funboy',role:'admin'},{id:'u2',name:'Cooper',role:'operator'}],userIds:['u1'],revision:4,eligibleNow:true,bindingCurrent:true} as T;
        }
        return super.request<T>(method,path,body);
    }
}
for(const native of [false,true])test(`mission grants use a separate administrative dialog with revision and explicit users (${native?'editor shell':'web shell'})`,async t=>{
    const api=new MissionApi(native),{root,flush,dom}=await setup(t,api,undefined,'#view=connections');
    const button=[...root.querySelectorAll<HTMLButtonElement>('button')].find(button=>button.textContent==='Missioni isolate');assert.ok(button);button.click();await flush();
    const dialog=root.querySelector<HTMLDialogElement>('dialog[open]')!;assert.match(dialog.textContent ?? '',/solo la quota inclusa/);
    const checks=dialog.querySelectorAll<HTMLInputElement>('fieldset input[type=checkbox]');assert.equal(checks.length,2);assert.equal(checks[0].checked,true);assert.equal(checks[1].checked,false);
    checks[1].checked=true;checks[1].dispatchEvent(new dom.window.Event('change',{bubbles:true}));
    dialog.querySelector('form')!.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await flush();
    assert.deepEqual(api.calls.find(call=>call.method==='POST' && call.path.endsWith('/isolated-missions'))?.body,{userIds:['u1','u2'],expectedRevision:4});
});
test('an operator cannot open the grant management surface from a forged presentation flag',async t=>{
    const api=new MissionApi();api.state.user.role='operator';
    const {root}=await setup(t,api,undefined,'#view=connections');
    assert.ok(![...root.querySelectorAll('button')].some(button=>button.textContent==='Missioni isolate'));
});
