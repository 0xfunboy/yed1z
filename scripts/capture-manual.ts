/** Extract real UI screenshots using a disposable coordinator, project and Git checkout.
 * Set YED1Z_PLAYWRIGHT_ROOT and optionally YED1Z_BROWSER_EXECUTABLE, then run after build.
 * No external calls, production store, OAuth profile, GPU or Git credentials are used.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { WorkspaceGit } from '../src/workspace-git.ts';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import type { AgentTask, Conversation, Project, Run } from '../src/contracts.ts';
import { buildRoot, sourceRoot } from './build-root.ts';

const qa = createRequire(import.meta.url)(process.env.YED1Z_PLAYWRIGHT_ROOT || 'playwright');
const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-guide-'));
const output = path.resolve(process.env.YED1Z_GUIDE_IMAGES ?? path.join(sourceRoot, 'web/manual-images'));
let app: Application | undefined, browser: any;
try {
  const workspaceRoot = path.join(directory,'projects'), workspace = 'atlas';
  const checkout = path.join(workspaceRoot, workspace);
  await mkdir(checkout,{recursive:true}); await mkdir(output,{recursive:true});
  const git = (...args: string[]) => execFileSync('git', ['-C',checkout, ...args], {stdio:'pipe'});
  git('init','--initial-branch=main'); await writeFile(path.join(checkout,'README.md'),'# Atlas\n');
  git('add','README.md');git('-c','user.name=Guide fixture','-c','user.email=guide@localhost','commit','-m','Create Atlas');
  git('remote','add','origin','https://github.com/example/atlas.git');
  const hydrogen={model:'gemini-4-hydrogen',label:'Gemini 4 Hydrogen',capabilities:['chat','tools']};
  const config={...defaultConfig(),port:0,cliAndLocalOnly:true,isolatedAntigravityText:true,providers:[
    {id:'atlas-primary',kind:'openai-compatible' as const,label:'Qwen locale',enabled:true,resourceGroupIds:[],nodeIds:[],tag:'local' as const,baseUrl:'http://127.0.0.1:1/v1',models:[{model:'qwen-local',label:'Qwen locale',capabilities:['chat']}]},
    {id:'atlas-acp',kind:'antigravity' as const,label:'Antigravity CLI',enabled:true,resourceGroupIds:[],nodeIds:[],models:[hydrogen]},
    {id:'atlas-strix',kind:'openai-compatible' as const,label:'Dual Strix',enabled:true,resourceGroupIds:[],nodeIds:['atlas-node'],tag:'local' as const,baseUrl:'http://127.0.0.1:1/v1',models:[{model:'qwen38-uncensored-gufo',label:'Qwen · Dual Strix',capabilities:['chat','tools']}]}
  ],nodes:[{id:'atlas-node',label:'Coordinator',kind:'strix' as const,capabilities:['execution']}],links:[],resourceGroups:[],
  targets:[{id:'atlas-target',nodeId:'atlas-node',kind:'local' as const,label:'Coordinator',workspaceRoot,commands:[]}]};
  app = new Application({directory:path.join(directory,'state'),config,staticDir:path.join(buildRoot,'dist/web'),complete:async()=>{throw Error('Unexpected inference');}});
  const { user,token }=app.store.createUser('Operatore Atlas','operator'); app.catalog.seed(user);
  const models=app.catalog.models(user), primary=models.find(m=>m.providerId==='atlas-primary')!, coder=models.find(m=>m.providerId==='atlas-acp')!, reviewer=models.find(m=>m.providerId==='atlas-strix')!;
  assert(primary && coder && reviewer);
  // Availability in these images is fixture data, never a measurement of an account.
  app.store.put('model',{...coder,enabled:true,discoveryStatus:'present'});
  const createdAt='2026-11-01T09:35:00Z',updatedAt=createdAt;
  const project=app.store.put<Project>('project',{id:'atlas-project',name:'Atlante',description:'Progetto dimostrativo per il manuale.',ownerId:user.id,memberIds:[],routes:{primary:primary.id,coder:coder.id,reviewer:reviewer.id},workspace,targetId:'atlas-target',verifyRecipeIds:[],createdAt,updatedAt});
  const runId='atlas-run';
  const conversation=app.store.put<Conversation>('conversation',{id:'atlas-thread',projectId:project.id,ownerId:user.id,title:'Guida del progetto Atlante',createdAt,updatedAt,messages:[{id:'atlas-request',role:'user',text:'Prepara la guida di avvio e verifica i riferimenti.',status:'complete',createdAt,runId}]});
  const tasks:AgentTask[]=[{id:'atlas-task',role:'coder',label:'Scrivere la guida',routeId:coder.id},{id:'atlas-review',role:'reviewer',label:'Verificare i riferimenti',routeId:reviewer.id}].map((task,index)=>({...task,role:task.role as AgentTask['role'],runId,instruction:task.label,status:'succeeded',attempt:1,dependencies:index?['atlas-task']:[],evidenceIds:[]}));
  app.store.put<Run>('run',{id:runId,projectId:project.id,conversationId:conversation.id,ownerId:user.id,goal:'Guida di avvio del progetto Atlante',routeId:primary.id,mode:'mission',intent:'work',status:'succeeded',phase:'Verificata',tasks,iteration:1,maxIterations:2,maxParallel:1,budget:{callsUsed:3,outputTokensUsed:160,maxModelCalls:8,maxOutputTokens:4096},permissions:{write:true,commands:false,deploy:false},createdAt,updatedAt});
  app.store.put('evidence',{id:'atlas-evidence',ownerId:user.id,projectId:project.id,runId,kind:'review',title:'Riferimenti verificati',ok:true,output:'Esempio del manuale.',createdAt});
  app.store.emit({type:'run.completed',text:'Guida e riferimenti controllati.',ownerId:user.id,projectId:project.id,runId});
  app.store.put('git-profile',{id:'atlas-git',ownerId:user.id,label:'Atlas · lavoro',origin:'https://github.com',username:'atlas-docs',hasCredential:false});
  app.store.put('git-profile',{id:'atlas-git-personal',ownerId:user.id,label:'Personale',origin:'https://github.com',username:'atlas-personal',hasCredential:false});
  new WorkspaceGit(app.store,config,async()=>{}).select(user,project,'atlas-git');
  const origin='http://127.0.0.1:'+await app.listen();
  browser=await qa.chromium.launch({...(process.env.YED1Z_BROWSER_EXECUTABLE? {executablePath:process.env.YED1Z_BROWSER_EXECUTABLE}:{}),headless:true,args:['--disable-dev-shm-usage']});
  const context=await browser.newContext({viewport:{width:1360,height:960},deviceScaleFactor:1,colorScheme:'dark',reducedMotion:'reduce',locale:'it-IT'});
  await context.route('**/*',(route:any)=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await context.newPage();page.setDefaultTimeout(7000);
  await page.goto(origin+'/control#project='+project.id+'&conversation='+conversation.id+'&run='+runId+'&view=control');
  await page.locator('#guest-login-btn').click();
  await page.getByPlaceholder('Chiave personale del gateway').fill(token);
  await page.locator('.login-dialog').getByRole('button',{name:'Accedi',exact:true}).click();
  await page.locator('#message-input').waitFor({state:'visible'});
  const cdp=await context.newCDPSession(page);
  async function capture(id:string,selector:string,maxHeight:number) {
    const node=page.locator(selector).first();await node.waitFor({state:'visible'});
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));});
    const box=await node.boundingBox();assert(box);
    const clip={x:Math.max(0,box.x),y:Math.max(0,box.y),width:Math.floor(Math.min(box.width,1360-Math.max(0,box.x))),height:Math.floor(Math.min(box.height,maxHeight,960-Math.max(0,box.y))),scale:1};
    assert(clip.height>100 && clip.width>240);
    const image=await cdp.send('Page.captureScreenshot',{format:'webp',quality:87,clip});
    await writeFile(path.join(output,'guide-'+id+'.webp'),Buffer.from(image.data,'base64'));
    process.stdout.write(id+' '+clip.width+' × '+clip.height+'\n');
  }
  async function view(id:string){await page.goto(origin+'/control#project='+project.id+'&conversation='+conversation.id+'&run='+runId+'&view='+id);}
  await view('models');await page.locator('#catalog-search').fill('hydrogen');
  await page.locator('.catalog-toolbar').waitFor();await capture('models','#page-view',600);
  await view('connections');await page.getByRole('button',{name:'Collega un account',exact:true}).click();
  await page.locator('[data-preset="claude-cli"]').click();await capture('connections','dialog[open]',595);
  await page.keyboard.press('Escape');await view('workspace');
  await page.getByText('Account per la sincronizzazione',{exact:true}).click();
  await page.getByText('Aggiungi un account Git',{exact:true}).click();
  await capture('workspace','.workspace-git',690);
  await view('agents');await page.locator('.agent-roster').waitFor();
  await capture('agents','#page-view',570);
  await view('journey');await page.locator('.journey-run-heading').waitFor();
  await capture('journey',':is(.journey-main, .journey-inspector):has(.journey-run-heading)',525);
  if (process.env.YED1Z_GUIDE_CHECK === '1') {
    await view('manual');
    const manual = page.locator('.product-manual');
    for (const id of ['catalog','api-account','project','agents','journey']) {
      await manual.locator('.guide-index button[data-topic="' + id + '"]').click();
      const img = manual.locator('.guide-zoom img');
      assert(await img.evaluate(async (node:HTMLImageElement) => { await node.decode(); return node.naturalWidth > 240; }));
    }
    await manual.locator('.guide-zoom span').click();await page.keyboard.press('Escape');
    await manual.locator('dialog').waitFor({state:'detached'});
    await manual.locator('.guide-mark').nth(1).click();
    assert.match(await manual.locator('.guide-mark-text').innerText(),/^2\./);
    await manual.getByRole('searchbox').fill('fast-forward');
    assert.equal(await manual.locator('.guide-article h3').innerText(),'Sincronizzare un repository');
    await manual.getByRole('searchbox').fill('zzxy123');
    assert(await manual.locator('.guide-article').isHidden());
    await manual.getByRole('searchbox').fill('');
    await manual.locator('.guide-reference summary').click();
    await manual.locator('.guide-reference-search').fill('/git/sync');
    assert.match(await manual.locator('.guide-reference-list').innerText(),/POST \/api\/projects/);
    const health=await fetch(origin+'/health').then(response=>response.json()) as {version:string};
    const isRc1=health.version==='1.0.0-rc.1';
    const statuses:Record<string,number>={};
    for (const endpoint of ['/api/projects/'+project.id+'/git','/api/me/position','/api/runs/'+runId+'/context','/api/projects/'+project.id+'/drafts/new']) {
      const res=await fetch(origin+endpoint,{headers:{Authorization:'Bearer '+token}});
      statuses[endpoint]=res.status;
      assert.equal(res.status, endpoint.endsWith('/git') || !isRc1 ? 200 : 404, endpoint);
      await res.arrayBuffer();
    }
    await manual.locator('.guide-reference-search').fill('/api/me/position');
    if(isRc1){
      assert.equal(await manual.locator('.guide-ref-row').count(),0);
      await manual.locator('.guide-ref-scope input').check();
    }
    assert.match(await manual.locator('.guide-reference-list').innerText(),/GET \/api\/me\/position/);
    process.stdout.write('Verified reference against '+health.version+' '+JSON.stringify(statuses)+'\n');
    await manual.locator('.guide-reference summary').click();
    await page.setViewportSize({width:360,height:780});
    assert(await manual.locator('.guide-mobile-index').isVisible());
    const overflowing = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    assert.equal(overflowing,false);
    process.stdout.write('Manual in Chromium: all five screenshots decoded; zoom, search, empty result, API reference and narrow layout passed.\n');
  }
} finally { await browser?.close();await app?.close();await rm(directory,{recursive:true,force:true}); }
