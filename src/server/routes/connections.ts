import type { IncomingMessage,ServerResponse } from 'node:http';
import { updateAccountRoutingPolicy } from '../../account-routing-settings.ts';
import type { InferenceRequest,InferenceResult } from '../../adapters/types.ts';
import type { Catalog } from '../../catalog.ts';
import { managedWindow, type Config } from '../../config.ts';
import { ConnectionHealth } from '../../connection-health.ts';
import type { ConnectionInput } from '../../connection-types.ts';
import type { Connections } from '../../connections.ts';
import type { Account,ModelRoute,Project,Provider,User } from '../../contracts.ts';
import { configuredReasoningEfforts, reasoningDispatch, reasoningEffortFormat, supportsOperatorReasoning } from '../../model-reasoning.ts';
import { validateRouteCostEstimate } from '../../route-cost.ts';
import { RouteRouter } from '../../routing.ts';
import type { Store } from '../../store.ts';
import { AppError,assert,endpoint,id,integer,now,safeError,str,textList } from '../../util.ts';
import { operator } from '../auth.ts';
import { body,json } from '../http.ts';
import { reviewProviderAccess } from '../provider-access-review.ts';

function windowSetting(config: Config, providerId: string, model: string, value: unknown) {
    const limit = managedWindow(config.providers.find(p=>p.id===providerId),model);
    const contextWindow = value === undefined ? limit : integer(value,16384,Math.min(4096,limit ?? 4096),limit ?? 2_000_000);
    return {contextWindow, operatorContextWindow:limit && contextWindow !== limit ? contextWindow : undefined};
}

export interface ConnectionRoutesContext {
    config: Config;
    store: Store;
    catalog: Catalog;
    connections: Connections;
    shutdown: AbortSignal;
    complete: (request: InferenceRequest) => Promise<InferenceResult>;
    changed: (user: User, projectId?: string) => void;
    catalogChanged: (account: Account) => void;
    authenticate: () => User;
}

function updateReasoning(route: ModelRoute, provider: Provider, input: Record<string, unknown>, visible: ModelRoute): void {
    if (input.supportedReasoningEfforts === undefined && input.reasoningEffortFormat === undefined) return;
    assert(supportsOperatorReasoning(provider), 400, 'REASONING', 'Solo i motori locali compatibili con Chat Completions accettano livelli dichiarati dall’operatore.');
    if (input.supportedReasoningEfforts === null) {
        assert(input.reasoningEffortFormat === undefined, 400, 'REASONING', 'Rimuovi anche il formato insieme ai livelli dichiarati.');
        delete route.supportedReasoningEfforts;
        delete route.reasoningEffortFormat;
        delete route.defaultReasoningEffort;
        delete route.reasoningEffortsOverridden;
        return;
    }
    route.reasoningEffortFormat = input.reasoningEffortFormat === undefined ? visible.reasoningEffortFormat : reasoningEffortFormat(input.reasoningEffortFormat);
    route.supportedReasoningEfforts = configuredReasoningEfforts(input.supportedReasoningEfforts ?? visible.supportedReasoningEfforts, route.reasoningEffortFormat);
    route.reasoningEffortsOverridden = true;
}

/** Provider onboarding, identity and capability lifecycle share one HTTP surface. */
export async function connectionRoutes(context: ConnectionRoutesContext, req: IncomingMessage, res: ServerResponse, user: User, url: URL): Promise<boolean> {
    const pathname = url.pathname, method = req.method ?? 'GET';
    const segments = pathname.split('/').filter(Boolean), key = segments[2];
    if (segments[1]==='accounts' && segments.length===4 && segments[3]==='isolated-missions' && ['GET','POST'].includes(method)) {
        res.setHeader('Cache-Control','no-store');
        // The separate administrative surface cannot be reached through account edits or bootstrap projections.
        assert(user.role==='admin',403,'FORBIDDEN','Solo un amministratore può autorizzare le missioni isolate.');
        const input=method==='POST'?await body(req):undefined;
        const actor=context.authenticate();
        assert(actor.id===user.id && actor.role==='admin',403,'FORBIDDEN','L’autorizzazione amministrativa è cambiata.');
        const account=context.store.require<Account>('account',key), provider=context.store.require<Provider>('provider',account.providerId);
        assert(!account.removedAt && context.catalog.canUseAccount(actor,account),404,'NOT_FOUND','Account non disponibile.');
        assert(['codex','antigravity'].includes(provider.kind) || provider.kind==='claude-cli' && provider.claudeSubscription,
            409,'ISOLATED_MISSION_ACCESS','Questo collegamento non offre missioni isolate con quota inclusa.');
        const eligible=context.store.all<User>('user').filter(candidate=>['admin','operator'].includes(candidate.role) &&
            context.config.inferenceTeamUserIds?.includes(candidate.id) && context.catalog.teamSubscription(candidate,provider,account))
            .map(({id,name,role})=>({id,name,role}));
        if(input) {
            assert(Object.keys(input).every(k=>k==='userIds' || k==='expectedRevision'),400,'INVALID','Impostazione missioni non valida.');
            const userIds=[...new Set(textList(input.userIds,32))], revision=account.isolatedMissionGrant?.revision ?? 0;
            assert(Number.isSafeInteger(input.expectedRevision) && input.expectedRevision===revision,409,'STALE_MISSION_GRANT','Le autorizzazioni sono cambiate. Riapri la configurazione.');
            assert(!userIds.length || account.status==='ready' && context.catalog.isolatedMissionEligible(provider,account),409,'ISOLATED_MISSION_ACCESS','Verifica prima il profilo isolato e la quota inclusa.');
            assert(userIds.every(id=>eligible.some(candidate=>candidate.id===id)),400,'ISOLATED_MISSION_ACCESS','Operatore non disponibile per questo account.');
            account.isolatedMissionGrant={userIds,grantedBy:actor.id,grantedAt:now(),revision:revision+1,binding:context.catalog.isolatedMissionBinding(provider,account)};
            context.store.put('account',account);
            context.catalogChanged(account);
            context.store.emit({ownerId:actor.id,type:'account.mission-grant.changed',data:{accountId:account.id,revision:revision+1,userIds}});
        }
        const grant=account.isolatedMissionGrant;
        json(res,200,{accountId:account.id,label:account.label,eligible,userIds:grant?.userIds ?? [],revision:grant?.revision ?? 0,
            eligibleNow:account.status==='ready' && context.catalog.isolatedMissionEligible(provider,account),
            bindingCurrent:!grant || grant.binding===context.catalog.isolatedMissionBinding(provider,account),grantedAt:grant?.grantedAt});
        return true;
    }
    if (segments[1]==='accounts' && segments.length===4 && segments[3]==='access-review' && method==='POST') {
        const disconnected=new AbortController();res.once('close',()=>disconnected.abort());
        const result=await reviewProviderAccess(context,user,key,await body(req),AbortSignal.any([disconnected.signal,context.shutdown,AbortSignal.timeout(45000)]));
        json(res,200,result);return true;
    }
    if (pathname === '/api/connections/options' && method === 'GET') {
        json(res, 200, context.connections.options(user));
        return true;
    }

    if (segments[1] === 'models' && segments.length === 4 && segments[3] === 'verify' && method === 'DELETE') {
        const route=context.store.require<ModelRoute>('model',key);
        const {account} = context.connections.managedAccount(user, route.accountId);
        const health=new ConnectionHealth(context.catalog);
        context.store.transaction(()=>health.clear(key));
        context.catalogChanged(account);
        json(res,200,health.route(route));return true;
    }
    if (segments[1] === 'models' && segments.length === 4 && segments[3] === 'verify' && method === 'POST') {
        const input = await body(req);
        assert(Object.keys(input).every(k => k === 'tools'), 400, 'INVALID', 'Opzione di verifica non valida.');
        assert(input.tools === undefined || typeof input.tools === 'boolean', 400, 'INVALID', 'Verifica strumenti non valida.');
        const route = context.catalog.resolve(user, key);
        assert(!['codex', 'antigravity', 'claude-cli'].includes(route.provider.kind), 409, 'NATIVE_PROBE', 'Per verificare la CLI usa una conversazione. Il catalogo non certifica l’accesso al modello.');
        const disconnected=new AbortController();
        res.once('close',()=>disconnected.abort());
        const scope = AbortSignal.any([disconnected.signal, context.shutdown]);
        let generation: AbortSignal | undefined;
        const assertRequest = () => {
            (generation ?? scope).throwIfAborted();
            try {
                const current = context.authenticate();
                assert(current.id === user.id && current.role !== 'viewer', 403, 'FORBIDDEN', 'La verifica non è più autorizzata.');
                // This is an authority check, not a second admission. A successful
                // probe may have just consumed the last provider credit.
                const model = context.store.get<ModelRoute>('model', key);
                const account = model && context.store.get<Account>('account', model.accountId);
                const provider = model && context.store.get<Provider>('provider', model.providerId);
                assert(model?.enabled && provider?.enabled && account && context.catalog.canUseAccount(current, account),
                    403, 'FORBIDDEN', 'Il collegamento non è più autorizzato.');
            } catch (error) {
                disconnected.abort(error);
                throw error;
            }
        };
        // The capability being exercised need not already be declared or verified.
        // Otherwise a successful tools-only test can make plain-chat verification
        // impossible for an initially unknown catalog entry.
        const lease = await new RouteRouter(context.catalog).reserve({ user, preferredRouteId: key, strategy: 'pinned', accessUse:'probe', creditTokens:220, priority: 'background', maxWaitMs: 8000, signal: scope, waitForExternal: true });
        const health = new ConnectionHealth(context.catalog);
        let probe: ReturnType<ConnectionHealth['begin']> | undefined;
        try {
            assertRequest();
            probe=health.begin(lease.route,user.id);
            // A cold launch has its own deadline. Observe the switch even if
            // the caller leaves, then recheck before starting the probe.
            await context.catalog.activate(lease.provider.id, scope, undefined, { userId: user.id }, context.shutdown);
            assertRequest();
            // A short echo probe needs its 128 tokens for the response itself.
            // Never assume a model accepts a switch its contract doesn't offer.
            const effort = supportsOperatorReasoning(lease.provider) && lease.route.supportedReasoningEfforts?.includes('none')
                ? reasoningDispatch(lease.route, 'none') : {};
            const result = await lease.invoke(220, () => {
                assertRequest();
                generation = AbortSignal.any([scope, AbortSignal.timeout(60_000)]);
                return context.complete({ connection: lease.connection, secret: lease.secret,
                    model: { id: lease.route.model, maxOutputTokens: 128, temperature: 0, ...effort },
                    messages: [{ role: 'user', content: input.tools ? 'Call yed1z_probe_echo with value="ready". This is an isolated capability test; no files or commands are available.' : 'Reply with OK. This is a connection test. /no_think' }],
                    tools: input.tools ? [{ name: 'yed1z_probe_echo', description: 'Return the provided text. Does not access any external resource.', parameters: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'], additionalProperties: false } }] : undefined,
                    signal: generation, timeoutMs: 60_000, onText: assertRequest });
            });
            assertRequest();
            const validCall = result.toolCalls.length===1 && result.toolCalls.some(call => {
                try { const args = typeof call.arguments === 'string' ? JSON.parse(call.arguments) : call.arguments; return call.name === 'yed1z_probe_echo' && args?.value === 'ready' && Object.keys(args).length===1; } catch { return false; }
            });
            const usable = Boolean(result.text.trim() || validCall);
            health.finish(lease.route,probe, {
                reachability: { state: 'verified', detail: 'Risposta ricevuta dal servizio', source: 'generation' },
                identity: { state: 'verified', detail: 'Richiesta accettata per questo account', source: 'generation' },
                ...(!input.tools ? { chat: { state: usable ? 'verified' as const : 'failed' as const, detail: usable ? 'Generazione chat verificata senza strumenti' : 'Risposta vuota', source: 'generation' as const } } : {}),
                ...(input.tools ? { tools: { state: validCall ? 'verified' as const : 'failed' as const, detail: validCall ? 'Tool call con nome e argomenti verificati; nessun effetto eseguito' : 'La richiesta non ha prodotto il tool call richiesto', source: 'generation' as const } } : {}),
                metrics: { state: result.usage ? 'verified' : 'unknown', detail: result.usage ? 'Uso dichiarato dal provider' : 'Il provider non ha riportato token', source: 'generation' }
            }, user.id);
            context.store.emit({ ownerId: user.id, type: 'connection.verified', data: { routeId: key, accountId: lease.account.id, inputTokens: result.usage?.inputTokens, outputTokens: result.usage?.outputTokens, durationMs: result.metrics.totalMs } });
            json(res, 200, health.route(lease.route));
        } catch (error) {
            // A failed switch or admission says nothing about model capabilities.
            if (!probe || !generation || generation.aborted || (error instanceof AppError && ['QUOTA','STALE_PROBE','FORBIDDEN','UNAUTHORIZED','NOT_FOUND'].includes(error.code))) throw error;
            const upstream=(error as {status?:number})?.status;
            const account=context.store.require<Account>('account',lease.account.id);
            const detail=safeError(error).slice(0,500);
            const failure={state:'failed' as const,detail,source:'generation' as const};
            // Separate requests establish separate capabilities. A rejected tool
            // request cannot erase the successful plain-chat observation.
            health.finish(lease.route,probe, account.accessIssue
                ? {identity:failure,chat:failure,tools:failure}
                : input.tools ? {tools:{...failure,detail:upstream===400 ? 'La richiesta di prova con tool è stata rifiutata dal provider' : detail}}
                : {chat:failure}, user.id);
            if (account.accessIssue) throw error;
            throw new AppError(502, 'CONNECTION_TEST', 'La prova non è riuscita. Il collegamento è conservato; controlla disponibilità e credenziali.');
        } finally { if (probe) health.release(key,probe); lease.release(); }
        return true;
    }

    if (pathname === '/api/connections/detect' && method === 'POST') {
        await body(req);
        json(res, 200, await context.connections.detect(user, AbortSignal.any([context.shutdown, AbortSignal.timeout(8000)])));
        return true;
    }

    if (pathname === '/api/connections' && method === 'POST') {
        const input = await body(req);
        const result = await context.connections.connect(user, input as ConnectionInput, AbortSignal.any([context.shutdown, AbortSignal.timeout(15000)]));
        const account = context.store.get<Account>('account', result.account.id);
        if (account) context.catalogChanged(account);
        json(res, 200, result);
        return true;
    }

    if (pathname === '/api/providers' && method === 'POST') {
        operator(user);
        const b = await body(req);
        assert(['openai-compatible', 'openai-responses', 'ollama', 'gemini', 'codex', 'antigravity', 'anthropic'].includes(String(b.kind)), 400, 'PROVIDER', 'Tipo provider non valido.');
        const p: Provider = { id: id('prv'), label: str(b.label, 'Nome', 120), kind: b.kind as Provider['kind'], nodeIds: b.nodeIds ? textList(b.nodeIds) : [], resourceGroupIds: b.resourceGroupIds ? textList(b.resourceGroupIds) : [], enabled: true, ownerId: user.id, createdAt: now() };
        if (!['codex', 'antigravity'].includes(p.kind))
            p.baseUrl = endpoint(b.baseUrl ?? (p.kind === 'openai-responses' ? 'https://api.openai.com/v1' : p.kind === 'gemini' ? 'https://generativelanguage.googleapis.com/v1beta' : p.kind === 'anthropic' ? 'https://api.anthropic.com/v1' : undefined));
        else
            p.command = p.kind === 'codex' ? 'codex' : 'agy';
        if (b.tag !== undefined) {
            assert(['gemrouter', 'cluster', 'cloud', 'local'].includes(String(b.tag)), 400, 'INVALID', 'Tag non valido.');
            p.tag = b.tag as Provider['tag'];
        }
        assert(p.nodeIds.every(n => context.config.nodes.some(x => x.id === n)) && p.resourceGroupIds.every(g => context.config.resourceGroups.some(x => x.id === g)), 400, 'RESOURCE', 'Risorsa sconosciuta.');
        assert(context.catalog.sourceAllowed(p), 409, 'INFERENCE_SOURCE', 'Questa installazione usa le CLI ufficiali e i server di inferenza locali.');
        context.store.put('provider', p);
        context.changed(user);
        json(res, 201, p);
        return true;
    }

    if (segments[1] === 'providers' && segments.length === 3 && method === 'DELETE') {
        for (const actor of context.connections.removeProvider(user, key)) context.changed(actor);
        json(res, 200, { ok:true });
        return true;
    }

    if (pathname === '/api/accounts' && method === 'POST') {
        const b = await body(req);
        assert(!context.config.includedUsageOnly || !b.secret, 409, 'INCLUDED_USAGE_ONLY', 'La credenziale di un motore locale si configura sul coordinator.');
        assert(b.accessPolicy===undefined && b.authKind===undefined && b.accessIssue===undefined && b.isolatedMissionGrant===undefined && b.isolatedMissionAllowed===undefined && b.canConfigureIsolatedMissions===undefined,400,'INVALID','La policy di accesso è determinata dal server e dal metodo effettivo del provider.');
        const a = context.catalog.addAccount(user, str(b.providerId, 'Provider'), str(b.label, 'Nome account', 120), b.secret ? str(b.secret, 'Credenziale', 65536) : undefined, b.shared === true);
        context.changed(user);
        json(res, 201, a);
        return true;
    }

    if (segments[1] === 'accounts' && segments.length === 3 && ['PATCH','DELETE'].includes(method)) {
        const account = method === 'PATCH' ? context.connections.editAccount(user,key,await body(req)) : context.connections.removeAccount(user,key);
        context.catalogChanged(account);
        json(res,200,method === 'PATCH' ? account : {ok:true});
        return true;
    }

    if (segments[1]==='accounts' && segments.length===4 && segments[3]==='delegates' && ['GET','PUT'].includes(method)) {
        operator(user);
        const account=context.store.own<Account>(user,'account',key);
        assert(!account.removedAt,404,'NOT_FOUND','Account rimosso.');
        const provider=context.store.require<Provider>('provider',account.providerId);
        const native=['antigravity','codex'].includes(provider.kind);
        assert(context.catalog.canUseAccount(user, account), 404, 'NOT_FOUND', 'Account non disponibile.');
        const accessPolicy=context.catalog.accountAccess(account).accessPolicy!;
        const team=new Set(context.store.all<Project>('project').filter(p=>p.ownerId===user.id || p.memberIds.includes(user.id)).flatMap(p=>[p.ownerId,...p.memberIds]));
        const eligible=context.store.all<User>('user').filter(u=>accessPolicy.permissions.delegate && u.id!==user.id && u.role!=='viewer' && (user.role==='admin' || team.has(u.id)) &&
            (!native || ['operator','admin'].includes(u.role))).map(({id,name,role})=>({id,name,role}));
        if (method==='PUT') {
            assert(!context.catalog.managedTeamSource(provider), 409, 'INFERENCE_TEAM', 'L’accesso al modello locale è gestito dall’elenco del team.');
            const input=await body(req), allowed=new Set(eligible.map(u=>u.id));
            const userIds=[...new Set(textList(input.userIds,128))];
            assert((!userIds.length && input.shared===false) || accessPolicy.permissions.delegate,403,'PROVIDER_ACCESS_POLICY',accessPolicy.reason);
            assert(typeof input.shared==='boolean' && !(input.shared && native),400,'ACCOUNT','Per una CLI nativa scegli gli operatori autorizzati.');
            assert(userIds.every(id=>allowed.has(id)),400,'ACCOUNT','Membro del team non disponibile per questo account.');
            const before=new Set(account.grantedUserIds ?? []), oldShared=account.shared;
            account.grantedUserIds=userIds; account.shared=input.shared;
            context.store.put('account',account); context.changed(user);
            const updated=oldShared!==account.shared ? context.store.all<User>('user').map(u=>u.id) : [...before,...userIds];
            for(const ownerId of new Set(updated)) if(ownerId!==user.id) context.store.emit({ownerId,type:'state.changed'});
        }
        json(res,200,{eligible,userIds:account.grantedUserIds ?? [],shared:account.shared,accessPolicy}); return true;
    }

    if (segments[1] === 'accounts' && segments[3] === 'discover' && method === 'POST') {
        const result = await context.catalog.discover(user, key, AbortSignal.timeout(45000));
        context.catalogChanged(result.account);
        json(res, 200, result);
        return true;
    }

    if (segments[1] === 'accounts' && segments[3] === 'verification' && segments.length === 4 && method === 'POST') {
        res.setHeader('Cache-Control', 'no-store');
        const disconnected = new AbortController();
        res.once('close', () => disconnected.abort());
        const result = await context.connections.antigravityVerification(user, key, AbortSignal.any([disconnected.signal, context.shutdown]));
        context.changed(user);
        json(res, 200, result);
        return true;
    }

    if (segments[1] === 'accounts' && segments[3] === 'login' && segments[4] === 'respond' && segments.length === 5 && method === 'POST') {
        res.setHeader('Cache-Control', 'no-store');
        const input=await body(req);
        json(res,202,context.connections.respondNativeLogin(user,key,str(input.operationId,'Richiesta'),str(input.code,'Codice di autorizzazione',16384)));
        return true;
    }

    if (segments[1] === 'accounts' && segments[3] === 'login' && segments.length === 4 && ['GET', 'POST', 'DELETE'].includes(method)) {
        res.setHeader('Cache-Control', 'no-store');
        if (method === 'GET') json(res, 200, context.connections.nativeLogin(user, key));
        else if (method === 'DELETE') json(res, 200, context.connections.cancelNativeLogin(user, key));
        else json(res, 202, context.connections.startNativeLogin(user, key, context.shutdown, state => {
            const data = { ...state };
            if (data.status === 'complete') delete data.accountVerificationUri;
            context.store.events.emit('event', { id: 0, ownerId: user.id, type: 'account.login', createdAt: now(), data });
            if (state.status === 'complete' || state.status === 'error') {
                const account = context.store.get<Account>('account', key);
                if (account) context.catalogChanged(account);
            }
        }));
        return true;
    }

    if (pathname === '/api/models' && method === 'POST') {
        operator(user);
        const b = await body(req);
        const providerId = str(b.providerId, 'Provider');
        const accountId = str(b.accountId, 'Account');
        const provider = context.store.require<Provider>('provider', providerId);
        const account = context.store.require<Account>('account', accountId);
        context.store.own<Account>(user, 'account', account.id);
        assert(!account.removedAt,404,'NOT_FOUND','Account rimosso.');
        const modelName = str(b.model, 'ID modello', 200);
        assert(account.providerId === providerId, 400, 'ACCOUNT', 'Account e provider devono corrispondere.');
        assert(!context.store.all<ModelRoute>('model').some(m => m.accountId === accountId && m.model === modelName), 409, 'MODEL_EXISTS', 'Modello già registrato. Modifica la rotta esistente.');
        const label = b.label === undefined ? modelName : str(b.label, 'Nome', 200);
        const capabilities = b.capabilities ? textList(b.capabilities) : [];
        assert(capabilities.every(c => ['chat', 'tools', 'embedding', 'vision'].includes(c)), 400, 'CAPABILITY', 'Capacità non valida.');
        const m: ModelRoute = {
            id: id('mdl'),
            providerId,
            accountId,
            label,
            model: modelName,
            nodeIds: provider.nodeIds,
            resourceGroupIds: provider.resourceGroupIds,
            ...windowSetting(context.config,providerId,modelName,b.contextWindow),
            capabilities,
            capabilitySource: capabilities.length ? 'operator' : 'unknown',
            enabled: true
        };
        updateReasoning(m, provider, b, m);
        context.store.put('model', m);
        context.changed(user);
        json(res, 201, context.catalog.withObservedCapabilities(m));
        return true;
    }

    if (segments[1] === 'models' && segments.length === 4 && segments[3] === 'account-routing' && method === 'PATCH') {
        const input = await body(req);
        const route = context.store.require<ModelRoute>('model', key);
        const currentUser = context.store.require<User>('user', user.id);
        const {account} = context.connections.managedAccount(currentUser, route.accountId);
        const policy = updateAccountRoutingPolicy(route.accountRouting,input);
        if (policy !== route.accountRouting) {
            context.store.put<ModelRoute>('model',{...route,accountRouting:policy});
            context.catalogChanged(account);
        }
        json(res, 200, policy);
        return true;
    }
    if (segments[1] === 'models' && segments.length === 3 && method === 'PATCH') {
        operator(user);
        const b = await body(req);
        const m = context.store.require<ModelRoute>('model', key);
        const {account, provider} = context.connections.managedAccount(user, m.accountId);
        if (b.supportedReasoningEfforts !== undefined || b.reasoningEffortFormat !== undefined)
            updateReasoning(m, provider, b, context.catalog.withObservedCapabilities(m));
        if (b.label !== undefined)
            m.label = str(b.label, 'Nome', 200);
        if (b.enabled !== undefined) {
            assert(typeof b.enabled === 'boolean', 400, 'MODEL', 'Stato modello non valido.');
            if (!b.enabled) context.connections.requireArchivableModel(provider, account, m);
            m.enabled = b.enabled;
            m.archived = !b.enabled;
        }
        if (b.routingEstimate !== undefined) { if (b.routingEstimate === null) delete m.routingEstimate; else m.routingEstimate = validateRouteCostEstimate(b.routingEstimate); }
        if (b.contextWindow !== undefined)
            Object.assign(m,windowSetting(context.config,m.providerId,m.model,b.contextWindow));
        if (b.capabilities !== undefined) {
            m.capabilities = textList(b.capabilities);
            assert(m.capabilities.every(x => ['chat', 'tools', 'embedding', 'vision'].includes(x)), 400, 'CAPABILITY', 'Capacità non valida.');
            m.capabilitySource = 'operator';
            m.capabilitiesOverridden = true;
        }
        if (b.resourceGroupIds !== undefined) {
            assert(account.ownerId === user.id, 403, 'FORBIDDEN', 'Le risorse del modello si configurano dal profilo del titolare.');
            m.resourceGroupIds = textList(b.resourceGroupIds);
            assert(m.resourceGroupIds.every(g => context.config.resourceGroups.some(x => x.id === g)), 400, 'RESOURCE', 'Risorsa sconosciuta.');
        }
        context.store.put('model', m);
        context.catalogChanged(account);
        json(res, 200, context.catalog.withObservedCapabilities(m));
        return true;
    }

    if (segments[1] === 'models' && segments.length === 3 && method === 'DELETE') {
        operator(user);
        const m = context.store.require<ModelRoute>('model', key);
        const {account, provider} = context.connections.managedAccount(user, m.accountId);
        context.connections.requireArchivableModel(provider, account, m);
        context.store.put('model', { ...m, enabled: false, archived: true });
        context.catalogChanged(account);
        json(res, 200, { ok: true });
        return true;
    }

    return false;
}
