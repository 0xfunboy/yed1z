import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type RequestListener } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Application } from '../src/server.ts';
import { defaultConfig, type SeedProvider } from '../src/config.ts';
import { RouteRouter } from '../src/routing.ts';
import { ConnectionHealth } from '../src/connection-health.ts';
import { effectiveAccessPolicy } from '../src/provider-access.ts';
import type { Account, ChatMessage, Evidence, ModelRoute, Provider } from '../src/contracts.ts';
import { VERSION } from '../src/version.ts';
import { claudeSubscriptionIdentity } from '../src/adapters/claude-cli.ts';
import { antigravityUsageResult } from '../src/adapters/antigravity-usage.ts';
import { ANTIGRAVITY_VERIFICATION_DETAIL } from '../src/shared/provider-status.ts';
import type { searchWeb } from '../src/web-search.ts';
import { publicDocumentTransport } from '../src/public-web-fetch.ts';

async function upstream(t:test.TestContext, handler:RequestListener) {
    const server=createServer(handler);
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
    t.after(()=>new Promise<void>(resolve=>{server.closeAllConnections();server.close(()=>resolve());}));
    return 'http://127.0.0.1:'+(server.address() as {port:number}).port+'/v1';
}
async function fixture(t:test.TestContext, providers:SeedProvider[], webSearch?:typeof searchWeb) {
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-access-rc6-'));
    const config={...defaultConfig(),port:0,nodes:[],links:[],resourceGroups:[],targets:[],providers,isolatedAntigravityText:true};
    const app=new Application({directory,config,webSearch});
    const owner=app.store.createUser('Owner','admin'),peer=app.store.createUser('Peer','operator');
    app.catalog.seed(owner.user);
    const url='http://127.0.0.1:'+await app.listen();
    t.after(async()=>{await app.close();await rm(directory,{recursive:true,force:true});});
    const request=async (suffix:string,body?:unknown,method=body===undefined?'GET':'POST',token=owner.token)=>{
        const response=await fetch(url+suffix,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
        return {status:response.status,data:await response.json()};
    };
    return {app,owner,peer,directory,request,url};
}
const seed=(baseUrl:string):SeedProvider=>({id:'http',label:'Fixture HTTP',kind:'openai-compatible',baseUrl,enabled:true,nodeIds:[],resourceGroupIds:[],models:[{model:'m',label:'M'}]});
const denied=(code:string)=>(error:unknown)=>(error as {code?:string})?.code===code;

test('team catalogue exposes model labels without delegating the private provider account', async t => {
    const f=await fixture(t,[{id:'owner-codex',label:'Private profile label',kind:'codex',enabled:true,nodeIds:[],resourceGroupIds:[],
        models:[{model:'gpt-6.2-astra',label:'GPT-6.2 Astra'}]}]);
    f.app.config.inferenceTeamUserIds=[f.owner.user.id,f.peer.user.id];
    const account=f.app.store.all<Account>('account')[0];
    const route=f.app.store.all<ModelRoute>('model')[0];
    f.app.store.put('model',{...route,enabled:true,discoveryStatus:'present'});
    const owner=await f.request('/api/bootstrap',undefined,'GET',f.owner.token);
    const peer=await f.request('/api/bootstrap',undefined,'GET',f.peer.token);
    assert.deepEqual(peer.data.teamCloudCatalogue, owner.data.teamCloudCatalogue);
    assert.deepEqual(peer.data.teamCloudCatalogue.find((entry:{provider:string})=>entry.provider==='codex'),{provider:'codex',models:['GPT-6.2 Astra']});
    assert.equal(peer.data.accounts.length,0);
    assert.equal(peer.data.models.length,0);
    assert.ok(!JSON.stringify(peer.data.teamCloudCatalogue).includes(account.id));
    assert.throws(()=>f.app.catalog.resolve(f.peer.user,route.id),denied('NOT_FOUND'));
});

test('Antigravity usage accepts only a dedicated official Google verification action', () => {
    const challenge = 'https://accounts.google.com/v3/signin/continue?continue=https%3A%2F%2Fdevelopers.google.com%2Ffixture&authuser=0';
    const failure = 'Eligibility check failed. Verify your account to continue.\n';
    assert.deepEqual(antigravityUsageResult(false, '', failure + challenge), {
        state:'verification-required', accountVerificationUri:challenge
    });
    for (const invalid of [challenge.replace('developers.google.com','example.test'), challenge + '&code=not-a-challenge', challenge + '#fragment',
        challenge.replace('/v3/signin/continue','/o/oauth2/auth'), challenge.replace('accounts.google.com','accounts.google.com.example.test')]) {
        assert.deepEqual(antigravityUsageResult(false, '', failure + invalid), {state:'verification-required'});
    }
    assert.deepEqual(antigravityUsageResult(false, '', 'Please sign in: ' + challenge), {state:'unknown'});
    assert.deepEqual(antigravityUsageResult(true, '{"quotas":[{"fixture":true}]}', ''), {state:'unknown'});
    assert.deepEqual(antigravityUsageResult(true, '{}', ''), {state:'unknown'});
});

test('Antigravity account verification is owner-only and a failed probe keeps the chat warning', async t => {
    const f = await fixture(t, [{id:'agy',label:'ACP',kind:'antigravity',command:'/unavailable/agy',enabled:true,nodeIds:[],resourceGroupIds:[],
        models:[{model:'hydrogen',label:'Hydrogen'}]}]);
    const original = f.app.store.all<ModelRoute>('model')[0];
    const route = f.app.store.put<ModelRoute>('model', {...original,enabled:true,discoveryStatus:'present'});
    const health = new ConnectionHealth(f.app.catalog);
    const endpoint = `/api/accounts/${route.accountId}/verification`;
    const read = (token: string) => fetch(f.url + endpoint, {method:'POST',headers:{Authorization:'Bearer '+token}});
    assert.equal((await read(f.peer.token)).status,404);
    const unknown = await read(f.owner.token);
    assert.equal(unknown.headers.get('cache-control'),'no-store');
    assert.deepEqual(await unknown.json(),{chatAccess:'unknown'});
    health.record(route,{chat:{state:'failed',detail:ANTIGRAVITY_VERIFICATION_DETAIL,source:'runtime'}},f.owner.user.id);
    assert.deepEqual(await (await read(f.owner.token)).json(),{chatAccess:'verification-required'});
    assert.equal(health.route(route).checks.chat.state,'failed');
    assert.equal(f.app.store.all('run').length,0);
});

test('owner changes Claude model in the same chat and can keep it selected across quota limits', async t => {
    let turns = 0;
    let lastLocalPrompt = '';
    const endpoint = await upstream(t, (req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', chunk => chunks.push(chunk)); req.on('end', () => {
            lastLocalPrompt = Buffer.concat(chunks).toString();
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: ++turns === 1 ? 'marker-local' : 'marker-return' }, finish_reason: 'stop' }] }));
        });
    });
    const searches: string[] = [];
    const expandedSearches: Array<true | undefined> = [];
    const chainInitial = 'Test\n\nCerca online la docs ufficiale di robinhood chain';
    const chainFollowup = 'approfondisci come funziona la chain usando la sua docs ufficiale';
    const chainOverview = {title:'Robinhood Chain', url:'https://docs.robinhood.com/chain/', excerpt:'Initial overview fixture.'};
    const chainConnection = {title:'Robinhood Chain: Connect', url:'https://docs.robinhood.com/chain/connecting/', excerpt:'New connection details from this lookup.'};
    const releaseQuery = 'Godot Engine latest stable release 4.x download';
    const releasePage = {title:'Godot downloads',url:'https://godotengine.org/download/',excerpt:'Verified release fixture.'};
    const observedPages:string[]=[];
    t.mock.method(publicDocumentTransport,'fetch',async input=>{
        if(String(input)===releasePage.url)return {url:releasePage.url,response:new Response(releasePage.excerpt,{headers:{'Content-Type':'text/plain'}})};
        assert.equal(String(input),chainOverview.url);observedPages.push(String(input));
        return {url:String(input),response:new Response(chainOverview.excerpt,{headers:{'Content-Type':'text/plain'}})};
    });
    let chainSearches = 0;
    const f = await fixture(t, [{ ...seed(endpoint), tag: 'local', models: [{model:'m',label:'M'}, {model:'backup',label:'Explicit backup'}] }], async (query, _signal, expandDocumentation) => {
        searches.push(query);
        expandedSearches.push(expandDocumentation);
        if(query===releaseQuery)return {provider:'DuckDuckGo',observedAt:new Date().toISOString(),query,sources:[{...releasePage,excerpt:'Index only.'}]};
        const source = /robinhood\s+chain/iu.test(query) ? (++chainSearches === 1 ? chainOverview : chainConnection)
            : {title:'Node.js documentation',url:'https://nodejs.org/api/',excerpt:'Native web context fixture'};
        return {provider:'Documentation', observedAt:new Date().toISOString(), query,
            sources:[expandDocumentation ? {...source, retrieval:'page' as const} : source]};
    });
    const profile = path.join(f.directory, 'claude-profile');
    const binary = path.join(f.directory, 'fixture-claude');
    const inspectionPrompt = 'Leggi README.md e dimmi il codice della verifica.';
    const readMarker = 'fixture-claude-workspace-readable';
    await mkdir(profile, { mode: 0o700 });
    const loginExpiresAt = new Date(Date.now() + 10 * 86_400_000).toISOString();
    const identity = { loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'pro', email: 'owner@example.test', orgId: 'native-org', loginExpiresAt };
    await writeFile(binary, `#!${process.execPath}
if (process.argv[2] === 'auth') {
    console.log(${JSON.stringify(JSON.stringify(identity))});
} else {
    let input = '';
    for await (const chunk of process.stdin) input += chunk;
    const context = JSON.parse(input);
    if (context.type === 'control_request') process.exit(0);
    const system = process.argv[process.argv.indexOf('--system-prompt') + 1];
    if (context.some(turn => turn.role === 'system')) process.exit(12);
    if (process.argv[process.argv.indexOf('--tools') + 1] === 'WebSearch') {
        const query = context.at(-1)?.content;
        if (context.length !== 1 || context[0].role !== 'user' || !system ||
            input.includes('marker-local') || input.includes(${JSON.stringify(profile)}) ||
            !['la documentazione di Node.js','la docs ufficiale di robinhood chain',${JSON.stringify(releaseQuery)}].includes(query)) process.exit(9);
        if (query === ${JSON.stringify(releaseQuery)}) {
            console.log(JSON.stringify({type:'assistant',message:{content:[{type:'tool_use',id:'s2',name:'WebSearch'}]}}));
            console.log(JSON.stringify({type:'result',is_error:true,subtype:'success',num_turns:5,result:'PRIVATE_INCOMPLETE_SYNTHESIS',usage:{input_tokens:90,output_tokens:60}}));
        } else if (query === 'la documentazione di Node.js') {
            if (process.argv[process.argv.indexOf('--model') + 1] !== 'claude-haiku-5-5') process.exit(10);
            console.log(JSON.stringify({type:'assistant',message:{content:[{type:'tool_use',id:'s1',name:'WebSearch'}]}}));
            console.log(JSON.stringify({type:'user',message:{content:[{type:'tool_result',tool_use_id:'s1'}]},
                tool_use_result:{query,results:[{tool_use_id:'search',content:[{title:'Node.js documentation',url:'https://nodejs.org/api/'}]}]}}));
            console.log(JSON.stringify({type:'result',is_error:false,result:'Native web context fixture'}));
        } else {
            // A completed research turn without an observed tool use exercises the coordinator fallback.
            if (process.argv[process.argv.indexOf('--model') + 1] !== 'claude-opus-5-5') process.exit(11);
            console.log(JSON.stringify({type:'result',is_error:false,result:'No source from this model.'}));
        }
        process.exit(0);
    }
    if (!context.some(turn => turn.role === 'assistant' && turn.content.startsWith('HISTORICAL ASSISTANT REPORT ') && turn.content.includes('\\nmarker-local\\nEND HISTORICAL REPORT.'))) process.exit(2);
    // Coordinator protocol is the real CLI system prompt, not quoted history.
    const currentRequest = context.findLast(turn => turn.role === 'user' && !turn.content.startsWith('{"workspaceResult":'))?.content ?? '';
    if (currentRequest.includes('documentazione di Node.js') &&
        !context.some(turn => turn.content.startsWith('WEB SEARCH EXCERPTS') && turn.content.includes('Native web context fixture'))) process.exit(4);
    if (currentRequest.includes('fixture-runtime-limit')) {
        console.log(JSON.stringify({ type: 'result', is_error: true, api_error_status: 429 }));
        process.exit(0);
    }
    if (currentRequest.includes('fixture-structured-overrun')) {
        const observed = context.filter(turn => turn.content.startsWith('{"workspaceResult":'));
        const repaired = system.includes('exceeded the structured output allowance');
        if (input.includes('DROPPED_FRAGMENT') || observed.length>1) process.exit(16);
        if (!observed.length) {
            console.log(JSON.stringify({type:'result',is_error:false,subtype:'success',num_turns:2,
                structured_output:{response:{tool:'read_file',arguments:{path:'README.md'}}},usage:{input_tokens:40,output_tokens:10}}));
        } else if (repaired && !currentRequest.includes('twice')) {
            if (!observed[0].content.includes(${JSON.stringify(readMarker)})) process.exit(17);
            console.log(JSON.stringify({type:'result',is_error:false,subtype:'success',num_turns:2,
                structured_output:{response:{answer:'Confermato dal documento.'}},usage:{input_tokens:40,output_tokens:10}}));
        } else {
            console.log(JSON.stringify({type:'result',is_error:true,subtype:'success',num_turns:4,
                result:'DROPPED_FRAGMENT',usage:{input_tokens:163140,output_tokens:8192}}));
        }
        process.exit(0);
    }
    if (currentRequest.includes('fixture-protocol-error')) {
        console.log(JSON.stringify({type:'result',is_error:true,subtype:'error_max_turns',num_turns:3,usage:{input_tokens:100,output_tokens:90},
            result:'Do not publish this provider text',structured_output:{response:{tool:'write_file',arguments:{path:'must-not-exist',content:'ignored'}}}}));
        process.exit(0);
    }
    if(currentRequest.includes('fixture-invalid-structure')) {
        console.log(JSON.stringify({type:'result',is_error:false,subtype:'success',num_turns:2,
            usage:{input_tokens:100,output_tokens:90},structured_output:{response:{tool:'invalid'}}}));
        process.exit(0);
    }
    console.log(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: {
        status: 'allowed', rateLimitType: 'five_hour', utilization: 0.25, resetsAt: Math.floor(Date.now() / 1000) + 3600,
    } }));
    let response = 'marker-claude';
    if (currentRequest === ${JSON.stringify(chainInitial)}) {
        const fresh = context.find(turn => turn.content.startsWith('WEB SEARCH EXCERPTS'));
        if (process.argv[process.argv.indexOf('--model') + 1] !== 'claude-opus-5-5' ||
            !fresh?.content.includes(${JSON.stringify(chainOverview.excerpt)}) ||
            !system.includes('YED1Z already performed the requested web lookup')) process.exit(8);
        const snapshot=JSON.parse(fresh.content.split('\\n')[1]);
        const resultMessage=context.findLast(turn=>turn.role==='user' && turn.content.startsWith('{"workspaceResult":'));
        const observation=resultMessage && JSON.parse(resultMessage.content).workspaceResult;
        const read=typeof observation==='string'?JSON.parse(observation):observation;
        if(read && (read.retrieval!=='page' || read.url!==${JSON.stringify(chainOverview.url)}))process.exit(13);
        response=JSON.stringify(read ? {answer:${JSON.stringify('Consulta ' + chainOverview.url)}} :
            {tool:'open_web_source',arguments:{source:snapshot.sources[0].source,evidenceId:snapshot.evidenceId}});
    }
    if (currentRequest === ${JSON.stringify(chainFollowup)}) {
        const fresh = context.find(turn => turn.content.startsWith('WEB SEARCH EXCERPTS'));
        if (fresh) {
            if (!fresh.content.includes(${JSON.stringify(chainConnection.excerpt)}) ||
                fresh.content.includes(${JSON.stringify(chainOverview.excerpt)}) ||
                !system.includes('YED1Z already performed the requested web lookup')) process.exit(5);
            response = ${JSON.stringify("Consulta " + chainConnection.url)};
        }
    }
    if (system.includes('Use the YED1Z workspace through proposals')) {
        if (process.argv[process.argv.indexOf('--tools') + 1] !== '') process.exit(3);
        const observed = context.findLast(turn => turn.role === 'user' && turn.content.startsWith('{"workspaceResult":'));
        const goal = context.findLast(turn => turn.role === 'user' && !turn.content.startsWith('{"workspaceResult":'));
        if (goal?.content === ${JSON.stringify(inspectionPrompt)}) {
            const contract = JSON.parse(process.argv[process.argv.indexOf('--json-schema') + 1]);
            const allowed = contract.properties.response.anyOf.flatMap(branch => branch.properties.tool?.enum ?? []);
            if (!allowed.includes('read_file') || allowed.some(name => !['read_file','inspect_file','list_files','find_files','search_files','query_typescript','list_models','read_turn_evidence','consult_agents','search_web','open_web_source'].includes(name))) process.exit(6);
            const observation = observed && JSON.parse(observed.content).workspaceResult;
            const read = typeof observation==='string'?JSON.parse(observation):observation;
            if (read && (!read.ok || !read.output.includes(${JSON.stringify(readMarker)}))) process.exit(7);
            response = JSON.stringify(read ? {answer:${JSON.stringify(readMarker)}} : {tool:'read_file',arguments:{path:'README.md'}});
        } else {
            response = JSON.stringify(observed ? {answer:'Cartella creata.'} : {tool:'create_directory',arguments:{path:'claude-test'}});
        }
    }
    if (currentRequest === 'fixture-release-lookup') {
        const results=context.filter(turn=>turn.role==='user' && turn.content.startsWith('{"workspaceResult":')).map(turn=>{
            const result=JSON.parse(turn.content).workspaceResult;
            return typeof result==='string'?JSON.parse(result):result;
        });
        if(input.includes('PRIVATE_INCOMPLETE_SYNTHESIS') || results[0] && results[0].provider!=='DuckDuckGo' ||
            results[1] && results[1].excerpt!==${JSON.stringify(releasePage.excerpt)}) process.exit(14);
        response=JSON.stringify(!results.length ? {tool:'search_web',arguments:{query:${JSON.stringify(releaseQuery)}}} :
            results.length===1 ? {tool:'open_web_source',arguments:{source:1,evidenceId:results[0].evidenceId}} :
            {answer:results[1].excerpt});
    }
    let structured_output;
    if (process.argv.includes('--json-schema')) {
        try { structured_output = {response:JSON.parse(response)}; }
        catch { structured_output = {response:{answer:response}}; }
    }
    console.log(JSON.stringify({ type: 'result', is_error: false, result: response, structured_output,usage:{input_tokens:40,output_tokens:10} }));
}
`, { mode: 0o700 });
    f.app.config.includedUsageOnly = true;
    f.app.config.providers.push({ id: 'claude-personal', kind: 'claude-cli', label: 'Claude Code', tag: 'cloud',
        enabled: true, command: binary, nodeIds: [], resourceGroupIds: [], sharedAccount: false,
        claudePersonalProfile: { ownerId: f.owner.user.id, directory: profile, identityHash: claudeSubscriptionIdentity(identity)!, extraUsageDisabled: true } });
    f.app.catalog.seed(f.owner.user);
    const account = f.app.catalog.accounts(f.owner.user).find(item => item.providerId === 'claude-personal')!;
    const discovered = await f.app.catalog.discover(f.owner.user, account.id, AbortSignal.timeout(10000));
    assert.equal(discovered.account.status, 'ready');
    assert.equal(discovered.account.sessionExpiresAt, loginExpiresAt);
    assert.deepEqual(discovered.models.map(route => route.model).sort(), ['haiku', 'opus', 'sonnet']);
    const route = discovered.models.find(model => model.model === 'haiku')!;
    const local = f.app.catalog.models(f.owner.user).find(model => model.providerId === 'http' && model.model === 'm')!;
    const backup = f.app.catalog.models(f.owner.user).find(model => model.providerId === 'http' && model.model === 'backup')!;
    const peer = await fetch(f.url + '/api/bootstrap', { headers: { Authorization: `Bearer ${f.peer.token}` } });
    const peerState = await peer.json();
    assert.ok(!peerState.providers.some((provider: Provider) => provider.id === route.providerId));
    assert.ok(!peerState.models.some((model: ModelRoute) => model.id === route.id));
    assert.equal((await f.request(`/api/accounts/${account.id}/delegates`, { shared: true, userIds: [f.peer.user.id] }, 'PUT')).status, 403);
    assert.equal((await f.request('/v1/chat/completions', { model: route.id, messages: [{ role: 'user', content: 'Use CLI' }] })).status, 409);
    const ownerState = (await f.request('/api/bootstrap')).data;
    assert.ok(!JSON.stringify(ownerState).includes(profile), 'The native profile directory stays on the server');
    assert.equal(ownerState.accounts.find((item: Account) => item.id === account.id)?.sessionExpiresAt, loginExpiresAt);

    const project = (await f.request('/api/projects', { name: 'Owner session' })).data;
    const convo = (await f.request('/api/conversations', { projectId: project.id, visibility: 'private' })).data;
    const thread = `/api/conversations/${convo.id}`;
    for (const [model, expected] of [[local, 'marker-local'], [route, 'marker-claude'], [local, 'marker-return']] as const) {
        const run = await f.request(thread + '/messages', { mode: 'chat', routeId: model.id,
            text: model === route ? 'Mi cerchi la documentazione di Node.js?' : 'Write the verification marker for this turn.',
            routing: { strategy: 'pinned', fallbackRouteIds: [] } });
        assert.ok(run.status < 300, JSON.stringify(run.data));
        const until = Date.now() + 10000;
        while (true) {
            const message = (await f.request(thread)).data.messages.find((item: { role: string; runId: string }) => item.role === 'assistant' && item.runId === run.data.id);
            if (message?.status === 'complete') {
                assert.equal(message.routeId, model.id);
                assert.equal(message.text, expected);
                if (model === route) {
                    assert.equal(message.webResearch.provider,'Claude Code');
                    assert.equal(message.webResearch.sources[0].url,'https://nodejs.org/api/');
                    assert.equal(message.webResearch.summary,'Native web context fixture');
                    const proof=f.app.store.require<Evidence>('evidence',message.webResearch.evidenceId);
                    const native=proof.details?.nativeWebObservation as Record<string,unknown>;
                    assert.equal(native.operationObserved,true);assert.equal(native.kind,'native-web-search');
                    assert.equal(native.ownerId,f.owner.user.id);assert.equal(native.routeId,route.id);assert.equal(native.accountId,account.id);
                    const state=(await f.request(`/api/runs/${run.data.id}`)).data;
                    assert.ok(state.tasks.some((task:{id:string})=>task.id===native.taskId));
                }
                break;
            }
            assert.ok(Date.now() < until, JSON.stringify((await f.request(`/api/runs/${run.data.id}`)).data));
            await new Promise(resolve => setTimeout(resolve, 20));
        }
    }
    assert.equal(turns, 2);
    assert.deepEqual(searches, []);

    await t.test('Claude Opus receives public sources for a multiline request and refreshes them on a natural follow-up', async () => {
        const opus = discovered.models.find(model => model.model === 'opus')!;
        const send = async (text: string, webSearch?: boolean): Promise<ChatMessage> => {
            const accepted = await f.request(thread + '/messages', {
                mode:'auto', routeId:opus.id, text, webSearch, routing:{strategy:'pinned', fallbackRouteIds:[]}
            });
            assert.equal(accepted.status, 202, JSON.stringify(accepted.data));
            await f.app.orchestrator.idle(accepted.data.id);
            const run = (await f.request('/api/runs/' + accepted.data.id)).data;
            assert.equal(run.status, 'succeeded', run.error);
            assert.equal(run.mode, 'chat');
            const reply = (await f.request(thread)).data.messages.find((item: ChatMessage) =>
                item.role === 'assistant' && item.runId === accepted.data.id) as ChatMessage | undefined;
            assert.ok(reply);
            assert.equal(reply.routeId, opus.id);
            return reply;
        };
        const initial = await send(chainInitial);
        assert.equal(initial.webResearch?.provider,'Documentation');
        assert.equal(initial.webResearch?.sources[0].url,chainOverview.url);
        assert.equal(initial.webResearch?.sources[0].retrieval,'page');
        assert.match(initial.webResearch?.sources[0].excerpt??'',/Initial overview fixture/);
        assert.deepEqual(observedPages,[chainOverview.url]);
        const searchProof=f.app.store.all<Evidence>('evidence').find(proof=>proof.runId===initial.runId&&proof.title==='Ricerca sul web')!;
        assert.equal(searchProof.details?.nativeWebObservation,undefined,'An unobserved native lookup cannot attest its coordinator fallback.');
        assert.equal(initial.webResearch?.query, 'la docs ufficiale di robinhood chain');
        assert.equal(searches.at(-1), initial.webResearch.query);
        assert.equal(expandedSearches.at(-1), undefined);
        assert.equal(initial.text, 'Consulta ' + chainOverview.url);
        const researched = await send(chainFollowup);
        assert.equal(chainSearches, 2);
        assert.equal(searches.at(-1), initial.webResearch.query);
        assert.equal(expandedSearches.at(-1), true);
        assert.deepEqual(researched.webResearch?.sources, [{...chainConnection, retrieval:'page'}]);
        assert.equal(researched.webResearch?.query, searches.at(-1));
        assert.match(researched.text, /https:\/\/docs\.robinhood\.com\/chain\/connecting\//u);
        const withoutSearch = await send(chainFollowup, false);
        assert.equal(withoutSearch.webResearch, undefined);
        assert.equal(chainSearches, 2);
    });
    const workspace = path.join(f.directory, 'workspace');
    await mkdir(workspace);
    f.app.config.targets.push({id:'fixture',kind:'local',nodeId:'fixture',workspaceRoot:workspace,commands:[]});
    assert.equal((await f.request(`/api/projects/${project.id}`, {targetId:'fixture',workspace:'.'}, 'PATCH')).status, 200);
    await t.test('a failed native WebSearch with success subtype continues via one public index lookup and a verified page',async()=>{
        const opus=discovered.models.find(model=>model.model==='opus')!;
        const accepted=await f.request(thread+'/messages',{mode:'chat',routeId:opus.id,text:'fixture-release-lookup',
            routing:{strategy:'pinned',fallbackRouteIds:[]}});
        assert.equal(accepted.status,202);
        await f.app.orchestrator.idle(accepted.data.id);
        const run=(await f.request('/api/runs/'+accepted.data.id)).data;
        assert.equal(run.status,'succeeded',run.error);
        assert.equal(run.budget.callsUsed,4);
        assert.equal(run.budget.outputTokensUsed,90);
        assert.deepEqual(searches.filter(query=>query===releaseQuery),[releaseQuery]);
        const events=f.app.store.replay(f.owner.user.id).filter(event=>event.runId===run.id);
        assert.equal(events.filter(event=>event.type==='web.native_search_started').length,1);
        assert.equal(events.filter(event=>event.type==='web.native_unavailable').length,1);
        const proofs=f.app.store.all<Evidence>('evidence').filter(item=>item.runId===run.id);
        assert.ok(proofs.some(item=>item.title==='search_web' && item.ok && item.output.includes('DuckDuckGo')));
        assert.ok(proofs.some(item=>item.title==='open_web_source' && item.ok && item.output.includes(releasePage.excerpt)));
        assert.doesNotMatch(JSON.stringify([run,proofs,events]),/PRIVATE_INCOMPLETE_SYNTHESIS|nativeWebObservation/);
    });
    await t.test('cancelling an active native search never sends its query to another index',async()=>{
        const before=searches.length;
        const stop=(event:{type:string;runId:string})=>{
            if(event.type==='web.native_search_started')f.app.orchestrator.control(f.owner.user,event.runId,'cancel');
        };
        f.app.store.events.on('event',stop);
        try {
            const accepted=await f.request(thread+'/messages',{mode:'chat',routeId:route.id,text:'fixture-release-lookup',
                routing:{strategy:'pinned',fallbackRouteIds:[]}});
            assert.equal(accepted.status,202);
            await f.app.orchestrator.idle(accepted.data.id);
            const run=(await f.request('/api/runs/'+accepted.data.id)).data;
            assert.equal(run.status,'cancelled',run.error);
            assert.equal(searches.length,before);
            assert.equal(run.webResearch,undefined);
        } finally {f.app.store.events.off('event',stop);}
    });
    await t.test('Claude in direct chat reads files through the coordinator without obtaining write or command tools', async () => {
        await writeFile(path.join(workspace,'README.md'), readMarker + '\n');
        const accepted = await f.request(thread + '/messages', {
            mode:'chat', routeId:route.id, text:inspectionPrompt, permissions:{write:true,commands:true},
            routing:{strategy:'pinned',fallbackRouteIds:[]}
        });
        assert.equal(accepted.status,202,JSON.stringify(accepted.data));
        await f.app.orchestrator.idle(accepted.data.id);
        const run = (await f.request('/api/runs/' + accepted.data.id)).data;
        assert.equal(run.status,'succeeded',run.error);
        assert.equal(run.mode,'chat');
        assert.equal(run.spec.workspaceInspection,true);
        assert.equal(run.budget.callsUsed,2);
        assert.equal(run.budget.outputTokensUsed,20,'Successful provider usage is charged once per completion.');
        assert.equal(run.operations?.length ?? 0,0);
        const reply:ChatMessage|undefined = (await f.request(thread)).data.messages.find((message:ChatMessage) =>
            message.role === 'assistant' && message.runId === accepted.data.id);
        assert.equal(reply?.routeId,route.id);
        assert.equal(reply?.text,readMarker);
        assert.equal(await readFile(path.join(workspace,'README.md'),'utf8'),readMarker + '\n');
        const protocol=f.app.store.replay(f.owner.user.id).filter(event=>event.runId===run.id&&event.type==='inference.provider_protocol');
        assert.equal(protocol.length,2);
        assert.ok(protocol.every(event=>event.data?.routeId===route.id&&event.data?.accountId===account.id&&
            event.data?.status==='success'&&event.data?.structuredOutputPresent===true));
    });
    for (const repeat of [false,true]) await t.test('Claude structured overrun '+(repeat?'stops after one reformulation':'preserves prior reads and charges actual usage'), async()=>{
        const accepted=await f.request(thread+'/messages',{mode:'chat',routeId:route.id,
            text:'Leggi README.md e dimmi il codice della verifica. fixture-structured-overrun '+(repeat?'twice':'once'),
            routing:{strategy:'pinned',fallbackRouteIds:[]}});
        assert.equal(accepted.status,202);
        await f.app.orchestrator.idle(accepted.data.id);
        const run=(await f.request('/api/runs/'+accepted.data.id)).data;
        assert.equal(run.status,repeat?'failed':'succeeded',run.error);
        assert.equal(run.budget.callsUsed,3);
        assert.equal(run.budget.outputTokensUsed,10+8192+(repeat?8192:10));
        assert.equal(run.operations?.length ?? 0,0);
        const events=f.app.store.replay(f.owner.user.id).filter(event=>event.runId===run.id);
        const observations=events.filter(event=>event.type==='inference.provider_protocol');
        assert.equal(observations.length,3);
        assert.ok(Number(observations[1].data?.outputTokensReserved)>4096);
        assert.equal(events.filter(event=>event.type==='inference.structured_limit_repair').length,1);
        assert.equal(f.app.store.all<Evidence>('evidence').filter(item=>item.runId===run.id && item.title==='read_file').length,1);
        assert.doesNotMatch(JSON.stringify([run,events]),/DROPPED_FRAGMENT/);
        if (!repeat) {
            assert.equal(run.tasks[0].output,'Confermato dal documento.');
            assert.equal(run.tasks[0].metrics.outputTokens,8212);
        }
    });
    await t.test('Claude protocol failure is observable and never dispatches residual structured output',async()=>{
        const accepted=await f.request(thread+'/messages',{mode:'chat',routeId:route.id,text:'fixture-protocol-error',
            routing:{strategy:'pinned',fallbackRouteIds:[]}});
        assert.equal(accepted.status,202);
        await f.app.orchestrator.idle(accepted.data.id);
        const run=(await f.request('/api/runs/'+accepted.data.id)).data;
        assert.equal(run.status,'failed');
        assert.equal(run.budget.callsUsed,1);
        assert.equal(run.budget.outputTokensUsed,90,'Failed protocol still consumes the reported usage.');
        assert.equal(run.operations?.length ?? 0,0);
        assert.ok(run.tasks.every((task:{evidenceIds:string[]})=>task.evidenceIds.length===0));
        const events=f.app.store.replay(f.owner.user.id).filter(event=>event.runId===run.id);
        const protocol=events.filter(event=>event.type==='inference.provider_protocol');
        assert.equal(protocol.length,1);
        assert.deepEqual(protocol[0]?.data,{routeId:route.id,accountId:account.id,provider:'claude-cli',status:'error',
            subtype:'error_max_turns',numTurns:3,structuredOutputPresent:true,outputSchema:true,maxTurns:2,
            outputTokensPerTurn:2048,outputTokensReserved:4096,usage:{inputTokens:100,outputTokens:90}});
        assert.doesNotMatch(JSON.stringify(events),/Do not publish this provider text|must-not-exist/);
    });
    await t.test('a terminal success with invalid structured output is charged but never dispatched',async()=>{
        const accepted=await f.request(thread+'/messages',{mode:'chat',routeId:route.id,text:'fixture-invalid-structure',
            routing:{strategy:'pinned',fallbackRouteIds:[]}});
        assert.equal(accepted.status,202);
        await f.app.orchestrator.idle(accepted.data.id);
        const run=(await f.request('/api/runs/'+accepted.data.id)).data;
        assert.equal(run.status,'failed');
        assert.equal(run.budget.callsUsed,1);
        assert.equal(run.budget.outputTokensUsed,90);
        assert.equal(run.operations?.length ?? 0,0);
        assert.ok(run.tasks.every((task:{evidenceIds:string[]})=>task.evidenceIds.length===0));
    });
    const write = await f.request(thread + '/messages', {mode:'auto',routeId:route.id,text:'Crea una cartella vuota chiamata claude-test.',permissions:{write:true}});
    assert.equal(write.status, 202, JSON.stringify(write.data));
    await f.app.orchestrator.idle(write.data.id);
    const written = (await f.request(`/api/runs/${write.data.id}`)).data;
    assert.equal(written.status, 'succeeded', written.error);
    assert.equal(written.tasks.find((task: {role:string}) => task.role === 'coder').routeId, route.id);
    assert.ok((await stat(path.join(workspace, 'claude-test'))).isDirectory());
    assert.equal(turns, 2);
    const observedQuota = f.app.catalog.accounts(f.owner.user).find(item => item.id === account.id)?.quota;
    assert.equal(observedQuota?.observationSource, 'official-runtime');
    assert.equal(observedQuota?.windows?.[0]?.usedPercent, 25);

    f.app.config.defaultConversationModel = { providerId: local.providerId, model: local.model };
    const storedAccount = f.app.store.require<Account>('account', account.id);
    f.app.store.put('account', { ...storedAccount, quota: {
        ...observedQuota, cooldownUntil: observedQuota!.windows![0].resetAt,
        windows: [{ ...observedQuota!.windows![0], usedPercent: 100 }],
    } });
    const limited = await f.request('/api/conversations', { projectId: project.id, routeId: route.id, accountSelection: 'pinned' });
    assert.equal(limited.status, 201);
    assert.equal(limited.data.routeId, route.id);
    const fallback = await f.request(thread + '/messages', { mode: 'chat', routeId: route.id, text: 'Continue the marker from the same conversation.', routing: { strategy: 'pinned', fallbackRouteIds: [] } });
    assert.ok(fallback.status < 300, JSON.stringify(fallback.data));
    const deadline = Date.now() + 10000;
    while (true) {
        const message = (await f.request(thread)).data.messages.find((item: { role: string; runId: string }) => item.role === 'assistant' && item.runId === fallback.data.id);
        if (message?.status === 'complete') {
            assert.equal(message.routeId, local.id);
            assert.equal(message.routingNotice, 'cloud-quota-local');
            assert.equal(message.inference.origin, 'local');
            assert.match(lastLocalPrompt, /marker-claude/);
            break;
        }
        assert.ok(Date.now() < deadline, JSON.stringify((await f.request(`/api/runs/${fallback.data.id}`)).data));
        await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.equal(turns, 3);
    const switched = (await f.request(`/api/runs/${fallback.data.id}`)).data;
    assert.equal(switched.routeId, route.id);
    assert.equal(switched.budget.callsUsed, 1);
    assert.equal(switched.tasks[0].routing.requestedRouteId, route.id);
    assert.equal(switched.tasks[0].routing.chosenRouteId, local.id);
    assert.equal((await f.request(thread)).data.routeId, route.id);

    f.app.store.put('account', storedAccount);
    const rejected = await f.request(thread + '/messages', {
        mode: 'chat', routeId: route.id, text: 'Write the verification marker fixture-runtime-limit.',
        routing: { strategy: 'pinned', fallbackRouteIds: [backup.id] },
    });
    assert.ok(rejected.status < 300, JSON.stringify(rejected.data));
    const expires = Date.now() + 10000;
    while (true) {
        const run = (await f.request(`/api/runs/${rejected.data.id}`)).data;
        if (run.status === 'succeeded') {
            assert.equal(run.budget.callsUsed, 2);
            assert.equal(run.tasks[0].routing.requestedRouteId, route.id);
            assert.equal(run.tasks[0].routing.chosenRouteId, backup.id);
            assert.equal(JSON.parse(lastLocalPrompt).model, backup.model);
            assert.match(lastLocalPrompt, /marker-claude/);
            break;
        }
        assert.ok(!['failed', 'interrupted'].includes(run.status) && Date.now() < expires, JSON.stringify(run));
        await new Promise(resolve => setTimeout(resolve, 20));
    }
});

test('one connected account serves three team keys in direct chat, with isolated CLI, shared limits and private ownership', async t => {
    const provider = (id: string, kind: SeedProvider['kind']): SeedProvider => ({
        id, kind, label: id, tag: 'cloud', enabled: true, nodeIds: [], resourceGroupIds: [],
        models: [{model: id, label: id, capabilities: ['chat']}],
    });
    const f = await fixture(t, [provider('codex-team', 'codex'), provider('antigravity-team', 'antigravity')]);
    const math = f.app.store.createUser('Math', 'operator'), outsider = f.app.store.createUser('Other', 'operator');
    const viewer = f.app.store.createUser('Read only', 'viewer');
    const team = [f.owner, f.peer, math];
    const config = f.app.config;
    config.includedUsageOnly = true;
    config.teamCloudSubscriptions = true;
    config.inferenceTeamUserIds = [...team.map(actor => actor.user.id), viewer.user.id];
    const clause = provider('claude-team', 'claude-cli');
    config.providers.push({...clause, command: '/bin/false', sharedAccount: false,
        claudePersonalProfile: { ownerId:f.owner.user.id, directory: path.join(f.directory, 'claude-team'),
            identityHash: 'e'.repeat(64), extraUsageDisabled: true },
    });
    f.app.catalog.seed(f.owner.user);
    const account = (providerId: string) => f.app.catalog.accounts(f.owner.user).find(a => a.providerId === providerId)!;
    const claude = account(clause.id), codex = account('codex-team');
    config.codexNoReloadProfiles = {[codex.id]:'a'.repeat(64)};
    config.codexExtraCreditsProfiles = {[codex.id]:'b'.repeat(64)};
    const routes = [...f.app.store.all<ModelRoute>('model'), {id:'claude-haiku', providerId:clause.id, accountId:claude.id,
        model:'haiku', label:'Claude Haiku', nodeIds:[], resourceGroupIds:[], capabilities:['chat'], enabled:true} satisfies ModelRoute];
    for (const route of routes) {
        f.app.store.put('model', {...route, enabled:true, discoveryStatus:'present'});
        const ownerProfile = f.app.store.require<Account>('account', route.accountId);
        f.app.store.put('account', {...ownerProfile, status:'ready'});
    }

    const router = new RouteRouter(f.app.catalog);
    const reserve = (route: ModelRoute, user = f.peer.user) => router.reserve({
        user, preferredRouteId:route.id, purpose:'chat', accessUse:'interactive', isolatedChat:true,
        strategy:'pinned', maxWaitMs:0, signal:AbortSignal.timeout(2000)
    });
    for (const actor of team) {
        const state = (await f.request('/api/bootstrap', undefined, 'GET', actor.token)).data;
        assert.deepEqual(new Set(state.models.map((route: ModelRoute) => route.id)), new Set(routes.map(route => route.id)));
        assert.equal(state.models.find((route:ModelRoute)=>route.id==='claude-haiku').label,'Claude Haiku 5.5');
        assert.ok(state.accounts.every((item: Account) => item.shared && item.teamSubscription && item.ownerId === f.owner.user.id));
        assert.ok(!JSON.stringify(state).includes(f.directory));
        for (const route of routes) {
            const lease = await reserve(route, actor.user);
            try {
                assert.equal(lease.account.id, route.accountId);
                assert.equal(lease.connection.codexExtraCreditsIdentity, route.accountId === codex.id ? 'b'.repeat(64) : undefined);
                assert.equal(lease.connection.codexSharedIncludedOnly, actor !== f.owner && route.accountId === codex.id ? true : undefined);
                await lease.invoke(1, async () => ({ usage: {inputTokens:1, outputTokens:1} }));
            } finally { lease.release(); }
        }
    }
    for (const actor of [outsider, viewer]) {
        const state = (await f.request('/api/bootstrap', undefined, 'GET', actor.token)).data;
        assert.equal(state.models.length, 0);
    }
    assert.equal((await f.request('/api/accounts/' + codex.id + '/login', undefined, 'GET', f.peer.token)).status, 404);
    const p = (await f.request('/api/projects', {name:'Peer private project'}, 'POST', f.peer.token)).data;
    const thread = await f.request('/api/conversations', {projectId:p.id, routeId:routes[0]!.id}, 'POST', f.peer.token);
    assert.equal(thread.status, 201);
    assert.equal(thread.data.ownerId, f.peer.user.id);
    assert.equal(thread.data.visibility, 'private');
    assert.equal((await f.request('/api/conversations/' + thread.data.id + '/window', undefined, 'GET', math.token)).status, 404);

    const codexRoute = routes.find(route => route.accountId === codex.id)!;
    await assert.rejects(router.reserve({user:f.peer.user, preferredRouteId:codexRoute.id, purpose:'coder',
        accessUse:'orchestration', nativeAllowed:true, strategy:'pinned', signal:AbortSignal.timeout(2000)}), denied('PROVIDER_ACCESS_POLICY'));
    delete config.codexNoReloadProfiles;
    const sharedCodex = await reserve(codexRoute);
    assert.equal(sharedCodex.connection.codexSharedIncludedOnly, true);
    sharedCodex.release();
    delete config.codexExtraCreditsProfiles;
    await assert.rejects(reserve(codexRoute), denied('INCLUDED_USAGE_ONLY'));
    assert.equal((await f.request('/api/conversations', {projectId:p.id, routeId:codexRoute.id}, 'POST', f.peer.token)).status, 409);
    const codexAccount = f.app.store.require<Account>('account', codex.id);
    const at = new Date().toISOString();
    f.app.store.put('account', {...codexAccount, quota: {observedAt: at, observationSource: 'official-runtime', windows: [{
        label: 'Weekly', scope: 'codex-included', usedPercent: 100, resetAt: new Date(Date.now() + 3_600_000).toISOString(),
    }]}});
    const limited = (await f.request('/api/bootstrap', undefined, 'GET', f.peer.token)).data.interactiveRouteAvailability.find((entry: {routeId:string}) => entry.routeId === codexRoute.id);
    assert.equal(limited.status, 'disabled');
    assert.equal(limited.quotaLimited, true);
    assert.equal((await f.request('/api/conversations', {projectId:p.id, routeId:codexRoute.id}, 'POST', f.peer.token)).status, 201);
    await assert.rejects(reserve(codexRoute), denied('INCLUDED_USAGE_ONLY'));

    const lease = await reserve(routes.find(route => route.accountId === claude.id)!);
    config.inferenceTeamUserIds = config.inferenceTeamUserIds.filter(userId => userId !== f.peer.user.id);
    try { await assert.rejects(lease.invoke(1, async () => assert.fail('Revoked membership must stop dispatch')), denied('NOT_FOUND')); }
    finally { lease.release(); }
});

test('RC6 personal ACP is pinned to its owner, cannot become an orchestrator or delegated pool, and migration retains identity',async t=>{
    const f=await fixture(t,[{id:'agy',label:'ACP',kind:'antigravity',enabled:true,nodeIds:[],resourceGroupIds:[],models:[{model:'current',label:'Current'}]}]);
    const stored=f.app.store.all<ModelRoute>('model')[0];
    const route=f.app.store.put<ModelRoute>('model',{...stored,enabled:true,discoveryStatus:'present'});
    const account=f.app.store.require<Account>('account',route.accountId);
    const {accessPolicy:_,...legacy}=account;
    f.app.store.put('account',{...legacy,nativeProfile:'service',grantedUserIds:[f.peer.user.id],shared:true});
    const migrated=f.app.catalog.accounts(f.owner.user)[0];
    assert.equal(migrated.accessPolicy?.source,'migration');
    assert.equal(migrated.nativeProfile,'service');assert.equal(migrated.ownerId,account.ownerId);
    assert.deepEqual(migrated.grantedUserIds,[f.peer.user.id],'Historical grant data is preserved for review');
    assert.equal(f.app.catalog.models(f.peer.user).length,0,'Old native grants no longer authorize a personal profile');
    const router=new RouteRouter(f.app.catalog);
    const reserve=(more:Record<string,unknown>={})=>router.reserve({user:f.owner.user,preferredRouteId:route.id,purpose:'chat',nativeAllowed:true,accessUse:'interactive',strategy:'pinned',signal:AbortSignal.timeout(2000),...more});
    const lease=await reserve();lease.release();
    await assert.rejects(reserve({nativeAllowed:false,isolatedChat:true}),denied('NATIVE_TARGET'));
    f.app.store.put('account',{...migrated,nativeProfile:'isolated'});
    const textLease=await reserve({nativeAllowed:false,isolatedChat:true});
    assert.ok(textLease.connection.isolatedProfilePath);
    textLease.release();
    await assert.rejects(reserve({nativeAllowed:false,isolatedChat:true,accessUse:'orchestration',purpose:'coder'}),denied('NATIVE_TARGET'));
    await assert.rejects(reserve({nativeAllowed:false,isolatedChat:true,user:f.peer.user}),denied('NOT_FOUND'));
    await assert.rejects(reserve({strategy:'auto',accountSelection:'same-model'}),denied('PROVIDER_ACCESS_POLICY'));
    await assert.rejects(reserve({accessUse:'orchestration',purpose:'coder'}),denied('PROVIDER_ACCESS_POLICY'));
    await assert.rejects(router.reserve({user:f.owner.user,preferredRouteId:route.id,purpose:'chat',nativeAllowed:true,signal:AbortSignal.timeout(2000)}),denied('PROVIDER_ACCESS_POLICY'));
    const grant=await f.request('/api/accounts/'+account.id+'/delegates',{userIds:[f.peer.user.id],shared:false},'PUT');
    assert.equal(grant.status,403);assert.equal(grant.data.code,'PROVIDER_ACCESS_POLICY');
    assert.equal((await f.request('/api/accounts/'+account.id+'/delegates',{userIds:[],shared:false},'PUT')).status,200);
    assert.equal((await f.request('/api/connections',{providerId:'agy',accountId:account.id,accessPolicy:{authKind:'enterprise',permissions:{rotate:true}}})).status,400);
    assert.equal((await f.request('/api/accounts',{providerId:'agy',label:'Escalated',authKind:'enterprise'})).status,400);
    const provider=f.app.store.require<Provider>('provider','agy');
    const claimed={...migrated,accessPolicy:{...migrated.accessPolicy!,authKind:'enterprise' as const,source:'configuration' as const}};
    assert.equal(effectiveAccessPolicy(provider,claimed).permissions.interactive,false,'An unsupported auth label cannot enable native Enterprise');
    f.app.store.put('account',claimed);
    await assert.rejects(reserve(),denied('PROVIDER_ACCESS_POLICY'));
});

test('RC6 chat and tool probes retain independent evidence, and rejected authentication invalidates both',async t=>{
    let authFailure=false,toolsSupported=true;
    const endpoint=await upstream(t,(req,res)=>{
        let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>{
            const input=JSON.parse(body||'{}');res.setHeader('content-type','application/json');
            if(authFailure){res.writeHead(401);res.end(JSON.stringify({error:{message:'invalid credentials'}}));return;}
            if(input.tools){
                if(toolsSupported)res.end(JSON.stringify({choices:[{message:{role:'assistant',content:null,tool_calls:[{id:'echo',type:'function',function:{name:'yed1z_probe_echo',arguments:'{"value":"ready"}'}}]},finish_reason:'tool_calls'}]}));
                else {res.writeHead(400);res.end(JSON.stringify({error:{message:'tools are unsupported'}}));}
                return;
            }
            res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'OK'},finish_reason:'stop'}],usage:{prompt_tokens:5,completion_tokens:1}}));
        });
    });
    const f=await fixture(t,[seed(endpoint)]);
    const original=f.app.catalog.models(f.owner.user)[0];
    const route=f.app.store.put<ModelRoute>('model',{...original,capabilities:[],capabilitySource:'unknown',discoveryStatus:'present'});
    const verify='/api/models/'+route.id+'/verify';
    const toolOnly=await f.request(verify,{tools:true});assert.equal(toolOnly.status,200);
    assert.equal(toolOnly.data.checks.chat.state,'unknown','A tool call does not attest a separate plain-chat request');
    assert.deepEqual(f.app.catalog.models(f.owner.user)[0].effectiveCapabilities,['tools']);
    assert.equal((await f.request(verify,{})).status,200);
    const health=new ConnectionHealth(f.app.catalog),before=health.route(route).checks.chat;
    toolsSupported=false;
    assert.equal((await f.request(verify,{tools:true})).status,502);
    const after=health.route(route);
    assert.deepEqual(after.checks.chat,before);assert.equal(after.checks.tools.state,'failed');assert.equal(after.stage,'chat');
    assert.deepEqual(f.app.catalog.models(f.owner.user)[0].effectiveCapabilities,['chat']);
    authFailure=true;
    const failed=await f.request(verify,{tools:true});assert.equal(failed.status,502);
    assert.equal(failed.data.code,'PROVIDER_AUTH_REQUIRED');
    const rejected=health.route(route);assert.equal(rejected.checks.chat.state,'failed');assert.equal(rejected.checks.tools.state,'failed');assert.equal(rejected.stage,'unavailable');
    assert.equal(f.app.store.require<Account>('account',route.accountId).accessIssue?.kind,'authentication');
});

test('RC6 request-scoped HTTP 403 fails once without poisoning the account or rotating; explicit authentication still blocks',async t=>{
    let calls=0,denial:'request'|'auth'|undefined;
    const endpoint=await upstream(t,(req,res)=>{
        calls++;req.resume();req.on('end',()=>{
            res.setHeader('content-type','application/json');
            if(denial){res.writeHead(403);res.end(JSON.stringify({error:{code:denial==='request'?'content_policy_violation':'invalid_credentials',message:denial==='request'?'This particular request is disallowed.':'Invalid credentials'}}));return;}
            res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'OK'},finish_reason:'stop'}]}));
        });
    });
    const f=await fixture(t,[seed(endpoint)]),route=f.app.catalog.models(f.owner.user)[0];
    const spare=f.app.catalog.addAccount(f.owner.user,'http','Spare');
    const alternate=f.app.store.put<ModelRoute>('model',{...route,id:'spare-route',accountId:spare.id});
    const send=()=>f.request('/v1/chat/completions',{model:route.id,messages:[{role:'user',content:'Fixture'}],routing:{strategy:'auto',fallbackRouteIds:[alternate.id]}});
    assert.equal((await send()).status,200);
    denial='request';const refused=await send();
    assert.ok(refused.status>=400);assert.notEqual(refused.data.error?.code,'PROVIDER_AUTH_REQUIRED');
    assert.equal(calls,2,'A request refusal is not retried on the spare account');
    assert.equal(f.app.store.require<Account>('account',route.accountId).accessIssue,undefined);
    denial=undefined;assert.equal((await send()).status,200);assert.equal(calls,3,'The same valid identity can serve a new request');
    denial='auth';const unauthenticated=await send();assert.equal(unauthenticated.data.error.code,'PROVIDER_AUTH_REQUIRED');
    assert.equal(f.app.store.require<Account>('account',route.accountId).accessIssue?.kind,'authentication');
    denial=undefined;assert.equal((await send()).data.error.code,'PROVIDER_AUTH_REQUIRED');assert.equal(calls,4,'An explicit authentication failure requires repair before another dispatch');
});

test('RC6 a forbidden catalog preserves an already working account and its routes on discovery and connection retry',async t=>{
    let generations=0;
    const endpoint=await upstream(t,(req,res)=>{
        req.resume();req.on('end',()=>{
            res.setHeader('content-type','application/json');
            if(req.url?.endsWith('/models')){res.writeHead(403);res.end(JSON.stringify({error:{code:'catalog_scope_denied',message:'Catalog listing is not available for this endpoint.'}}));return;}
            generations++;res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'OK'},finish_reason:'stop'}]}));
        });
    });
    const f=await fixture(t,[seed(endpoint)]),route=f.app.catalog.models(f.owner.user)[0];
    const send=()=>f.request('/v1/chat/completions',{model:route.id,messages:[{role:'user',content:'Fixture'}]});
    assert.equal((await send()).status,200);
    const accountBefore=f.app.store.require<Account>('account',route.accountId);
    assert.equal(accountBefore.status,'ready');
    const discovery=await f.request('/api/accounts/'+route.accountId+'/discover',{});
    assert.equal(discovery.data.code,'CATALOG_FORBIDDEN');
    assert.equal(f.app.store.require<Account>('account',route.accountId).status,'ready');
    const reconnect=await f.request('/api/connections',{providerId:'http',accountId:route.accountId});
    assert.equal(reconnect.data.status,'unavailable');assert.equal(reconnect.data.account.status,'ready');
    assert.equal(reconnect.data.account.accessIssue,undefined);
    assert.equal(f.app.catalog.models(f.owner.user)[0].id,route.id);
    assert.equal((await send()).status,200);assert.equal(generations,2);
});

for (const code of ['service_disabled','tos_violation']) test(`RC6 ${code} persists quarantine, prevents automatic fallback and cannot be cleared by quota or a late success`,async t=>{
    let calls=0;
    const endpoint=await upstream(t,(_req,res)=>{calls++;res.writeHead(429,{'content-type':'application/json','retry-after':'1'});res.end(JSON.stringify({error:{code,message:'Request rejected'}}));});
    const f=await fixture(t,[seed(endpoint)]);
    const route=f.app.catalog.models(f.owner.user)[0];
    const spare=f.app.catalog.addAccount(f.owner.user,'http','Spare');
    const alternate=f.app.store.put<ModelRoute>('model',{...route,id:'alternate',accountId:spare.id});
    const first=await f.request('/v1/chat/completions',{model:route.id,messages:[{role:'user',content:'Test'}],routing:{strategy:'auto',fallbackRouteIds:[alternate.id]}});
    assert.equal(first.status,403);assert.equal(first.data.error.code,'PROVIDER_SUSPENDED');assert.equal(calls,1,'No second-account retry after explicit enforcement');
    const account=f.app.store.require<Account>('account',route.accountId);
    assert.equal(account.accessIssue?.kind,code==='service_disabled'?'service-disabled':'terms-restricted');assert.equal(account.status,'error');
    f.app.catalog.succeeded(account);f.app.catalog.quota(account,{state:'known',source:'provider-headers',remainingRequests:100,observedAt:new Date().toISOString()});
    assert.equal(f.app.store.require<Account>('account',route.accountId).status,'error');
    const second=await f.request('/v1/chat/completions',{model:route.id,messages:[{role:'user',content:'Test again'}],routing:{strategy:'auto',fallbackRouteIds:[alternate.id]}});
    assert.equal(second.status,403);assert.equal(calls,1);
    await assert.rejects(f.app.catalog.discover(f.owner.user,account.id,AbortSignal.timeout(2000)),denied('PROVIDER_SUSPENDED'));
    const reconnect=await f.request('/api/connections',{accountId:account.id,providerId:'http'});
    assert.equal(reconnect.data.status,'quarantined');assert.equal(reconnect.data.nextAction,undefined);assert.equal(calls,1);
});

test('RC6 the Gemini API path uses the configured API credential and remains eligible for authorized orchestration',async t=>{
    let calls=0;
    const endpoint=await upstream(t,(req,res)=>{
        calls++;assert.equal(req.headers['x-goog-api-key'],'fixture-api-credential');
        assert.match(req.url??'',/models\/m:(?:streamG|g)enerateContent/);
        req.resume();req.on('end',()=>{res.setHeader('content-type','application/json');res.end(JSON.stringify({candidates:[{content:{role:'model',parts:[{text:'API OK'}]},finishReason:'STOP'}],usageMetadata:{promptTokenCount:2,candidatesTokenCount:2}}));});
    });
    const f=await fixture(t,[{...seed(endpoint),kind:'gemini'}]);
    const route=f.app.catalog.models(f.owner.user)[0],account=f.app.store.require<Account>('account',route.accountId);
    f.app.store.setSecret(account.id,'fixture-api-credential');f.app.store.put('account',{...account,hasSecret:true});
    const exposed=f.app.catalog.accounts(f.owner.user)[0];
    assert.equal(exposed.accessPolicy?.authKind,'api');assert.equal(exposed.accessPolicy?.permissions.orchestrate,true);
    const response=await f.request('/v1/chat/completions',{model:route.id,messages:[{role:'user',content:'Test API'}]});
    assert.equal(response.status,200,JSON.stringify(response.data));assert.equal(response.data.choices[0].message.content,'API OK');assert.equal(calls,1);
    assert.ok(!JSON.stringify(exposed).includes('fixture-api-credential'));
});

test('RC6 explicit access review uses CAS and one scoped generation; failure keeps quarantine and success revalidates chat only',async t=>{
    let restored=false,calls=0;
    const endpoint=await upstream(t,(req,res)=>{
        calls++;let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>{
            const payload=JSON.parse(body);assert.equal(payload.model,'m');assert.equal(payload.tools,undefined);
            res.setHeader('content-type','application/json');
            if(!restored){res.writeHead(403);res.end(JSON.stringify({error:{code:'service_disabled',message:'Request rejected'}}));return;}
            res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'OK'},finish_reason:'stop'}],usage:{prompt_tokens:20,completion_tokens:1}}));
        });
    });
    const f=await fixture(t,[seed(endpoint)]),route=f.app.catalog.models(f.owner.user)[0];
    const health=new ConnectionHealth(f.app.catalog);
    health.record(route,{chat:{state:'verified',detail:'Earlier chat',source:'generation'},tools:{state:'verified',detail:'Earlier tools',source:'generation'}},f.owner.user.id);
    assert.equal((await f.request('/v1/chat/completions',{model:route.id,messages:[{role:'user',content:'One request'}]})).status,403);
    const account=f.app.store.require<Account>('account',route.accountId),expected=account.accessIssue!.observedAt;
    const policy=effectiveAccessPolicy(f.app.store.require<Provider>('provider',account.providerId),account);
    const endpointReview='/api/accounts/'+account.id+'/access-review';
    const request={routeId:route.id,expectedIssueObservedAt:expected,note:'Provider support confirmed restoration; verify this same account once.'};
    const peer=await fetch(f.url+endpointReview,{method:'POST',headers:{Authorization:'Bearer '+f.peer.token,'Content-Type':'application/json'},body:JSON.stringify(request)});
    assert.equal(peer.status,404);assert.equal(calls,1,'A delegated or shared HTTP account does not delegate repair authority');
    assert.equal((await f.request(endpointReview,{...request,expectedIssueObservedAt:'old-version'})).status,409);assert.equal(calls,1);
    assert.equal((await f.request(endpointReview,{...request,note:'ok'})).status,400);assert.equal(calls,1);
    const denied=await f.request(endpointReview,request);assert.equal(denied.status,403);assert.equal(calls,2);
    assert.equal(f.app.store.require<Account>('account',account.id).accessIssue?.observedAt,expected);
    restored=true;
    const repaired=await f.request(endpointReview,request);assert.equal(repaired.status,200,JSON.stringify(repaired.data));assert.equal(calls,3);
    assert.equal(repaired.data.account.accessIssue,undefined);assert.deepEqual(repaired.data.account.accessPolicy,policy);
    assert.equal(repaired.data.readiness.checks.chat.state,'verified');assert.equal(repaired.data.readiness.checks.tools.state,'unknown');
    assert.ok(!health.effectiveCapabilities(route).includes('tools'));
    assert.deepEqual(f.app.store.all<{status:string}>('provider-access-review').map(record=>record.status).sort(),['failed','verified']);
    assert.equal((await f.request(endpointReview,request)).status,409);assert.equal(calls,3);
});

test('RC6 ACP rejects explicit service enforcement without exposing raw error data; client version is the release version',async t=>{
    const f=await fixture(t,[{id:'agy',label:'ACP',kind:'antigravity',command:process.execPath,enabled:true,nodeIds:[],resourceGroupIds:[]}]);
    const cli=path.join(f.directory,'fixture-cli.cjs'),log=path.join(f.directory,'initialization.json');
    await writeFile(cli,`const fs=require('node:fs'),rl=require('node:readline').createInterface({input:process.stdin});
rl.on('line',line=>{const m=JSON.parse(line);if(m.method==='initialize'){fs.writeFileSync(${JSON.stringify(log)},JSON.stringify(m.params.clientInfo));process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{protocolVersion:1,authMethods:[],agentCapabilities:{}}})+'\\n');}else if(m.method==='session/new'){process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,error:{code:-32000,message:'service_disabled sensitive-fixture-secret',data:{token:'sensitive-fixture-secret'}}})+'\\n');}});`);
    const provider=f.app.store.require<Provider>('provider','agy');f.app.store.put('provider',{...provider,args:[cli]});
    const account=f.app.catalog.accounts(f.owner.user)[0];
    await assert.rejects(f.app.catalog.discover(f.owner.user,account.id,AbortSignal.timeout(4000)),denied('PROVIDER_SUSPENDED'));
    const saved=f.app.store.require<Account>('account',account.id);
    assert.equal(saved.accessIssue?.kind,'service-disabled');assert.ok(!JSON.stringify(saved).includes('sensitive-fixture-secret'));
    assert.deepEqual(JSON.parse(await readFile(log,'utf8')),{name:'yed1z',title:'yed1z Control Room',version:VERSION});
    const review=await f.request('/api/accounts/'+account.id+'/access-review',{expectedIssueObservedAt:saved.accessIssue!.observedAt,routeId:'not-used',note:'Verified the same profile with provider support.'});
    assert.equal(review.status,409);assert.equal(review.data.code,'ACCESS_REVIEW_UNSUPPORTED');
    await assert.rejects(f.app.catalog.discover(f.owner.user,account.id,AbortSignal.timeout(2000)),denied('PROVIDER_SUSPENDED'));
});
