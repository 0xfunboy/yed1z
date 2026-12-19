import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.ts';
import { Catalog } from '../src/catalog.ts';
import { Scheduler } from '../src/scheduler.ts';
import { defaultConfig, type Config } from '../src/config.ts';
import type { Account, ModelRoute, Project, Provider, RoutingPreferences } from '../src/contracts.ts';
import { id, now } from '../src/util.ts';
import { chooseTeamRoute } from '../src/team-routing.ts';
import { recentRouteHistory } from '../src/route-history.ts';
import { defaultIntelligence } from '../src/shared/intelligent.ts';
import { teamWorkload, type TeamWorkload } from '../src/shared/team-models.ts';
import type { SelectionRequirements } from '../src/adaptive-routing.ts';

async function fixture(t: test.TestContext) {
    const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-adaptive-'));
    const store = new Store(directory);
    t.after(async () => { store.close(); await rm(directory, { recursive:true, force:true }); });
    const owner = store.createUser('Operator', 'admin').user;
    const local = (id: string, contextWindow: number, capabilities: string[]) => ({
        id, label:id, kind:'openai-compatible' as const, enabled:true, baseUrl:'http://127.0.0.1:1/v1', tag:'cluster' as const,
        nodeIds:[id], resourceGroupIds:[id], models:[{model:id, label:id, capabilities, contextWindow}]
    });
    const config: Config = {
        ...defaultConfig(), includedUsageOnly:true, isolatedAntigravityText:true,
        nodes:['small','large'].map(id => ({id, label:id, kind:'server', capabilities:['inference']})),
        resourceGroups:['small','large'].map(id => ({id, label:id, nodeIds:[id], capacity:1})),
        providers:[
            local('small', 32_768, ['chat','tools']),
            local('large', 196_608, ['chat','tools','vision']),
            ...(['codex','antigravity'] as const).map(kind => ({
                id:kind, kind, label:kind, command:kind, enabled:true, nodeIds:[], resourceGroupIds:[],
                models:[{model:kind==='codex'?'gpt-6.3-astra':'gemini-4-neon', label:kind, capabilities:['chat'], contextWindow:196_608}]
            }))
        ],
        defaultConversationModel:{providerId:'small',model:'small'}
    };
    const scheduler = new Scheduler(config.resourceGroups);
    const catalog = new Catalog(store, config, scheduler);
    catalog.seed(owner);
    for (const account of store.all<Account>('account')) {
        const codex = account.providerId==='codex';
        if (codex) config.codexNoReloadProfiles = {[account.id]:'a'.repeat(64)};
        store.put('account', {...account, status:'ready', ...(codex ? {
            codexIncludedUsage:{eligible:true, observedAt:now(), reason:''},
            quota:{source:'provider', observationSource:'official-runtime', observedAt:now(),
                windows:[{label:'weekly', usedPercent:10, resetAt:new Date(Date.now()+60_000).toISOString()}]}
        } : {})});
    }
    for (const route of store.all<ModelRoute>('model')) store.put('model', {...route, enabled:true, discoveryStatus:'present'});
    const routes = Object.fromEntries(catalog.models(owner).map(r => [r.providerId,r]));
    const project: Project = {id:id('prj'), ownerId:owner.id, name:'Adaptive', description:'', memberIds:[],
        routes:{primary:routes.small.id}, verifyRecipeIds:[], createdAt:now(), updatedAt:now()};
    store.put('project',project);
    const routing: RoutingPreferences = {strategy:'auto', intentRouting:true, intelligent:defaultIntelligence(), fallbackRouteIds:[]};
    const choose = (workload: TeamWorkload, requirements: SelectionRequirements={}, mission=false) =>
        chooseTeamRoute(catalog,owner,project,catalog.models(owner),'request',workload,mission,routing,()=>false,requirements);
    return {store,owner,config,catalog,scheduler,project,routes,routing,choose};
}

test('lightweight classification separates transformations, interfaces, coding and complex operations', () => {
    assert.equal(teamWorkload('Riassumi questo audit. '+ 'a'.repeat(11000),false),'quick');
    assert.equal(teamWorkload('Rendi responsive la webview',false),'frontend');
    assert.equal(teamWorkload('Correggi il traceback',false),'coding');
    assert.equal(teamWorkload('Analizza il deadlock nel backend',false),'deep');
    assert.equal(teamWorkload('Translate code',true),'coding');
    assert.equal(teamWorkload('Che cosa sai?',false),'general');
});

test('balanced routing conserves included quota for routine work and admits qualified cloud on complex work', async t => {
    const {routes,routing,choose} = await fixture(t);
    const short = choose('quick')!;
    assert.equal(short.route.id,routes.small.id);
    assert.deepEqual(short.fallbackRouteIds,[routes.large.id,routes.codex.id]);
    assert.match(short.reason!,/preservare la quota/);
    assert.equal(choose('deep')?.route.id,routes.codex.id);
    routing.intelligent!.preference='prefer-local';
    assert.equal(choose('deep')?.route.id,routes.large.id);
    routing.intelligent!.preference='local-only';
    assert.deepEqual(choose('deep')?.fallbackRouteIds,[routes.small.id]);
    assert.equal(choose('deep',{excludeIds:[routes.small.id,routes.large.id]}),undefined);
});

test('busy local models keep a grace period before equally suitable cloud and manual choices remain primary', async t => {
    const {routes,choose,scheduler,routing} = await fixture(t);
    const held = await scheduler.acquire(['small','large'],AbortSignal.timeout(2000));
    try {
        assert.equal(choose('general')?.route.id,routes.small.id);
        assert.equal(choose('general',{preferredId:routes.large.id})?.route.id,routes.large.id);
        routing.intelligent!.saveQuota=false;
        assert.equal(choose('general')?.route.id,routes.codex.id);
        routing.intelligent!.switchModel=false;
        assert.deepEqual(choose('general',{preferredId:routes.large.id})?.fallbackRouteIds,[]);
        assert.equal(choose('general',{preferredId:routes.large.id,excludeIds:[routes.large.id]}),undefined);
    } finally { held(); }
});

test('live catalog, context budget, quality and image constraints filter alternatives before scoring', async t => {
    const {routes,choose,routing,store} = await fixture(t);
    assert.equal(choose('quick',{minimumContextTokens:25000})?.route.id,routes.large.id);
    assert.equal(choose('general',{imageAttachments:true})?.route.id,routes.large.id);
    assert.equal(choose('general',{imageAttachments:true,excludeIds:[routes.large.id]}),undefined);
    const newRoute = store.put<ModelRoute>('model',{...routes.large,id:id('mdl'),model:'new-runtime-model',
        routingEstimate:{source:'measured',observedAt:now(),qualityTier:9,inputPerMillion:0,outputPerMillion:0,currency:'EUR'}});
    assert.equal(choose('coding',{includeTools:true})?.route.id,newRoute.id);
    routing.minimumQualityTier=8;
    assert.deepEqual(choose('coding')?.fallbackRouteIds,[]);
    store.put('model',{...newRoute,discoveryStatus:'missing'});
    assert.equal(choose('coding'),undefined);
});

test('isolated subscriptions, cooldown and quota reserves cannot be bypassed via fallback, account or requester', async t => {
    const {routes,store,choose,routing,config,owner,project,catalog} = await fixture(t);
    const account = store.require<Account>('account',routes.codex.accountId);
    routing.fallbackRouteIds=[routes.codex.id,routes.antigravity.id];
    assert.equal(choose('deep',{preferredId:routes.antigravity.id}),undefined);
    assert.deepEqual(choose('deep',{},true)?.fallbackRouteIds,[routes.small.id]);
    const peer = store.createUser('Peer','operator').user;
    assert.equal(chooseTeamRoute(catalog,peer,project,catalog.models(peer),'task','deep',false,routing,()=>false)
        ?.fallbackRouteIds.includes(routes.codex.id),false);
    store.put('account',{...account, quota:{...account.quota, windows:[{label:'5h',usedPercent:1},{label:'weekly',usedPercent:91}]}});
    assert.deepEqual(choose('deep')?.fallbackRouteIds,[routes.small.id]);
    store.put('account',{...account, quota:{...account.quota, cooldownUntil:new Date(Date.now()+30_000).toISOString()}});
    assert.deepEqual(choose('deep')?.fallbackRouteIds,[routes.small.id]);
    store.put('account',account);
    config.codexExtraCreditsProfiles = {[account.id]:'b'.repeat(64)};
    assert.equal(account.ownerId,owner.id);
    assert.deepEqual(choose('deep')?.fallbackRouteIds,[routes.small.id]);
});

test('history learns from the actual route and workload, isolated by project and actor, excluding interrupted turns', async t => {
    const {routes,store,owner,project,choose,routing} = await fixture(t);
    routing.intelligent!.preference='local-only';
    const sample = (status:string,workload='coding',actor=owner.id,projectId=project.id) => {
        const runId=id('run');
        store.put('run',{id:runId,ownerId:actor,projectId,createdAt:now()});
        const emit = (type:string,data:Record<string,unknown>)=>store.emit({type,runId,ownerId:actor,projectId,data});
        emit('request.classified',{mode:'chat'});
        emit('request.model_preselected',{workload,routeId:routes.large.id});
        emit('inference.completed',{routeId:routes.small.id,ttftMs:3000,decodeTokensPerSecond:4});
        emit('run.updated',{status});
    };
    assert.equal(choose('coding')?.route.id,routes.small.id);
    sample('succeeded','general');
    sample('succeeded','coding',id('other'));
    sample('succeeded','coding',owner.id,id('other'));
    sample('interrupted');
    assert.equal(recentRouteHistory(store,owner.id,project.id,'coding',false).size,0);
    for (let n=0;n<5;n++) sample('failed');
    const history=recentRouteHistory(store,owner.id,project.id,'coding',false);
    assert.equal(history.get(routes.small.id)?.failed,5);
    assert.equal(history.has(routes.large.id),false);
    assert.equal(choose('coding')?.route.id,routes.large.id);
});

test('private installations admit the configured project primary but never infer local origin from a model label', async t => {
    const {routes,store,project,config,choose,routing} = await fixture(t);
    config.includedUsageOnly=false;
    config.cliAndLocalOnly=false;
    delete config.defaultConversationModel;
    for (const id of ['small','large']) {
        const provider=store.require<Provider>('provider',id);
        store.put('provider',{...provider,baseUrl:'https://remote.example/v1',tag:'local'});
    }
    const selected = choose('general');
    assert.equal(selected?.route.id,project.routes.primary);
    assert.deepEqual(selected?.fallbackRouteIds,[]);
    routing.fallbackRouteIds=[routes.large.id];
    assert.deepEqual(choose('general',{preferredId:routes.small.id})?.fallbackRouteIds,[routes.large.id]);
    routing.intelligent!.preference='local-only';
    assert.equal(choose('general'),undefined);
});

test('both short and weekly windows are binding even if only one is resetting soon', async t => {
    const {routes,store,choose} = await fixture(t);
    const account=store.require<Account>('account',routes.codex.accountId);
    const short = {label:'5h',windowMinutes:300,usedPercent:50,resetAt:new Date(Date.now()+60_000).toISOString()};
    const weekly = {label:'weekly',windowMinutes:10_080,usedPercent:50,resetAt:new Date(Date.now()+86400_000).toISOString()};
    const cloud = {excludeIds:[routes.small.id,routes.large.id]};
    store.put('account',{...account, quota:{...account.quota,windows:[short]}});
    const soon=choose('general',cloud)!.score!;
    store.put('account',{...account, quota:{...account.quota,windows:[short,weekly]}});
    assert.ok(choose('general',cloud)!.score!<soon);
    store.put('account',{...account, quota:{...account.quota,windows:[short,{...weekly,usedPercent:98}]}});
    assert.equal(choose('general',cloud),undefined);
});
