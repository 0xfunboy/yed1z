import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Application } from '../src/server.ts';
import { defaultConfig, type Config } from '../src/config.ts';
import type { Account, AgentTask, Approval, Conversation, ModelRoute, Project, Provider, Run } from '../src/contracts.ts';
import type { Completion } from '../src/orchestrator.ts';
import type { InferenceRequest, InferenceResult, ToolCall } from '../src/adapters/types.ts';
import { effectiveTaskRole, getTeamProfile, READ_TOOLS, updateTeamProfile, WRITE_TOOLS } from '../src/team-profile.ts';
import type { RoleDefinition } from '../src/team-contracts.ts';
import { id, now } from '../src/util.ts';
import { Store } from '../src/store.ts';
import { assertRunRevision, replaceRunGrants } from '../src/run-access.ts';
import type { searchWeb } from '../src/web-search.ts';
import { publicDocumentTransport } from '../src/public-web-fetch.ts';

const reply = (text: string, toolCalls: ToolCall[] = []): InferenceResult => ({ text, toolCalls,
    usage: { inputTokens: 10, outputTokens: 10 }, finishReason: toolCalls.length ? 'tool_calls' : 'stop',
    metrics: {totalMs: 1, sources:{usage:'provider',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}}, quota:{state:'unknown',source:'unknown',observedAt:now()} });
const roleOf = (request: InferenceRequest) => request.messages.find(message => message.role === 'system')?.content.match(/Your role: ([a-z]+)/u)?.[1];
const review = () => reply('{"approved":true,"issues":[],"summary":"Fixture inspected the candidate","methodCandidate":null}');

async function fixture(t: test.TestContext, complete: Completion, options: { git?: boolean; verification?: string; webSearch?:typeof searchWeb; cli?:boolean } = {}) {
    const root = await mkdtemp(path.join(os.tmpdir(), 'yed1z-rc6-team-'));
    const workspace = path.join(root, 'workspace');
    await mkdir(workspace);
    if (options.git) {
        execFileSync('git', ['init', '-q'], {cwd:workspace});
        execFileSync('git', ['config','user.name','Fixture'], {cwd:workspace});
        execFileSync('git', ['config','user.email','fixture@localhost'], {cwd:workspace});
        await writeFile(path.join(workspace,'base.txt'),'initial\n');
        execFileSync('git',['add','base.txt'],{cwd:workspace});
        execFileSync('git',['commit','-qm','base'],{cwd:workspace});
    }
    const config: Config = { ...defaultConfig(), port:0, telemetryIntervalMs:300000, links:[],
        nodes:[{id:'node',label:'Fixture host',kind:'server',capabilities:['execution']}],
        resourceGroups:[{id:'inference',label:'Fake inference capacity',nodeIds:[],capacity:8}],
        providers:[{id:'fake',label:'Fake inference',kind:'openai-compatible',baseUrl:'http://127.0.0.1:1/v1',nodeIds:[],resourceGroupIds:['inference'],enabled:true,
            models:['planner','worker','reviewer'].map(model=>({model,label:model,contextWindow:32768,maxOutputTokens:4096,capabilities:['chat','tools']}))}],
        targets:[{id:'target',nodeId:'node',kind:'local',workspaceRoot:workspace,commands:[{id:'verify',label:'Real executable verification',verification:true,
            argv:[process.execPath,'-e',options.verification ?? 'console.log("fixture verified")']}],deployments:[]}] };
    const directory=path.join(root,'state');
    const app=new Application({directory,config,complete,webSearch:options.webSearch});
    t.after(async()=>{await app.close();await rm(root,{recursive:true,force:true});});
    const owner=app.store.createUser('Alice','admin').user;
    app.catalog.seed(owner);
    if(options.cli) {
        // The adapter is injected, but admission uses a real included-only subscription grant.
        const provider=app.store.require<Provider>('provider','fake');
        provider.kind='claude-cli';provider.claudeSubscription=true;
        const seed=config.providers[0];seed.kind='claude-cli';
        seed.claudePersonalProfile={ownerId:owner.id,directory:path.join(root,'isolated-fixture-profile'),identityHash:'synthetic-fixture-identity',extraUsageDisabled:true};
        config.includedUsageOnly=true;config.teamCloudSubscriptions=true;config.inferenceTeamUserIds=[owner.id];
        app.store.put('provider',provider);
        const account=app.store.all<Account>('account').find(item=>item.providerId===provider.id)!;
        account.shared=false;account.configuredDefault=true;account.hasSecret=false;account.status='ready';
        account.isolatedMissionGrant={userIds:[owner.id],grantedBy:owner.id,grantedAt:now(),revision:1,binding:app.catalog.isolatedMissionBinding(provider,account)};
        app.store.put('account',account);
        assert(app.catalog.isolatedMissionAllowed(owner,provider,account));
    }
    const models=Object.fromEntries(app.catalog.models(owner).map(model=>[model.model,model])) as Record<string,ModelRoute>;
    const project:Project={id:id('prj'),ownerId:owner.id,memberIds:[],name:'RC6 team fixture',description:'',targetId:'target',workspace:'.',
        workspaceIsolation:options.git?'git-worktree':'shared',routes:{primary:models.planner.id,coder:models.worker.id,researcher:models.worker.id,reviewer:models.reviewer.id},
        verifyRecipeIds:['verify'],createdAt:now(),updatedAt:now()};
    app.store.put('project',project);
    const conversation=app.store.put<Conversation>('conversation',{id:id('conv'),ownerId:owner.id,projectId:project.id,title:'Team fixture',messages:[],createdAt:now(),updatedAt:now()});
    const configure=(roles:RoleDefinition[],limits:Record<string,number>={})=>updateTeamProfile(app.catalog,owner,project.id,{roles,limits},getTeamProfile(app.store,owner,project.id).version);
    const role=(key:string,authority:'read'|'write'|'review'='read',mayDelegate=false):RoleDefinition=>({id:key,name:key,instructions:'Keep the original user intent and report evidence.',authority,
        modelRouteIds:[models.worker.id],tools:authority==='write'?[...WRITE_TOOLS]:[...READ_TOOLS],maxToolRounds:10,mayDelegate});
    const start=(text='Inspect the configured repository and produce an audit grounded in observations.',input:Record<string,unknown>={})=>app.orchestrator.start(owner,conversation.id,{text,mode:'mission',maxIterations:1,permissions:{write:true,commands:true},...(options.cli?{routing:{strategy:'pinned' as const,fallbackRouteIds:[],automaticFallback:false}}:{}),...input});
    const done=async(run:Run)=>{await app.orchestrator.idle(run.id);return app.store.require<Run>('run',run.id);};
    return {root,workspace,directory,app,owner,models,project,conversation,configure,role,start,done};
}

test('the default mission can replan across many cycles and tasks, respecting subsequent explicit limits',async t=>{
    let reviews = 0;
    const f=await fixture(t, async request=>{
        if (roleOf(request)==='primary') {
            assert.ok(request.messages.some(message=>message.content.includes(`At most ${64-reviews*6} logical tasks`)));
            return reply(JSON.stringify({tasks:Array.from({length:6},(_,i)=>({
                id:'t'+i, title:'Inspect '+i, role:'researcher', instruction:'Inspect bounded unit '+i, dependsOn:[]
            }))}));
        }
        if (roleOf(request)==='reviewer') return ++reviews===7 ? review() :
            reply('{"approved":false,"issues":["Check the next partition"],"summary":"Continue inspection","methodCandidate":null}');
        return reply('Inspected this bounded unit.');
    });
    const run=await f.done(f.start(undefined,{maxIterations:undefined}));
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(run.maxIterations,12);
    assert.equal(reviews,7);
    assert.equal(run.tasks.filter(task=>task.role==='researcher').length,42);
    assert.equal(run.budget.callsUsed,56);
    assert.equal(run.spec?.teamProfile?.limits.maxDurationMs,8*60*60*1000);
    assert.equal(run.spec?.teamProfile?.roles[0]?.maxToolRounds,128);
    const custom = f.configure([{...f.role('analyst'),maxToolRounds:2}],{
        maxTasks:1, maxModelCalls:4, maxOutputTokens:2048, maxDurationMs:60000, maxParallel:1
    });
    const role = {...custom.roles[0],maxToolRounds:undefined};
    const edited = updateTeamProfile(f.app.catalog,f.owner,f.project.id,{roles:[role]},custom.version);
    assert.equal(edited.roles[0]?.maxToolRounds,2);
    assert.deepEqual(edited.limits,custom.limits);
    assert.throws(()=>f.start(undefined,{maxIterations:33}),{code:'TEAM_LIMIT'});
    assert.throws(()=>f.configure([{...f.role('analyst'),maxToolRounds:257}]),{code:'TEAM_LIMIT'});
});

test('team profile is a non-destructive legacy projection, versions edits and rejects privilege escalation',async t=>{
    const f=await fixture(t,async()=>reply('unused'));
    const legacy=getTeamProfile(f.app.store,f.owner,f.project.id);
    assert.equal(legacy.version,0);assert.equal(legacy.source,'legacy');
    assert.equal(f.app.store.require<Project>('project',f.project.id).teamProfile,undefined);
    const profile=f.configure([f.role('designer'),f.role('security','review')]);
    assert.equal(profile.version,1);
    assert.equal(f.app.store.all('team-profile-version').length,1);
    assert.throws(()=>updateTeamProfile(f.app.catalog,f.owner,f.project.id,{roles:[f.role('designer')]},0),{code:'TEAM_VERSION'});
    assert.throws(()=>f.configure([{...f.role('admin'),tools:['write_file']}]),{code:'TEAM_AUTHORITY'});
    assert.throws(()=>f.configure([f.role('designer')],{maxTasks:128,maxModelCalls:129}),{code:'TEAM_BUDGET'});
    const task={roleId:'designer',roleDefinition:profile.roles[0]} as AgentTask;
    const run={projectId:f.project.id} as Run;
    f.configure([f.role('security','review')]);
    assert.throws(()=>effectiveTaskRole(f.app.store,run,task),{code:'TEAM_ROLE_REVOKED'});
});

test('a mission researcher uses the common web action registry while reviewers retain read authority',async t=>{
    const searches:string[]=[];
    const url='https://www.typescriptlang.org/docs/', pages:string[]=[];
    t.mock.method(publicDocumentTransport,'fetch',async input=>{
        assert.equal(String(input),url);pages.push(String(input));
        return {url,response:new Response('Observed compiler documentation from the actual page.',{headers:{'Content-Type':'text/plain'}})};
    });
    const f=await fixture(t,async request=>{
        const role=roleOf(request);
        if(role==='primary')return reply(JSON.stringify({tasks:[{id:'research',title:'Research',role:'analyst',instruction:'Ground the assessment in a public reference.',dependsOn:[]}]}));
        if(role==='reviewer') {
            assert.ok(!request.tools?.some(tool=>['write_file','apply_patch','create_directory','run_command'].includes(tool.name)));
            return review();
        }
        assert.equal(role,'researcher');
        assert.ok(request.tools?.some(tool=>tool.name==='search_web'));
        assert.ok(!request.tools?.some(tool=>tool.name==='write_file'));
        const results=request.messages.filter(message=>message.role==='tool').map(message=>JSON.parse(message.content));
        if(!results.length)return reply('',[{id:'public-reference',name:'search_web',arguments:JSON.stringify({query:'TypeScript compiler reference'})}]);
        if(results.length===1)return reply('',[{id:'read-reference',name:'open_web_source',arguments:JSON.stringify({source:results[0].sources[0].source,evidenceId:results[0].evidenceId})}]);
        assert.equal(results[1].retrieval,'page');assert.match(results[1].excerpt,/Observed compiler documentation from the actual page/);
        return reply('Assessment based on the observed public reference.');
    },{webSearch:async query=>{
        searches.push(query);return {query,provider:'Documentation',observedAt:now(),sources:[{url,title:'TypeScript',excerpt:'Compiler reference index entry.'}]};
    }});
    const profile=f.configure([f.role('analyst')]);
    assert.ok(profile.roles[0].tools.includes('find_files'));
    const run=await f.done(f.start('Assess the technical approach using authoritative evidence.'));
    assert.equal(run.status,'succeeded',run.error);
    assert.deepEqual(searches,['TypeScript compiler reference']);
    assert.deepEqual(pages,[url]);
    const task=run.tasks.find(task=>task.role==='researcher')!;
    assert.ok(task.actions?.some(action=>action.title.startsWith('search_web') && action.status==='succeeded'));
    assert.equal(task.actions?.filter(action=>action.title.startsWith('open_web_source') && action.status==='succeeded').length,1);
    assert.deepEqual(task.actions?.map(item=>item.invocation),[
        'search_web(query="TypeScript compiler reference")', 'open_web_source(source=1, …)',
    ]);
    assert.deepEqual(task.actions?.[0]?.observation,{webSourceCount:1});
    assert.equal(task.actions?.[1]?.observation?.firstLine,1);
});

test('a selected mission writer can search and then write through the same bounded action loop',async t=>{
    const searches:string[]=[];
    const url='https://www.typescriptlang.org/docs/', pages:string[]=[];
    t.mock.method(publicDocumentTransport,'fetch',async input=>{
        assert.equal(String(input),url);pages.push(String(input));
        return {url,response:new Response('Observed module documentation from the actual page.',{headers:{'Content-Type':'text/plain'}})};
    });
    const f=await fixture(t,async request=>{
        if(roleOf(request)==='reviewer') {
            assert.ok(!request.tools?.some(tool=>tool.name==='write_file'));
            return review();
        }
        assert.equal(roleOf(request),'coder');
        const results=request.messages.filter(message=>message.role==='tool').map(message=>JSON.parse(message.content));
        if(!results.length)return reply('',[{id:'writer-research',name:'search_web',arguments:JSON.stringify({query:'TypeScript module reference'})}]);
        if(results.length===1)return reply('',[{id:'writer-read-reference',name:'open_web_source',arguments:JSON.stringify({source:results[0].sources[0].source,evidenceId:results[0].evidenceId})}]);
        assert.equal(results[1].retrieval,'page');assert.match(results[1].excerpt,/Observed module documentation from the actual page/);
        if(results.length===2)return reply('',[{id:'write-report',name:'write_file',arguments:JSON.stringify({path:'report.md',content:'# Verified reference\n'})}]);
        return reply('Report created using the observed reference.');
    },{webSearch:async query=>{
        searches.push(query);return {query,provider:'Documentation',observedAt:now(),sources:[{url,title:'Modules',excerpt:'Module reference index entry.'}]};
    }});
    f.configure([f.role('writer','write')]);
    const run=await f.done(f.start('Create report.md with the verified reference.',{mode:'auto',routeId:f.models.worker.id,useSelectedWorkspaceModel:true}));
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(run.spec?.workspaceWriter,'tools');
    assert.deepEqual(searches,['TypeScript module reference']);
    assert.deepEqual(pages,[url]);
    assert.equal(await readFile(path.join(f.workspace,'report.md'),'utf8'),'# Verified reference\n');
    const task=run.tasks.find(task=>task.role==='coder')!;
    assert.ok(task.actions?.some(action=>action.title.startsWith('search_web')));
    assert.equal(task.actions?.filter(action=>action.title.startsWith('open_web_source') && action.status==='succeeded').length,1);
    assert.equal(task.actions?.filter(action=>action.title==='write_file · report.md' && action.status==='succeeded').length,1);
});

test('a configured read-only role does not acquire new web or filename grants when defaults expand',async t=>{
    const searches:string[]=[];
    const f=await fixture(t,async request=>{
        if(roleOf(request)==='primary')return reply(JSON.stringify({tasks:[{id:'restricted',title:'Restricted',role:'analyst',instruction:'Inspect the assigned input.',dependsOn:[]}]}));
        if(roleOf(request)==='reviewer')return review();
        assert.ok(!request.tools?.some(tool=>['search_web','open_web_source','find_files','write_file'].includes(tool.name)));
        return reply('',[{id:'ungranted-search',name:'search_web',arguments:JSON.stringify({query:'TypeScript reference'})}]);
    },{webSearch:async query=>{searches.push(query);throw new Error('Unapproved tool must not reach network.');}});
    f.configure([{...f.role('analyst'),tools:['read_file']}]);
    const run=await f.done(f.start());
    assert.notEqual(run.status,'succeeded');assert.deepEqual(searches,[]);
    assert.deepEqual(getTeamProfile(f.app.store,f.owner,f.project.id).roles[0].tools,['read_file']);
});

for(const cli of [false,true]) test(`${cli?'CLI mission':'configured JSON transport'} preserves team role eligibility, delegation inventory and strict reviewer reads`,async t=>{
    const observedRoles=new Set<string>();
    const f=await fixture(t,async request=>{
        const role=roleOf(request)!;observedRoles.add(role);
        assert.deepEqual(request.tools,[],'Native engine argument parsing is bypassed only at the declared harness boundary.');
        assert.ok(request.outputSchema);
        const variants=request.outputSchema.anyOf as Array<{properties:{tool?:{enum:string[]}}}>;
        const names=variants.flatMap(item=>item.properties.tool?.enum??[]);
        const observed=request.messages.some(message=>message.content.includes('"workspaceResult"'));
        if(role==='primary')return reply(JSON.stringify({answer:JSON.stringify({tasks:[{id:'write',title:'Write',role:'writer',instruction:'Create exact source bytes.',dependsOn:[]}]})}));
        if(role==='reviewer') {
            assert.ok(names.includes('read_file'));assert.ok(!names.includes('write_file'));
            return observed ? review() : reply(JSON.stringify({tool:'read_file',arguments:{path:'exact.txt'}}));
        }
        assert.equal(role,'coder');
        assert.ok(names.includes('write_file'));assert.ok(names.includes('delegate_task'));
        return reply(JSON.stringify(observed ? {answer:'Implemented and observed.'} : {tool:'write_file',arguments:{path:'exact.txt',content:'Team exact bytes\r\n'}}));
    },{cli});
    if(!cli)for(const model of f.app.config.providers[0].models!)model.harnessToolTransport='json-proposals';
    f.configure([f.role('writer','write',true)]);
    const run=await f.done(f.start('Create exact.txt and verify the source through the assigned team.'));
    assert.equal(run.status,'succeeded',run.error);
    assert.deepEqual([...observedRoles].sort(),['coder','primary','reviewer']);
    assert.equal(await readFile(path.join(f.workspace,'exact.txt'),'utf8'),'Team exact bytes\r\n');
    assert.equal(run.tasks.find(task=>task.role==='coder')?.routeId,f.models.worker.id);
});

test('a CLI mission mounts public research and file tools in the same authorized proposal loop',async t=>{
    const url='https://www.typescriptlang.org/docs/';
    let reads=0;
    t.mock.method(publicDocumentTransport,'fetch',async input=>{
        assert.equal(String(input),url);reads++;
        return {url,response:new Response('Observed public compiler page.',{headers:{'Content-Type':'text/plain'}})};
    });
    const f=await fixture(t,async request=>{
        if(request.webSearch) {
            assert.deepEqual(request.tools,[]);
            assert.equal(request.messages.at(-1)?.content,'TypeScript compiler reference');
            assert.ok(!JSON.stringify(request.messages).includes('Actual private workspace input'));
            request.onWebSearchActivity?.();
            return {...reply('Observed native search fixture.'),webResearch:{query:'TypeScript compiler reference',provider:'Claude' as const,observedAt:now(),sources:[{url,title:'Compiler reference',excerpt:'Public index only.'}]}};
        }
        assert.deepEqual(request.tools,[]);
        assert.ok(request.outputSchema);
        const names=(request.outputSchema.anyOf as Array<{properties:{tool?:{enum:string[]}}}>).flatMap(item=>item.properties.tool?.enum??[]);
        const role=roleOf(request);
        if(role==='primary')return reply(JSON.stringify({answer:JSON.stringify({tasks:[{id:'reference',title:'Reference',role:'analyst',instruction:'Inspect the assigned input and public reference.',dependsOn:[]}]})}));
        const results=request.messages.filter(message=>message.role==='user' && message.content.startsWith('{"workspaceResult":')).map(message=>{
            const observation=JSON.parse(message.content).workspaceResult;return typeof observation==='string'?JSON.parse(observation):observation;
        });
        assert.ok(names.includes('read_file'));assert.ok(names.includes('search_web'));assert.ok(names.includes('open_web_source'));
        assert.ok(!names.includes('write_file'));assert.ok(!names.includes('run_command'));
        if(role==='reviewer')return review();
        if(!results.length)return reply(JSON.stringify({tool:'search_web',arguments:{query:'TypeScript compiler reference'}}));
        if(results.length===1)return reply(JSON.stringify({tool:'open_web_source',arguments:{source:1,evidenceId:results[0].evidenceId}}));
        if(results.length===2)return reply(JSON.stringify({tool:'read_file',arguments:{path:'input.txt'}}));
        assert.match(results[1].excerpt,/Observed public compiler page/);
        assert.match(results[2].output,/Actual private workspace input/);
        return reply(JSON.stringify({answer:'Compared the observed public reference and actual input.'}));
    },{cli:true,webSearch:async query=>({query,provider:'Documentation',observedAt:now(),sources:[{url,title:'Compiler reference',excerpt:'Public index only.'}]})});
    await writeFile(path.join(f.workspace,'input.txt'),'Actual private workspace input\n');
    f.configure([f.role('analyst')]);
    const run=await f.done(f.start('Assess the technical approach using authoritative evidence.'));
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(reads,1);
    const task=run.tasks.find(task=>task.role==='researcher')!;
    const receipts=task.evidenceIds.map(key=>f.app.store.require<any>('evidence',key));
    for(const name of ['search_web','open_web_source','read_file'])assert.ok(receipts.some(receipt=>receipt.title===name && receipt.ok),name);
    assert.ok(!run.operations?.some(operation=>operation.kind==='native'));
});

for(const stage of ['response','approval'] as const) test(`revoking the isolated mission grant during ${stage} prevents a previously proposed write`,async t=>{
    let f:Awaited<ReturnType<typeof fixture>>;
    const revoke=()=>{
        const account=f.app.store.require<Account>('account',f.models.worker.accountId);
        account.isolatedMissionGrant={...account.isolatedMissionGrant!,userIds:[],revision:2};
        f.app.store.put('account',account);
    };
    f=await fixture(t,async request=>{
        if(roleOf(request)==='primary')return reply(JSON.stringify({answer:JSON.stringify({tasks:[{id:'write',title:'Write',role:'writer',instruction:'Create a controlled file.',dependsOn:[]}]})}));
        assert.equal(roleOf(request),'coder');
        if(stage==='response')revoke();
        return reply(JSON.stringify({tool:'write_file',arguments:{path:'revoked.txt',content:'must not exist'}}));
    },{cli:true});
    f.configure([f.role('writer','write')]);
    const started=f.start('Create revoked.txt through the authorized team.',{permissions:{write:stage!=='approval',commands:false}});
    if(stage==='approval') {
        const deadline=Date.now()+5000;
        let approval:Approval|undefined;
        while(!(approval=f.app.store.all<Approval>('approval').find(item=>item.runId===started.id && item.status==='pending'))) {
            assert(Date.now()<deadline,'Expected the real write approval.');
            await new Promise(resolve=>setTimeout(resolve,5));
        }
        revoke();f.app.orchestrator.decide(f.owner,approval.id,true);
    }
    const run=await f.done(started);
    assert.notEqual(run.status,'succeeded');
    await assert.rejects(readFile(path.join(f.workspace,'revoked.txt')),{code:'ENOENT'});
    assert.ok(!run.operations?.some(operation=>operation.state==='succeeded'));
});

test('128 logical tasks complete with a shared configured budget and bounded active workers',async t=>{
    let active=0,peak=0,calls=0;
    const f=await fixture(t,async request=>{
        calls++;
        if(roleOf(request)==='primary') return reply(JSON.stringify({tasks:Array.from({length:128},(_,i)=>({id:'t'+i,title:'Inspect '+i,role:'analyst',instruction:'Inspect bounded unit '+i,dependsOn:[]}))}));
        if(roleOf(request)==='reviewer')return review();
        active++;peak=Math.max(peak,active);
        await new Promise(resolve=>setTimeout(resolve,8));active--;
        return reply('Inspected this bounded unit; no changes.');
    });
    f.configure([f.role('analyst')],{maxTasks:128,maxModelCalls:130,maxOutputTokens:200000,maxParallel:6});
    const started=performance.now();const run=await f.done(f.start(undefined,{maxParallel:6}));
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(run.tasks.filter(task=>task.roleId==='analyst').length,128);
    assert.equal(calls,130);assert(peak<=6&&peak>1);assert.equal(run.budget.callsUsed,130);
    assert.equal(Object.keys(run.taskCallReservations??{}).length,0);
    const first=f.app.orchestrator.taskPage(f.owner,run.id,{limit:32});
    assert.equal(first.items.length,32);assert(first.nextCursor);
    const second=f.app.orchestrator.taskPage(f.owner,run.id,{cursor:first.nextCursor,limit:32});
    assert(!first.items.some(task=>second.items.some(other=>other.id===task.id)));
    const database=await stat(path.join(f.directory,'control.sqlite'));
    t.diagnostic(JSON.stringify({fixture:true,logicalWorkers:128,configuredActive:6,observedPeak:peak,calls,elapsedMs:Math.round(performance.now()-started),databaseBytes:database.size,rssBytes:process.memoryUsage().rss}));
});

test('invalid plans are repaired before effects without consuming a mission iteration',async t=>{
    let plans=0,workers=0;
    const f=await fixture(t,async request=>{
        if(roleOf(request)==='primary')return reply(++plans===1?'invalid plan':JSON.stringify({tasks:[{id:'ok',title:'Audit',role:'researcher',instruction:'Inspect actual workspace',dependsOn:[]}]}));
        if(roleOf(request)==='reviewer')return review();
        workers++;return reply('Checked');
    });
    const run=await f.done(f.start());
    assert.equal(run.status,'succeeded',run.error);assert.equal(plans,2);assert.equal(workers,1);
    assert.equal(run.tasks.filter(task=>task.role==='primary'&&task.status==='failed').length,1);
    assert(f.app.store.all<{title:string}>('evidence').some(item=>item.title==='Diagnostica piano'));
});

test('exhausted plan repair has diagnostics and starts no worker or filesystem mutation',async t=>{
    let calls=0;
    const f=await fixture(t,async()=>{calls++;return reply('not JSON');});
    const run=await f.done(f.start());
    assert.equal(run.status,'failed');assert.equal(calls,3);assert.equal(run.tasks.filter(task=>task.role!=='primary').length,0);
    assert.match(run.error??'',/non è stato ammesso/u);assert.equal(run.operations,undefined);
});

test('runtime delegation is durable, idempotent, budgeted and joins children before the dependent',async t=>{
    let parentCalls=0;const order:string[]=[];
    const f=await fixture(t,async request=>{
        if(roleOf(request)==='primary')return reply(JSON.stringify({tasks:[
            {id:'parent',title:'Parent',role:'lead',instruction:'PARENT_DELEGATE',dependsOn:[]},
            {id:'dependent',title:'Dependent',role:'analyst',instruction:'DEPENDENT_AFTER_CHILD',dependsOn:['parent']}]}));
        if(roleOf(request)==='reviewer')return review();
        const prompt=request.messages.filter(message=>message.role==='user').map(message=>message.content).join('\n');
        if(prompt.includes('PARENT_DELEGATE')) {
            if(parentCalls++===0)return reply('',[{id:id('tool'),name:'delegate_task',arguments:JSON.stringify({idempotencyKey:'child-once',roleId:'analyst',title:'Child',instruction:'CHILD_AUDIT'})}]);
            order.push('parent');return reply('Delegated and yielded.');
        }
        if(prompt.includes('DEPENDENT_AFTER_CHILD')){order.push('dependent');return reply('Combined parent and child reports.');}
        order.push('child');return reply('Child audited the workspace.');
    });
    f.configure([f.role('lead','read',true),f.role('analyst')]);
    let checkedRevision = false;
    f.app.store.events.on('event',event=>{
        if(event.type !== 'task.delegated') return;
        const current=f.app.store.require<Run>('run',event.runId!);
        // Use the run revision saved before the structural mutation, even if
        // the clock returned the same millisecond for both changes.
        assert(current.updatedAt > priorRevision!);
        assert.throws(()=>assertRunRevision(current,f.owner,priorRevision),{code:'RUN_CHANGED'});
        checkedRevision=true;
    });
    let priorRevision:string|undefined;
    // The actual model tool invokes the leaf function directly, so observe its
    // last saved revision at the inference boundary as well.
    const complete=f.app.orchestrator.completion;
    f.app.orchestrator.completion=async request=>{
        const result=await complete(request);
        if(result.toolCalls?.some(call=>call.name==='delegate_task')) priorRevision=[...f.app.orchestrator.active.values()][0].run.updatedAt;
        return result;
    };
    const run=await f.done(f.start());
    assert(checkedRevision);
    assert.equal(run.status,'succeeded',run.error);assert.deepEqual(order,['parent','child','dependent']);
    const child=run.tasks.find(task=>task.label==='Child')!;assert(child.parentTaskId);assert.equal(run.planRevision,2);
    const message=f.app.orchestrator.sendTaskMessage(f.owner,run.id,undefined,{recipientTaskId:child.id,text:'Preserve this decision for the next session.',idempotencyKey:'human-1'});
    assert.equal(f.app.orchestrator.sendTaskMessage(f.owner,run.id,undefined,{recipientTaskId:child.id,text:message.text,idempotencyKey:'human-1'}).id,message.id);
    assert.throws(()=>f.app.orchestrator.sendTaskMessage(f.owner,run.id,undefined,{recipientTaskId:child.id,text:'different',idempotencyKey:'human-1'}),{code:'IDEMPOTENCY_CONFLICT'});
    const reopened=new Store(f.directory,{lock:false});
    try{assert.equal(reopened.require<{text:string}>('task-message',message.id).text,message.text);assert.equal(reopened.require<Run>('run',run.id).tasks.find(task=>task.id===child.id)?.parentTaskId,child.parentTaskId);}finally{reopened.close();}
});

for(const full of [false,true]) test('two local writers use separate worktrees and the combined candidate receives real executable verification, Full Access '+full,{timeout:20000},async t=>{
    let active=0,peak=0;const paths=new Set<string>();
    const f=await fixture(t,async request=>{
        if(roleOf(request)==='primary')return reply(JSON.stringify({tasks:[
            {id:'a',title:'Writer A',role:'developer',instruction:'WRITE_ALPHA',dependsOn:[]},
            {id:'b',title:'Writer B',role:'developer',instruction:'WRITE_BETA',dependsOn:[]}]}));
        if(roleOf(request)==='reviewer')return review();
        if(request.messages.some(message=>message.role==='tool'))return reply('File implemented.');
        active++;peak=Math.max(peak,active);await new Promise(resolve=>setTimeout(resolve,40));active--;
        const alpha=request.messages.some(message=>message.content.includes('WRITE_ALPHA'));
        const file=alpha?'alpha.txt':'beta.txt';paths.add(file);
        return reply('',[{id:id('tool'),name:'write_file',arguments:JSON.stringify({path:file,content:file+'\n'})}]);
    },{git:true,verification:'const fs=require("node:fs");for(const f of ["alpha.txt","beta.txt"]){if(fs.readFileSync(f,"utf8")!==f+"\\n")process.exit(7)}console.log("combined artifacts verified")'});
    f.configure([f.role('developer','write')],{maxWriterParallel:2,maxParallel:2});
    const {changeFullAccess}=await import('../src/full-access.ts');
    const {conversationDestination}=await import('../src/shared/conversation-destination.ts');
    const grant=full ? changeFullAccess(f.app.workbench,f.owner,f.conversation.id,false,{
        expectedWorkspace:conversationDestination(f.project,f.conversation),durationMinutes:60,confirm:true
    }).response.grant : undefined;
    if(full)assert.ok(grant);
    const run=await f.done(f.start('Implement two independent files and verify the combined implementation.',{maxParallel:2,fullAccessGrantId:grant?.id}));
    const writes=run.operations?.filter(op=>op.kind==='write');
    assert.equal(writes?.length,2);
    assert.ok(writes?.every(op=>!!op.fullAccessApproved===full && !op.approvalIds?.length));
    assert.equal(run.status,'succeeded',run.error);assert.equal(paths.size,2);assert.equal(peak,2);
    const writers=run.tasks.filter(task=>task.roleId==='developer');
    assert.equal(new Set(writers.map(task=>task.worktree?.workspace)).size,2);
    assert.equal(run.integration?.filter(item=>item.state==='integrated').length,2);
    assert(run.verificationPassed&&run.verification?.candidateCommit);
    await assert.rejects(readFile(path.join(f.workspace,'alpha.txt')),{code:'ENOENT'});
    assert.equal(await readFile(path.join(f.workspace,run.worktree!.workspace,'alpha.txt'),'utf8'),'alpha.txt\n');
    assert.equal(await readFile(path.join(f.workspace,run.worktree!.workspace,'beta.txt'),'utf8'),'beta.txt\n');
});

test('a read-only parent cannot delegate a writer, forge a model or exceed the logical task budget',async t=>{
    let checked=false;
    const f=await fixture(t,async request=>{
        if(roleOf(request)==='primary')return reply(JSON.stringify({tasks:[{id:'parent',title:'Parent',role:'lead',instruction:'Inspect and delegate only if authorized',dependsOn:[]}]}));
        if(roleOf(request)==='reviewer')return review();
        const run=[...f.app.orchestrator.active.values()][0].run;
        const parent=run.tasks.find(task=>task.label==='Parent')!;
        const base={idempotencyKey:'denied-child',title:'Child',instruction:'Bounded child'};
        assert.throws(()=>f.app.orchestrator.delegateTask(f.owner,run.id,parent.id,{...base,roleId:'developer'}),{code:'TASK_DELEGATION_AUTHORITY'});
        assert.throws(()=>f.app.orchestrator.delegateTask(f.owner,run.id,parent.id,{...base,roleId:'lead',modelKey:'m_'+ '0'.repeat(24)}),{code:'PLAN_MODEL_DENIED'});
        assert.throws(()=>f.app.orchestrator.delegateTask(f.owner,run.id,parent.id,{...base,roleId:'lead'}),{code:'TEAM_TASK_LIMIT'});
        checked=true;return reply('The coordinator refused all unauthorized delegation requests.');
    });
    f.configure([f.role('lead','read',true),f.role('developer','write')],{maxTasks:1,maxModelCalls:4});
    const run=await f.done(f.start());
    assert.equal(run.status,'succeeded',run.error);assert(checked);assert.equal(run.tasks.filter(task=>task.parentTaskId).length,0);
    assert.equal(run.budget.callsUsed,3);assert.equal(Object.keys(run.taskCallReservations??{}).length,0);
});

test('role tool revocation while a model is answering prevents the returned filesystem write',async t=>{
    const f=await fixture(t,async request=>{
        if(roleOf(request)==='primary')return reply(JSON.stringify({tasks:[{id:'worker',title:'Worker',role:'developer',instruction:'Write denied.txt only through authorized tools',dependsOn:[]}]}));
        if(roleOf(request)==='reviewer')return review();
        f.configure([{...f.role('developer','write'),tools:['read_file']}]);
        return reply('',[{id:id('tool'),name:'write_file',arguments:JSON.stringify({path:'denied.txt',content:'must never be written'})}]);
    });
    f.configure([f.role('developer','write')]);
    const run=await f.done(f.start());
    assert.notEqual(run.status,'succeeded');
    await assert.rejects(readFile(path.join(f.workspace,'denied.txt')),{code:'ENOENT'});
    assert.equal(run.operations?.some(operation=>operation.kind==='write'),undefined);
});

test('removing the running model from a multi-model role cancels that call even when another model remains',async t=>{
    let revoked = false;
    const f=await fixture(t,async request=>{
        if(roleOf(request)==='primary')return reply(JSON.stringify({tasks:[{id:'worker',title:'Worker',role:'analyst',instruction:'Inspect the repository',dependsOn:[]}]}));
        if(roleOf(request)==='reviewer')return review();
        f.configure([{...f.role('analyst'),modelRouteIds:[f.models.reviewer.id]}]);
        revoked = request.signal.aborted;
        request.signal.throwIfAborted();
        return reply('must not complete after revocation');
    });
    f.configure([{...f.role('analyst'),modelRouteIds:[f.models.worker.id,f.models.reviewer.id]}]);
    const run=await f.done(f.start());
    assert(revoked);assert.notEqual(run.status,'succeeded');
    assert.equal(run.tasks.filter(task=>task.roleId==='analyst'&&task.status==='succeeded').length,0);
});

test('replacing a plan releases only undispatched reservations and keeps the already spent budget',async t=>{
    let plans=0,entered!:()=>void;
    const working = new Promise<void>(resolve=>{entered=resolve;});
    const f=await fixture(t,async request=>{
        if(roleOf(request)==='primary') return reply(JSON.stringify({tasks:++plans===1 ? [
            {id:'running',title:'Old running',role:'analyst',instruction:'Inspect old task',dependsOn:[]},
            {id:'pending',title:'Old queued',role:'analyst',instruction:'Inspect pending task',dependsOn:['running']}
        ] : [{id:'new',title:'Replacement',role:'analyst',instruction:'Respect the corrected scope',dependsOn:[]}]}));
        if(roleOf(request)==='reviewer')return review();
        if(plans===1){
            entered();
            return await new Promise<InferenceResult>((_resolve,reject)=>{
                request.signal.addEventListener('abort',()=>reject(request.signal.reason),{once:true});
                if(request.signal.aborted)reject(request.signal.reason);
            });
        }
        return reply('Corrected work completed.');
    });
    f.configure([f.role('analyst')],{maxTasks:3,maxModelCalls:5});
    const started=f.start(undefined,{maxParallel:1});
    await working;
    f.app.orchestrator.control(f.owner,started.id,'pause','Use the corrected scope and discard the pending old assignment.');
    const paused=await f.done(started);
    assert.equal(paused.status,'paused');
    assert.equal(paused.budget.callsUsed,2,'The interrupted inference call remains spent');
    assert.equal(Object.keys(paused.taskCallReservations??{}).length,0);
    assert.equal(paused.tasks.find(task=>task.label==='Old queued')?.status,'cancelled');
    f.app.orchestrator.control(f.owner,started.id,'resume');
    const final=await f.done(started);
    assert.equal(final.status,'succeeded',final.error);assert.equal(final.budget.callsUsed,5);
});

test('shared task HTTP controls enforce the viewed revision and route using the owner authority',async t=>{
    let first=true,entered!:()=>void;
    const working=new Promise<void>(resolve=>{entered=resolve;});
    const f=await fixture(t,async request=>{
        if(roleOf(request)==='primary')return reply(JSON.stringify({tasks:[{id:'worker',title:'Worker',role:'analyst',instruction:'Inspect repository',dependsOn:[]}]}));
        if(roleOf(request)==='reviewer')return review();
        if(first){first=false;entered();return await new Promise<InferenceResult>((_resolve,reject)=>{
            request.signal.addEventListener('abort',()=>reject(request.signal.reason),{once:true});
            if(request.signal.aborted)reject(request.signal.reason);
        });}
        return reply('Resumed by a colleague, executed under the owner.');
    });
    const colleague=f.app.store.createUser('Bob','operator');
    f.app.store.put('project',{...f.project,memberIds:[colleague.user.id]});
    f.configure([f.role('analyst')]);
    const started=f.start();await working;
    replaceRunGrants(f.app.store,f.owner,started.id,{expectedRevision:0,grants:[{userId:colleague.user.id,capabilities:['steer']}]});
    const state=()=>f.app.store.require<Run>('run',started.id), worker=state().tasks.find(task=>task.roleId==='analyst')!;
    const base='http://127.0.0.1:'+await f.app.listen(),headers={authorization:'Bearer '+colleague.token,'content-type':'application/json'};
    const post=(action:string,value:unknown)=>fetch(base+'/api/tasks/'+worker.id+'/'+action,{method:'POST',headers,body:JSON.stringify(value)});
    assert.equal((await post('pause',{})).status,409);
    assert.equal((await post('route',{routeId:f.models.worker.id})).status,409);
    const revision=state().updatedAt;
    assert.equal((await post('pause',{expectedUpdatedAt:revision})).status,200);
    assert.equal((await post('resume',{expectedUpdatedAt:revision})).status,409);
    const until=Date.now()+3000;
    while(f.app.orchestrator.taskControls.has(worker.id)){assert(Date.now()<until,'Task failed to pause');await new Promise(resolve=>setTimeout(resolve,5));}
    const routed=await post('route',{routeId:f.models.worker.id,expectedUpdatedAt:state().updatedAt});
    assert.equal(routed.status,200,await routed.text());
    assert.equal((await post('resume',{expectedUpdatedAt:state().updatedAt})).status,200);
    const final=await f.done(started);assert.equal(final.status,'succeeded',final.error);
    assert.equal(final.ownerId,f.owner.id);
    assert(f.app.store.replay(f.owner.id).some(event=>event.type==='task.model_changed'&&event.data?.actorId===colleague.user.id));
});

test('a failed legacy plan releases unused dependent reservations before its next iteration',async t=>{
    let plans=0;
    const f=await fixture(t,async request=>{
        if(roleOf(request)==='primary')return reply(JSON.stringify({tasks:++plans===1 ? [
            {id:'a',title:'Fail once',role:'researcher',instruction:'Inspect first unit',dependsOn:[]},
            {id:'b',title:'Unused dependent',role:'researcher',instruction:'Inspect dependent unit',dependsOn:['a']}
        ] : [{id:'fixed',title:'Recovered',role:'researcher',instruction:'Re-evaluate the failed observation',dependsOn:[]}]}));
        if(roleOf(request)==='reviewer')return review();
        if(plans===1)throw new Error('Repeatable inference fixture failure');
        return reply('Recovered using current evidence.');
    });
    const started=f.start(undefined,{maxIterations:2,maxParallel:1});
    f.app.orchestrator.active.get(started.id)!.run.budget.maxModelCalls=5;
    const final=await f.done(started);
    assert.equal(final.status,'succeeded',final.error);assert.equal(final.budget.callsUsed,5);
    assert.equal(Object.keys(final.taskCallReservations??{}).length,0);
});

test('a successful isolated sibling survives another writer pause and is integrated on resume',async t=>{
    let firstAlpha=true;
    const f=await fixture(t,async request=>{
        if(roleOf(request)==='primary')return reply(JSON.stringify({tasks:[
            {id:'a',title:'Writer A',role:'developer',instruction:'WRITE_ALPHA',dependsOn:[]},
            {id:'b',title:'Writer B',role:'developer',instruction:'WRITE_BETA',dependsOn:[]}]}));
        if(roleOf(request)==='reviewer')return review();
        if(request.messages.some(message=>message.role==='tool'))return reply('File implemented.');
        const alpha=request.messages.some(message=>message.content.includes('WRITE_ALPHA'));
        if(alpha&&firstAlpha){
            firstAlpha=false;
            return await new Promise<InferenceResult>((_resolve,reject)=>{
                request.signal.addEventListener('abort',()=>reject(request.signal.reason),{once:true});
                if(request.signal.aborted)reject(request.signal.reason);
            });
        }
        const file=alpha?'alpha.txt':'beta.txt';
        return reply('',[{id:id('tool'),name:'write_file',arguments:JSON.stringify({path:file,content:file+'\n'})}]);
    },{git:true,verification:'const fs=require("node:fs");for(const f of ["alpha.txt","beta.txt"]){if(fs.readFileSync(f,"utf8")!==f+"\\n")process.exit(7)}'});
    f.configure([f.role('developer','write')],{maxWriterParallel:2,maxParallel:2});
    const started=f.start('Implement the two independent files and verify the combined result.',{maxParallel:2});
    const state=()=>f.app.store.require<Run>('run',started.id);
    const wait=async(predicate:()=>boolean)=>{const until=Date.now()+5000;while(!predicate()){assert(Date.now()<until,'Timed out waiting for isolated writer state');await new Promise(resolve=>setTimeout(resolve,5));}};
    // B can finish before A starts inference. Pause only once A is waiting
    // for the abort, otherwise the resumed attempt would wait for it instead.
    await wait(()=>!firstAlpha && state().tasks.some(task=>task.label==='Writer B'&&task.status==='succeeded'));
    const a=state().tasks.find(task=>task.label==='Writer A')!;
    f.app.orchestrator.controlTask(f.owner,a.id,'pause');
    await wait(()=>state().tasks.find(task=>task.id===a.id)?.control==='paused'&&!f.app.orchestrator.taskControls.has(a.id));
    assert.equal(state().tasks.find(task=>task.label==='Writer B')?.status,'succeeded');
    assert.equal(state().integration?.length??0,0);
    f.app.orchestrator.controlTask(f.owner,a.id,'resume');
    const run=await f.done(started);
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(run.integration?.filter(item=>item.state==='integrated').length,2);
    assert.equal(await readFile(path.join(f.workspace,run.worktree!.workspace,'beta.txt'),'utf8'),'beta.txt\n');
    assert.equal(run.tasks.find(task=>task.label==='Writer B')?.attempts?.length,1,'Completed sibling must not be replayed');
});

test('a live tool-round reduction applies before the next dispatch and before returned effects',async t=>{
    for (const scenario of [
        {name:'next dispatch',changeAt:1,limit:1,expectedCalls:1,expected:'interrupted'},
        {name:'response already in flight',changeAt:2,limit:1,expectedCalls:2,expected:'interrupted'},
        {name:'remaining round still permitted',changeAt:1,limit:2,expectedCalls:2,expected:'succeeded'}
    ]) await t.test(scenario.name,async t=>{
        let workerCalls=0;
        const f=await fixture(t,async request=>{
            if(roleOf(request)==='primary')return reply(JSON.stringify({tasks:[{id:'a',title:'Writer',role:'developer',instruction:'Make the bounded fixture change',dependsOn:[]}]}));
            if(roleOf(request)==='reviewer')return review();
            workerCalls++;
            if(workerCalls===scenario.changeAt)f.configure([{...f.role('developer','write'),maxToolRounds:scenario.limit}]);
            if(workerCalls===1)return reply('',[{id:id('tool'),name:'write_file',arguments:JSON.stringify({path:'first.txt',content:'first'})}]);
            if(scenario.expected==='succeeded')return reply('The permitted change is complete.');
            return reply('',[{id:id('tool'),name:'write_file',arguments:JSON.stringify({path:'second.txt',content:'must not be written'})}]);
        });
        f.configure([f.role('developer','write')]);
        const run=await f.done(f.start());
        assert.equal(run.status,scenario.expected,run.error);
        assert.equal(workerCalls,scenario.expectedCalls);
        assert.equal(await readFile(path.join(f.workspace,'first.txt'),'utf8'),'first');
        await assert.rejects(readFile(path.join(f.workspace,'second.txt')),{code:'ENOENT'});
        if(scenario.expected==='interrupted')assert.match(run.error??'',/giri strumenti/u);
        assert.equal(run.operations?.filter(op=>op.kind==='write'&&op.state==='succeeded').length,1);
    });
});

test('resuming completed isolated writers integrates them before review without replaying either writer',async t=>{
    const f=await fixture(t,async request=>{
        if(roleOf(request)==='primary')return reply(JSON.stringify({tasks:[
            {id:'a',title:'Writer A',role:'developer',instruction:'WRITE_ALPHA',dependsOn:[]},
            {id:'b',title:'Writer B',role:'developer',instruction:'WRITE_BETA',dependsOn:[]}]}));
        if(roleOf(request)==='reviewer') {
            const run=[...f.app.orchestrator.active.values()][0].run;
            assert.equal(run.integration?.filter(receipt=>receipt.state==='integrated').length,2);
            return review();
        }
        if(request.messages.some(message=>message.role==='tool'))return reply('File implemented.');
        const file=request.messages.some(message=>message.content.includes('WRITE_ALPHA'))?'alpha.txt':'beta.txt';
        return reply('',[{id:id('tool'),name:'write_file',arguments:JSON.stringify({path:file,content:file+'\n'})}]);
    },{git:true,verification:'const f=require("node:fs");for(const n of ["alpha.txt","beta.txt"])if(f.readFileSync(n,"utf8")!==n+"\\n")process.exit(7)'});
    f.configure([f.role('developer','write')],{maxWriterParallel:2,maxParallel:2});
    let paused=false;
    f.app.store.events.on('event',event=>{
        if(paused||event.type!=='task.updated'||!event.runId)return;
        const run=f.app.store.require<Run>('run',event.runId),writers=run.tasks.filter(task=>task.roleId==='developer');
        if(writers.length===2&&writers.every(task=>task.status==='succeeded')) {
            paused=true;f.app.orchestrator.control(f.owner,run.id,'pause');
        }
    });
    const started=f.start('Implement two independent files and verify their combined contents.',{maxParallel:2});
    const stopped=await f.done(started);
    assert(paused);assert.equal(stopped.status,'paused');assert.equal(stopped.integration?.length??0,0);
    assert(stopped.tasks.filter(task=>task.roleId==='developer').every(task=>task.status==='succeeded'));
    f.app.orchestrator.control(f.owner,stopped.id,'resume');
    const run=await f.done(started);
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(run.integration?.filter(receipt=>receipt.state==='integrated').length,2);
    assert(run.verificationPassed);
    for(const writer of run.tasks.filter(task=>task.roleId==='developer'))assert.equal(writer.attempts?.length,1);
    assert.equal(await readFile(path.join(f.workspace,run.worktree!.workspace,'alpha.txt'),'utf8'),'alpha.txt\n');
    assert.equal(await readFile(path.join(f.workspace,run.worktree!.workspace,'beta.txt'),'utf8'),'beta.txt\n');
});

test('a dependent reader waits for integration while an isolated writer sibling is paused',async t=>{
    let alphaFirst=true,readerCalls=0;
    const f=await fixture(t,async request=>{
        if(roleOf(request)==='primary')return reply(JSON.stringify({tasks:[
            {id:'a',title:'Writer A',role:'developer',instruction:'WRITE_ALPHA',dependsOn:[]},
            {id:'b',title:'Writer B',role:'developer',instruction:'WRITE_BETA',dependsOn:[]},
            {id:'r',title:'Inspect B',role:'analyst',instruction:'Inspect the integrated beta file',dependsOn:['b']}]}));
        if(roleOf(request)==='reviewer')return review();
        if(roleOf(request)==='researcher') {
            readerCalls++;
            const run=[...f.app.orchestrator.active.values()][0].run;
            assert.equal(await readFile(path.join(f.workspace,run.worktree!.workspace,'beta.txt'),'utf8'),'beta.txt\n');
            return reply('Read the integrated beta candidate.');
        }
        if(request.messages.some(message=>message.role==='tool'))return reply('Done');
        const alpha=request.messages.some(message=>message.content.includes('WRITE_ALPHA'));
        if(alpha&&alphaFirst) {
            alphaFirst=false;
            return new Promise<InferenceResult>((_resolve,reject)=>{
                request.signal.addEventListener('abort',()=>reject(request.signal.reason),{once:true});
                if(request.signal.aborted)reject(request.signal.reason);
            });
        }
        const file=alpha?'alpha.txt':'beta.txt';
        return reply('',[{id:id('tool'),name:'write_file',arguments:JSON.stringify({path:file,content:file+'\n'})}]);
    },{git:true});
    f.configure([f.role('developer','write'),f.role('analyst')],{maxWriterParallel:2,maxParallel:2});
    const started=f.start('Implement and inspect the candidate.',{maxParallel:2});
    const state=()=>f.app.store.require<Run>('run',started.id);
    const wait=async(predicate:()=>boolean)=>{const until=Date.now()+5000;while(!predicate()){assert(Date.now()<until,'Timed out waiting for candidate integration');await new Promise(resolve=>setTimeout(resolve,5));}};
    // Both initial attempts must have started before pausing the blocked one.
    await wait(()=>!alphaFirst && state().tasks.some(task=>task.label==='Writer B'&&task.status==='succeeded'));
    const a=state().tasks.find(task=>task.label==='Writer A')!;
    f.app.orchestrator.controlTask(f.owner,a.id,'pause');
    await wait(()=>state().phase==='Attesa di un agente in pausa');
    assert.equal(readerCalls,0,'A successful child checkout is not yet the common candidate');
    f.app.orchestrator.controlTask(f.owner,a.id,'resume');
    const run=await f.done(started);
    assert.equal(run.status,'succeeded',run.error);assert.equal(readerCalls,1);
    assert.equal(run.tasks.find(task=>task.label==='Writer B')?.attempts?.length,1);
});

test('reviewer zero-read rejection triggers bounded coverage retry once and accepts receipt-backed approval or verified rejection', async t => {
    // Case 1: Reviewer initially rejects with 0 reads -> coverage retry -> reads worker receipt via read_turn_evidence({evidenceId}) -> approves
    let reviewerCalls = 0;
    const events: string[] = [];
    const f1 = await fixture(t, async request => {
        if (roleOf(request) === 'primary') {
            return reply(JSON.stringify({ tasks: [{ id: 'w', title: 'Write note', role: 'developer', instruction: 'Write note.txt', dependsOn: [] }] }));
        }
        if (roleOf(request) === 'reviewer') {
            reviewerCalls++;
            if (reviewerCalls === 1) {
                return reply(JSON.stringify({ approved: false, issues: ['Premature guess without reading files or receipts.'], summary: 'Rejected prematurely', methodCandidate: null }));
            }
            if (reviewerCalls === 2) {
                assert.ok(request.messages.some(m => m.content.includes('REVIEW EVIDENCE NOT INSPECTED')));
                return reply('', [{ id: id('tool'), name: 'read_turn_evidence', arguments: '{}' }]);
            }
            const toolMessages = request.messages.filter(m => m.role === 'tool');
            const lastTool = JSON.parse(toolMessages.at(-1)!.content) as { kind?: string; receipts?: Array<{ evidenceId: string }> };
            if (lastTool.kind === 'index' && lastTool.receipts?.length) {
                return reply('', [{ id: id('tool'), name: 'read_turn_evidence', arguments: JSON.stringify({ evidenceId: lastTool.receipts[0]!.evidenceId }) }]);
            }
            return review();
        }
        if (request.messages.some(m => m.role === 'tool')) return reply('Wrote note.txt.');
        return reply('', [{ id: id('tool'), name: 'write_file', arguments: JSON.stringify({ path: 'note.txt', content: 'verified\n' }) }]);
    });
    f1.configure([f1.role('developer', 'write')]);
    f1.app.store.events.on('event', ev => { events.push(ev.type); });
    const run1 = await f1.done(f1.start('Create note.txt with verified content.'));
    assert.equal(run1.status, 'succeeded', run1.error);
    assert.equal(events.filter(type => type === 'review.coverage_retry').length, 1);

    // Case 2: Reviewer refuses to read even after retry -> bounded termination without looping
    let stubbornCalls = 0;
    const f2 = await fixture(t, async request => {
        if (roleOf(request) === 'primary') {
            return reply(JSON.stringify({ tasks: [{ id: 'w', title: 'Write note', role: 'developer', instruction: 'Write note.txt', dependsOn: [] }] }));
        }
        if (roleOf(request) === 'reviewer') {
            stubbornCalls++;
            return reply(JSON.stringify({ approved: false, issues: ['Still did not inspect.'], summary: 'Rejected without reads', methodCandidate: null }));
        }
        if (request.messages.some(m => m.role === 'tool')) return reply('Wrote note.txt.');
        return reply('', [{ id: id('tool'), name: 'write_file', arguments: JSON.stringify({ path: 'note.txt', content: 'verified\n' }) }]);
    });
    f2.configure([f2.role('developer', 'write')]);
    const run2 = await f2.done(f2.start('Create note.txt.', { maxIterations: 1 }));
    assert.equal(run2.status, 'failed');
    assert.equal(stubbornCalls, 2);
});

test('ordinary review requires relevant coverage for every change and preserves an observed blocker', async t => {
    for (const scenario of ['recover','unrelated','refuse','exhausted','reject']) await t.test(scenario, async t => {
        let reviewerCalls=0, writes=0;
        const content='observed candidate payload '.repeat(130)+'end of candidate\n';
        const tool=(name:string,args:Record<string,string>)=>reply('',[{id:id('tool'),name,arguments:JSON.stringify(args)}]);
        const f=await fixture(t,async request=>{
            if(roleOf(request)==='primary') return reply(JSON.stringify({tasks:[
                {id:'w',title:'Write candidate',role:'developer',instruction:'Prepare two documents',dependsOn:[]}
            ]}));
            if(roleOf(request)!=='reviewer') {
                if(request.messages.some(message=>message.role==='tool'))return reply('Documents ready.');
                writes++;
                return reply('',[ {path:'small.txt',content:'small delivered diff\n'}, {path:'large.txt',content} ].map(args=>({
                    id:id('tool'),name:'write_file',arguments:JSON.stringify(args),
                })));
            }
            reviewerCalls++;
            const retry=request.messages.find(m=>m.role==='system' && m.content.includes('REVIEW EVIDENCE NOT INSPECTED'));
            if (reviewerCalls===1) {
                assert(request.messages.some(m=>m.content.startsWith('CURRENT RUN RECEIPT METADATA') && m.content.includes('small delivered diff')));
                assert(!request.messages.some(m=>m.content.includes('end of candidate')));
                if(scenario==='unrelated')return tool('read_file',{path:'unrelated.txt'});
                if(scenario==='reject')return tool('read_file',{path:'small.txt'});
                return review();
            }
            if(scenario==='reject')return reply(JSON.stringify({approved:false,issues:['Observed wrong document heading.'],summary:'Heading is missing.',methodCandidate:null}));
            if(scenario==='unrelated' && reviewerCalls===2)return review();
            assert(retry && retry.content.includes('large.txt') && !retry.content.includes('small.txt'));
            if(scenario==='recover' && reviewerCalls===2)return tool('read_file',{path:'large.txt'});
            if(scenario==='recover')assert(request.messages.some(m=>m.role==='tool' && m.content.includes('end of candidate')));
            return review();
        });
        await writeFile(path.join(f.workspace,'unrelated.txt'),'unrelated');
        f.configure([f.role('developer','write')],scenario==='exhausted'?{maxModelCalls:4,maxTasks:2,maxParallel:1}:{});
        const run=await f.done(f.start('Create small.txt and large.txt with the requested headings.'));
        assert.equal(writes,1);
        assert.equal(run.status,scenario==='recover'?'succeeded':'failed',run.error);
        assert.equal(reviewerCalls,scenario==='exhausted'?1:scenario==='recover'||scenario==='unrelated'?3:2,run.error);
        const retries=f.app.store.replay(f.owner.id).filter(event=>event.type==='review.coverage_retry');
        assert.equal(retries.length,['reject','exhausted'].includes(scenario)?0:1);
        if(scenario==='reject') {
            assert.equal(run.errorCode,'REVIEW_FAILED');
            assert.match(run.error ?? '',/Observed wrong document heading/);
        } else if(scenario!=='recover') {
            assert.equal(run.errorCode,'REVIEW_SOURCE_REQUIRED');
            assert.match(run.error ?? '',/large\.txt/);
        }
    });
});

test('contradictory positive review with blocking issues triggers single format retry without coercing approval', async t => {
    let reviewerCalls = 0;
    const events: string[] = [];
    const f = await fixture(t, async request => {
        if (roleOf(request) === 'primary') {
            return reply(JSON.stringify({ tasks: [{ id: 'w', title: 'Write note', role: 'developer', instruction: 'Write note.txt', dependsOn: [] }] }));
        }
        if (roleOf(request) === 'reviewer') {
            reviewerCalls++;
            if (reviewerCalls === 1) {
                return reply(JSON.stringify({ approved: true, issues: ['Missing verification step'], summary: 'Contradictory verdict', methodCandidate: null }));
            }
            assert.ok(request.messages.some(m => m.content.includes('review decision is contradictory')));
            return review();
        }
        if (request.messages.some(m => m.role === 'tool')) return reply('Wrote note.txt.');
        return reply('', [{ id: id('tool'), name: 'write_file', arguments: JSON.stringify({ path: 'note.txt', content: 'verified\n' }) }]);
    });
    f.configure([f.role('developer', 'write')]);
    f.app.store.events.on('event', ev => { events.push(ev.type); });
    const result = await f.done(f.start('Create note.txt cleanly.'));
    assert.equal(result.status, 'succeeded', result.error);
    assert.equal(reviewerCalls, 2);
    assert.equal(events.filter(type => type === 'review.format_retry').length, 1);
});

test('balanced team completes an Auto mission with only an isolated fixed Claude profile and no local planner', async t => {
    const f = await fixture(t, async request => {
        if (roleOf(request) === 'primary') return reply(JSON.stringify({answer:JSON.stringify({tasks:[
            {id:'check',title:'Inspect',role:'researcher',instruction:'Inspect the repository.',dependsOn:[]}
        ]})}));
        if (roleOf(request) === 'reviewer') return review();
        return reply(JSON.stringify({answer:'Inspection completed.'}));
    }, {cli:true});
    f.app.config.defaultMissionPlanner = {providerId:'offline',model:'offline'};
    f.app.config.defaultConversationModel = f.app.config.defaultMissionPlanner;
    f.app.store.put('model',{...f.models.worker,model:'claude-sonnet-5-5'});
    f.app.store.put('project',{...f.project,routes:{}});
    const run = await f.done(f.start('Inspect repository contents.',{
        routing:{strategy:'auto', intentRouting:true, fallbackRouteIds:[f.models.planner.id]}
    }));
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(run.routeId,f.models.worker.id);
    assert.equal(run.tasks.find(task=>task.role==='researcher')?.accountSelection,'pinned');
    assert.equal(run.tasks.find(task=>task.role==='reviewer')?.accountSelection,'pinned');
    assert.equal(f.app.store.require<Conversation>('conversation',f.conversation.id).intentRouting,true);
});
