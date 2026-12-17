import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from './fixtures/control-room.ts';
import { studioContext } from '../src/studio/context.ts';
import { recipes } from '../src/studio/recipes.ts';
import { showStudio } from '../web/chat/studio.ts';
import type { ClientApi } from '../web/api.ts';

test('Studio titles and recent receipts carry the topic across turns without reading assistant prose',()=>{
    for(const recipe of recipes) assert.ok(studioContext('Crea '+recipe.title, [], 'new'));
    const message={role:'assistant' as const,id:'answer',createdAt:'',text:'Game Studio',runId:'past'};
    assert.equal(studioContext('continua',[message],'new'),false);
    const receipt={...message,actions:[{title:'studio_manifest'}]};
    assert.ok(studioContext('continua',[receipt],'new'));
    assert.equal(studioContext('continua',[receipt],'past'),false);
    assert.equal(studioContext('continua',[receipt,...Array(4).fill({...message,role:'user',text:'Scrivi un romanzo'})],'new'),false);
});

test('Studio displays the Windows destination separately and filters every model group across refreshes',async t=>{
    const dom=new JSDOM('<dialog open><div></div></dialog>');
    t.after(()=>dom.window.close());
    const dialog=dom.window.document.querySelector('dialog') as HTMLDialogElement;
    const body=dialog.querySelector('div')!;
    const catalog={recipes:[],mcp:['studio_manifest'],nodes:[{name:'Server-Prod-GPU',backend:'CUDA',profileGpu:'RTX 3090',status:'online'}],inference:[
        {name:'Orion',nodes:['Server-Prod-GPU'],source:'local',capabilities:['vision'],status:'busy'},
        {name:'Other',origin:'endpoint',source:'openai-compatible',capabilities:['chat'],status:'unknown'},
        {name:'Aurora',source:'cloud',capabilities:['chat'],status:'available'}
    ],media:[{modelId:'mesh-recipe',name:'Shape',types:['mesh.from_image'],node:'02-EVO-X3'}]};
    const api={request:async()=>catalog} as unknown as ClientApi;
    const path='C:\\Games\\Studio & docs';
    showStudio(dialog,body,api,false,()=>true,{kind:'editor',machine:'WORK',path});
    await Promise.resolve();
    assert.equal(body.querySelector('.studio-workspace code')?.textContent,path);
    assert.match(body.querySelector('.studio-workspace strong')!.textContent!,/Windows.*WORK/);
    const search=(value:string)=>{
        const input=body.querySelector<HTMLInputElement>('#studio-filter')!;
        input.value=value;
        input.dispatchEvent(new dom.window.Event('input'));
        return [...body.querySelectorAll('details[open] .studio-model:not([hidden]) strong')].map(e=>e.textContent);
    };
    assert.deepEqual(search('gpu vision'),['Orion']);
    assert.deepEqual(search('rtx 3090'),['Orion']);
    assert.deepEqual(search('cuda'),['Orion']);
    assert.deepEqual(search('endpoint'),['Other']);
    assert.deepEqual(search('cloud'),['Aurora']);
    assert.deepEqual(search('aurora'),['Aurora']);
    assert.deepEqual(search('mesh-recipe'),['Shape']);
    body.querySelector<HTMLButtonElement>('[data-studio-refresh]')!.click();
    await Promise.resolve();
    assert.equal(body.querySelector<HTMLInputElement>('#studio-filter')!.value,'mesh-recipe');
    assert.deepEqual(search(''),['Orion','Shape']);
    assert.deepEqual(search('unknown'),[]);
    assert.match(body.textContent!,/Nessun modello corrispondente/);
    body.replaceChildren();
    showStudio(dialog,body,api,true,()=>true,{kind:'missing',notice:'Open on connected PC',path});
    await Promise.resolve();
    assert.ok(!body.textContent?.includes(path));
    assert.match(body.textContent!,/Open on connected PC/);
});
