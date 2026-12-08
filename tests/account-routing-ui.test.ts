import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import type {Bootstrap,ModelRoute} from '../src/contracts.ts';
import {renderAccountRoutingSettings} from '../web/account-routing-settings.ts';
import {ApiError,type ClientApi} from '../web/api.ts';
import {updateAccountRoutingPolicy} from '../src/account-routing-settings.ts';

test('account settings compare owners and delegates, preserve measurements, and recover from a two-editor conflict',async()=>{
    const dom=new JSDOM('<main></main>');
    try {
        const doc=dom.window.document, body=doc.querySelector('main')!;
        const at=new Date().toISOString();
        const state: Partial<Bootstrap>={nodes:[],resourceGroups:[],user:{id:'u1',name:'Tester',role:'operator',createdAt:at},
            accounts:[
                {id:'one',shared:true,ownerId:'u1',providerId:'src',label:'First',hasSecret:true,status:'ready',quota:{source:'provider',observedAt:at,remainingRequests:12}},
                {id:'two',shared:true,ownerId:'other',providerId:'src',label:'Delegated',hasSecret:true,status:'ready'}],
            providers:[{id:'src',kind:'openai-compatible',label:'API',enabled:true,createdAt:at,ownerId:'u1',nodeIds:[],resourceGroupIds:[]}],
            models:['one','two'].map(accountId=>({id:'r-'+accountId,accountId,providerId:'src',model:'sonnet',label:'Sonnet',enabled:true,nodeIds:[],resourceGroupIds:[],capabilities:['chat']}))};
        const route=state.models![0];
        let calls=0;
        const api: Pick<ClientApi,'request'>={async request<T>(method,path,b){
            assert.deepEqual([method,path],['PATCH','/api/models/r-one/account-routing']);calls++;
            if (calls===1){route.accountRouting=updateAccountRoutingPolicy(undefined,{expectedRevision:0,priority:65,reservePercent:5,estimate:null});throw new ApiError('Stale',409,'POLICY_CONFLICT');}
            route.accountRouting=updateAccountRoutingPolicy(route.accountRouting,b);return route.accountRouting as T;
        }};
        renderAccountRoutingSettings(body,api as ClientApi,()=>state as Bootstrap,async()=>{},'en');
        assert.match(body.textContent!,/First/);assert.match(body.textContent!,/Delegated/);assert.match(body.textContent!,/12 requests/);
        assert.equal(body.querySelectorAll('[data-account-policy]').length,1);
        const click=(label:string)=>Array.from(body.querySelectorAll('button')).find(b=>b.textContent===label)!.click();
        click('Edit rule'); assert.equal(body.querySelector<HTMLInputElement>('input')!.value,'50');
        click('Save rule'); await new Promise(resolve=>setImmediate(resolve));
        assert.match(body.querySelector('[role="alert"]')!.textContent!,/Another window/);
        click('Load current rule');await new Promise(resolve=>setImmediate(resolve));
        click('Edit rule'); const fields=body.querySelectorAll<HTMLInputElement>('input');
        assert.equal(fields[0].value,'65');
        fields[0].value='85';fields[2].value='50';fields[2].dispatchEvent(new dom.window.Event('input',{bubbles:true}));
        assert.ok(fields[3].required && fields[3].value);
        click('Save rule');await new Promise(resolve=>setImmediate(resolve));assert.equal(route.accountRouting?.priority,85);
        assert.equal(route.accountRouting?.estimate?.remainingPercent,50);assert.match(body.textContent!,/12 requests/);
    }finally{dom.window.close();}
});
