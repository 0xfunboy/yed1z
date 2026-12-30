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
    const catalog={recipes:[],mcp:['studio_manifest'],nodes:[{name:'Accelerator-GPU',backend:'CUDA',profileGpu:'RTX 3090',status:'online'}],inference:[
        {name:'Orion',nodes:['Accelerator-GPU'],source:'local',capabilities:['vision'],status:'busy'},
        {name:'Other',origin:'endpoint',source:'openai-compatible',capabilities:['chat'],status:'unknown'},
        {name:'Aurora',source:'cloud',capabilities:['chat'],status:'available'}
    ],media:[{modelId:'mesh-recipe',name:'Shape',types:['mesh.from_image'],node:'02-COMPUTE'}]};
    const api={request:async()=>catalog} as unknown as ClientApi;
    const path='C:\\Games\\Studio & docs';
    showStudio(dialog,body,api,false,()=>true,{kind:'editor',machine:'WORK',path});
    await Promise.resolve();
    assert.equal(body.querySelector('.studio-workspace code')?.textContent,path);
    assert.match(body.querySelector('.studio-workspace strong')!.textContent!,/Windows.*WORK/);
    assert.deepEqual([...body.querySelectorAll('.catalog-category')].map(e=>e.textContent),['Chat e codice','Studio creativo']);
    assert.equal(body.querySelectorAll('.studio-models details[open]').length,0);
    const groups=body.querySelectorAll<HTMLDetailsElement>('.studio-models details');
    assert.match(groups[0].querySelector('summary')!.textContent!,/Accelerator-GPU.*1.*[Oo]ccupat/);
    assert.match(groups[3].querySelector('summary')!.textContent!,/Modelli 3D e rigging · 02-COMPUTE/);
    assert.equal(groups[3].querySelector('.model-group-count')!.textContent,'1');
    groups[0].open=groups[3].open=true;
    const search=(value:string)=>{
        const input=body.querySelector<HTMLInputElement>('#studio-filter')!;
        input.value=value;
        input.dispatchEvent(new dom.window.Event('input'));
        return [...body.querySelectorAll('details[open] .studio-model:not([hidden]) strong')].map(e=>e.textContent);
    };
    assert.deepEqual(search('gpu vision'),['Orion']);
    assert.deepEqual(search('analisi immagini'),['Orion']);
    assert.equal(body.querySelectorAll('.catalog-category:not([hidden])').length,1);
    assert.deepEqual(search('rtx 3090'),['Orion']);
    assert.deepEqual(search('cuda'),['Orion']);
    assert.deepEqual(search('endpoint'),['Other']);
    assert.deepEqual(search('cloud'),['Aurora']);
    assert.deepEqual(search('aurora'),['Aurora']);
    assert.deepEqual(search('studio 3d 02-compute'),['Shape']);
    assert.deepEqual(search('mesh.from_image'),['Shape']);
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
    assert.match(body.textContent!,/Chat and code.*Creative studio.*3D models and rigging/);
});

test('Studio orders public machines and providers, then refreshes creative groups without merging job counts',async t=>{
    const dom=new JSDOM('<dialog open><div></div></dialog>');
    t.after(()=>dom.window.close());
    const dialog=dom.window.document.querySelector('dialog') as HTMLDialogElement;
    const body=dialog.querySelector('div')!;
    const nodes=['01-COMPUTE','02-COMPUTE'];
    const catalog={
        recipes:[],mcp:[],
        nodes:nodes.map(name=>({name,backend:'Strix Halo',status:'unknown'})),
        inference:[
            ...['antigravity','codex','claude-cli'].map(source=>({name:source,source,capabilities:['chat'],status:'unknown'})),
            {name:'Orion',nodes:['Accelerator-GPU'],source:'local',capabilities:['vision'],status:'available'},
            {name:'Duo',nodes,source:'local',capabilities:['chat'],status:'busy',queued:1},
        ],
        media:[{modelId:'motion',types:['video.generate'],node:nodes[1],queued:2}]
    };
    const api={request:async()=>catalog} as unknown as ClientApi;
    showStudio(dialog,body,api,false,()=>true);
    await Promise.resolve();
    const visible=()=>[...body.querySelectorAll('details:not([hidden]) summary')].map(e=>e.textContent!.split(' · ')[0]);
    assert.deepEqual(visible(),['Dual Strix','Accelerator-GPU','Claude Code','Codex','Antigravity','Video']);
    const input=body.querySelector<HTMLInputElement>('#studio-filter')!;
    input.value='evo02';
    input.dispatchEvent(new dom.window.Event('input'));
    assert.deepEqual(visible(),['Dual Strix','Video']);
    catalog.media.push({modelId:'tiles',types:['image.texture','image.generate'],node:nodes[1],queued:2});
    body.querySelector<HTMLButtonElement>('[data-studio-refresh]')!.click();
    await Promise.resolve();
    assert.deepEqual(visible(),['Dual Strix','Immagini e texture','Video']);
    assert.equal(body.querySelectorAll('[data-model-id="tiles"]').length,1);
    assert.match(body.querySelector('[data-model-id="tiles"]')!.textContent!,/2 in coda/);
    assert.ok(body.querySelector('[data-model-id="tiles"]')!.closest('details[open]'));
});
