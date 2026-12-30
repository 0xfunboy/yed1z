import { downloadPolicy } from './execution/download.ts';
import { workbenchProtectedPath } from './execution/workbench-fs.ts';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { ModelRoute, NetworkLink, NodeConfig, Provider, ResourceGroup } from './contracts.ts';
import type { ExecutionTarget } from './execution/types.ts';
import { validateInfrastructurePolicy, type InfrastructurePolicy } from './execution/infrastructure-policy.ts';
import { validateResidency, type ResidencyPolicy } from './residency.ts';
import type { LoadProbe } from './load-types.ts';
import { validateLoadProbe } from './inference-load.ts';
import { validateRouteCostEstimate } from './route-cost.ts';
import { localInferenceSource } from './inference-sources.ts';
import { configuredReasoningEfforts, reasoningEffortFormat, supportsOperatorReasoning } from './model-reasoning.ts';
import { assert, endpoint, integer, object, str, textList } from './util.ts';
export interface Activation {
    targetId?: string;
    recipeId?: string;
    switchUrl?: string;
    lifecycleSecretEnv?: string;
    switchSecretEnv?: string;
    modelsSecretEnv?: string;
    nodeProtocol?: boolean;
    stop?: { url: string; healthUrl: string; secretEnv?: string; healthSecretEnv?: string; nodeProtocol?: boolean };
    body?: Record<string, unknown>;
    modelsUrl: string;
    expectedModel: string;
    timeoutMs?: number;
    /** End-to-end API budget for long inputs on a managed local engine. */
    longPromptTimeoutMs?: number;
}
export interface SeedProvider extends Omit<Provider, 'ownerId' | 'createdAt' | 'claudeSubscription'> {
    models?: Array<{
        model: string;
        label: string;
        mayaAbliteration?: ModelRoute['mayaAbliteration'];
        aliases?: string[];
        contextWindow?: number;
        capabilities?: string[];
        /** Use an explicitly qualified JSON-schema transport for harness actions. */
        harnessToolTransport?: ModelRoute['harnessToolTransport'];
        supportedReasoningEfforts?: string[];
        reasoningEffortFormat?: ModelRoute['reasoningEffortFormat'];
        routingEstimate?: import('./routing-types.ts').RouteCostEstimate;
    }>;
    secretEnv?: string;
    sharedAccount?: boolean;
    loadProbe?: LoadProbe;
    residency?: ResidencyPolicy;
    activation?: Activation;
    maxEmbeddingChars?: number;
    claudePersonalProfile?: {
        ownerId: string;
        directory: string;
        identityHash: string;
        extraUsageDisabled: true;
    };
}
export interface Config {
    cliAndLocalOnly?: boolean;
    includedUsageOnly?: boolean;
    /** Account ID to digest of the ChatGPT identity whose owner disabled auto-reload. */
    codexNoReloadProfiles?: Record<string, string>;
    /** Account ID to digest of the ChatGPT identity authorized to use extra credits in personal chat. */
    codexExtraCreditsProfiles?: Record<string, string>;
    inferenceTeamUserIds?: string[];
    /** Expose eligible official subscription sessions to the configured inference team in direct chat. */
    teamCloudSubscriptions?: boolean;
    /** Dedicated loopback endpoint for bounded, tool-free request classification. */
    intentClassifier?: { baseUrl: string; model: string; timeoutMs: number };
    /** Additional trusted Git HTTP(S) origins. Plain HTTP requires explicit loopback. */
    gitOrigins?: string[];
    defaultEmbeddingProviderId?: string;
    isolatedAntigravityText?: boolean;
    requireConfiguredTargetGrants?: boolean;
    /** Operators who inherit access to coordinator-managed workspace servers. */
    workspaceTeamUserIds?: string[];
    defaultChatModel?: string;
    /** Team default for harness conversations. The public inference API has its own default. */
    defaultConversationModel?: { providerId: string; model: string };
    /** Preferred route for automatic mission planning; explicit choices take precedence. */
    defaultMissionPlanner?: { providerId: string; model: string };
    inferenceListener?: { port: number; defaultChatModel: string };
    bind: string;
    port: number;
    publicOrigin?: string;
    passkeys?: boolean;
    teamControlUrl?: string;
    secureCookies: boolean;
    demo: boolean;
    publicDashboard?: boolean;
    telemetryIntervalMs: number;
    nodes: NodeConfig[];
    /** Shared model store per execution node. Declares layout only, never grants access. */
    modelRoots?: Record<string, string | {path:string; examples:string[]}>;
    links: NetworkLink[];
    resourceGroups: ResourceGroup[];
    targets: ExecutionTarget[];
    /** Opt-in policy for an existing managed SSH server, activated via a new verified preview. */
    serverInfrastructure?: Record<string,{targetId:string;policy:InfrastructurePolicy}>;
    providers: SeedProvider[];
}
// Keep only logical topology in the source tree. Deployment files supply hosts,
// link addresses, telemetry and any routing credentials on the private network.
export const defaultConfig = (): Config => ({ bind: '127.0.0.1', port: 8081, secureCookies: false, demo: false, publicDashboard: true, telemetryIntervalMs: 10000, nodes: [
        { id: 'strix01', label: '01-COMPUTE', kind: 'strix', capabilities: ['coordinator', 'inference', 'execution'] },
        { id: 'strix02', label: '02-COMPUTE', kind: 'strix', capabilities: ['inference'] },
        { id: 'accelerator', label: 'accelerator-llm · RTX 3090', kind: 'cuda', capabilities: ['inference'] }
    ], links: [
        { id: 'tb', from: 'strix01', to: 'strix02', label: 'Thunderbolt', status: 'unknown' },
        { id: 'lan', from: 'strix01', to: 'accelerator', label: 'LAN', status: 'unknown' }
    ], resourceGroups: [
        { id: 'strix01-memory', label: 'Memoria Strix 01', nodeIds: ['strix01'], capacity: 1 },
        { id: 'strix02-memory', label: 'Memoria Strix 02', nodeIds: ['strix02'], capacity: 1 },
        { id: 'cuda3090-memory', label: 'Memoria RTX 3090', nodeIds: ['accelerator'], capacity: 1 }
    ], targets: [], providers: [] });
export function loadConfig(file: string): Config {
    const raw = object(JSON.parse(readFileSync(file, 'utf8')));
    const base = defaultConfig();
    const cfg = { ...base, ...raw } as Config;
    str(cfg.bind, 'Bind', 200);
    cfg.port = integer(cfg.port, 8081, 0, 65535);
    if (cfg.intentClassifier !== undefined) {
        const classifier = object(cfg.intentClassifier);
        const url = new URL(endpoint(classifier.baseUrl));
        assert(url.protocol === 'http:' && ['127.0.0.1', '[::1]'].includes(url.hostname) &&
            url.pathname.replace(/\/$/u, '') === '/v1' && !!url.port && Number(url.port) !== cfg.port,
        400, 'CONFIG', 'Il classificatore richiede un endpoint dedicato http://127.0.0.1:PORTA/v1.');
        cfg.intentClassifier = { baseUrl: url.href, model: str(classifier.model, 'Modello classificatore', 200), timeoutMs: integer(classifier.timeoutMs, 1200, 200, 3000) };
    }
    if (cfg.gitOrigins !== undefined) {
        cfg.gitOrigins = textList(cfg.gitOrigins, 32).map(raw => {
            const url = new URL(raw);
            assert(url.origin === raw && !url.username && !url.password && (url.protocol === 'https:' ||
                (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))),
                400, 'GIT_ORIGIN', 'Origine Git HTTPS richiesta; HTTP consentito solo su loopback.');
            return url.origin;
        });
    }
    assert(cfg.isolatedAntigravityText === undefined || typeof cfg.isolatedAntigravityText === 'boolean', 400, 'CONFIG', 'isolatedAntigravityText deve essere booleano.');
    assert(cfg.cliAndLocalOnly === undefined || typeof cfg.cliAndLocalOnly === 'boolean', 400, 'CONFIG', 'cliAndLocalOnly deve essere booleano.');
    assert(cfg.includedUsageOnly === undefined || typeof cfg.includedUsageOnly === 'boolean', 400, 'CONFIG', 'includedUsageOnly deve essere booleano.');
    for (const key of ['codexNoReloadProfiles', 'codexExtraCreditsProfiles'] as const) {
        if (cfg[key] === undefined) continue;
        const bindings = Object.entries(object(cfg[key]));
        assert(bindings.length <= 128 && bindings.every(([account, identity]) =>
            /^acc_[a-zA-Z0-9_-]{1,196}$/u.test(account) && typeof identity === 'string' && /^[a-f0-9]{64}$/u.test(identity)),
        400, 'CONFIG', 'La policy crediti Codex richiede un ID account e il digest SHA-256 dell’identità.');
        cfg[key] = Object.fromEntries(bindings) as Record<string, string>;
    }
    assert(cfg.inferenceTeamUserIds === undefined || Array.isArray(cfg.inferenceTeamUserIds) && cfg.inferenceTeamUserIds.length > 0 &&
        cfg.inferenceTeamUserIds.every(value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,200}$/.test(value)) &&
        new Set(cfg.inferenceTeamUserIds).size === cfg.inferenceTeamUserIds.length, 400, 'CONFIG', 'Gli ID degli utenti del team di inferenza devono essere distinti e validi.');
    assert(cfg.teamCloudSubscriptions === undefined || typeof cfg.teamCloudSubscriptions === 'boolean' &&
        (!cfg.teamCloudSubscriptions || cfg.includedUsageOnly === true && !!cfg.inferenceTeamUserIds?.length),
        400, 'CONFIG', 'Le sottoscrizioni del team richiedono l’elenco dei membri e la modalità solo abbonamenti inclusi.');
    assert(cfg.requireConfiguredTargetGrants === undefined || typeof cfg.requireConfiguredTargetGrants === 'boolean', 400, 'CONFIG', 'requireConfiguredTargetGrants deve essere booleano.');
    assert(cfg.workspaceTeamUserIds === undefined || Array.isArray(cfg.workspaceTeamUserIds) && cfg.workspaceTeamUserIds.length > 0 &&
        cfg.workspaceTeamUserIds.every(value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,200}$/u.test(value)) &&
        new Set(cfg.workspaceTeamUserIds).size === cfg.workspaceTeamUserIds.length, 400, 'CONFIG', 'Gli ID degli utenti del team workspace devono essere distinti e validi.');
    if (cfg.defaultChatModel !== undefined) cfg.defaultChatModel = str(cfg.defaultChatModel, 'Modello chat predefinito').trim();
    for (const key of ['defaultConversationModel', 'defaultMissionPlanner'] as const) {
        if (cfg[key] === undefined) continue;
        const preferred = object(cfg[key]);
        cfg[key] = {
            providerId: str(preferred.providerId, 'Provider preferito', 200).trim(),
            model: str(preferred.model, 'Modello preferito', 200).trim()
        };
    }
    if (cfg.inferenceListener !== undefined) {
        const listener = object(cfg.inferenceListener);
        assert(typeof listener.port === 'number', 400, 'CONFIG', 'Porta di inferenza mancante.');
        const port = integer(listener.port, 0, 0, 65535);
        assert(port === 0 || port !== cfg.port, 400, 'CONFIG', 'Le porte del coordinator e di inferenza devono essere distinte.');
        cfg.inferenceListener = { port, defaultChatModel: str(listener.defaultChatModel, 'Modello chat della porta di inferenza').trim() };
    }
    cfg.telemetryIntervalMs = integer(cfg.telemetryIntervalMs, 10000, 1000, 300000);
    assert(typeof cfg.secureCookies === 'boolean' && typeof cfg.demo === 'boolean', 400, 'CONFIG', 'Flag configurazione non validi.');
    assert(cfg.publicDashboard === undefined || typeof cfg.publicDashboard === 'boolean', 400, 'CONFIG', 'publicDashboard deve essere booleano.');
    if (cfg.teamControlUrl !== undefined) cfg.teamControlUrl = endpoint(cfg.teamControlUrl);
    assert(cfg.passkeys===undefined || typeof cfg.passkeys==='boolean',400,'CONFIG','Flag passkeys non valido.');
    if (cfg.publicOrigin) {
        const url = new URL(endpoint(cfg.publicOrigin));
        assert(url.pathname === '/', 400, 'CONFIG', 'publicOrigin deve essere solo origine.');
        cfg.publicOrigin = url.origin;
    }
    for (const name of ['nodes', 'links', 'resourceGroups', 'targets', 'providers'] as const)
        assert(Array.isArray(cfg[name]) && cfg[name].length <= 200, 400, 'CONFIG', `${name} non valido.`);
    const unique = (rows: Array<{
        id: string;
    }>) => { const keys = rows.map(r => str(r.id, 'ID', 120)); assert(new Set(keys).size === keys.length && keys.every(k => /^[a-zA-Z0-9_-]+$/.test(k)), 400, 'CONFIG', 'ID duplicati o non validi.'); };
    unique(cfg.nodes);
    unique(cfg.resourceGroups);
    unique(cfg.targets);
    unique(cfg.providers);
    const nodes = new Set(cfg.nodes.map(n => n.id));
    if (cfg.modelRoots !== undefined) {
        for (const [nodeId, rawRoot] of Object.entries(object(cfg.modelRoots))) {
            const layout = typeof rawRoot === 'string' ? undefined : object(rawRoot);
            const root = str(layout?.path ?? rawRoot, 'Archivio modelli', 1024);
            assert(cfg.nodes.some(node => node.id === nodeId && node.kind !== 'cloud') &&
                path.posix.isAbsolute(root) && root === root.trim() && !/[\\\x00-\x1f\x7f]/u.test(root) &&
                root.split('/').slice(1).every(part => part && !part.startsWith('.') && Buffer.byteLength(part) <= 255) &&
                !workbenchProtectedPath(root), 400, 'CONFIG', 'Specifica un nodo locale e un percorso assoluto valido per il suo archivio modelli.');
            if (layout) assert(Object.keys(layout).length === 2 && Array.isArray(layout.examples) && layout.examples.length <= 16 &&
                layout.examples.every(item => typeof item === 'string' && item.length <= 160 &&
                    item.split('/').every(part => /^[a-z0-9][a-z0-9_.+-]*$/iu.test(part)) && !workbenchProtectedPath(item)),
                400,'CONFIG','Usa percorsi relativi all’archivio modelli per gli esempi di cartelle.');
        }
    }
    const groups = new Set(cfg.resourceGroups.map(g => g.id));
    for (const g of cfg.resourceGroups) {
        g.capacity = integer(g.capacity, 1, 1, 64);
        assert(g.nodeIds.every(n => nodes.has(n)), 400, 'CONFIG', 'Nodo risorsa sconosciuto.');
    }
    if (cfg.serverInfrastructure!==undefined) {
        const policies=Object.entries(object(cfg.serverInfrastructure));
        assert(policies.length<=200 && policies.every(([id])=>/^srv_[a-zA-Z0-9_-]{1,115}$/u.test(id)),400,'CONFIG','Server per diagnostica non valido.');
        for(const entry of Object.values(cfg.serverInfrastructure)) {
            assert(Object.keys(object(entry)).length===2 && typeof entry.targetId==='string' && /^ssh_[a-f0-9]{24}$/u.test(entry.targetId),400,'CONFIG','Target gestito non valido.');
            validateInfrastructurePolicy(entry.policy);
        }
    }
    for (const t of cfg.targets) {
        if (t.infrastructure!==undefined) validateInfrastructurePolicy(t.infrastructure);
        if (t.infrastructureServerId!==undefined) str(t.infrastructureServerId,'Server per diagnostica',140);
        assert(['local', 'ssh'].includes(t.kind) && path.isAbsolute(t.workspaceRoot) && nodes.has(t.nodeId), 400, 'CONFIG', 'Target non valido.');
        assert(Array.isArray(t.commands) && t.commands.length <= 100, 400, 'CONFIG', 'Ricette non valide.');
        if (t.workspaceDurableDownloads!==undefined)
            assert(typeof t.workspaceDurableDownloads==='boolean' && (!t.workspaceDurableDownloads || t.workspaceDownloadHosts?.length),
                400,'CONFIG','I download persistenti richiedono un elenco di origini autorizzate.');
        if (t.workspaceRootDownloads!==undefined) {
            const journal=t.runnerStateDirectory, root=path.posix.resolve(t.workspaceRoot);
            assert(typeof t.workspaceRootDownloads==='boolean' && (!t.workspaceRootDownloads ||
                t.kind==='ssh' && !!t.resourceMachineId && t.workspaceDurableDownloads===true &&
                !t.workspaceSubdirectoriesOnly && root!=='/' && root===t.workspaceRoot && !!journal &&
                journal===path.posix.resolve(journal) && journal!=='/' && journal!==root &&
                !journal.startsWith(root+'/') && !root.startsWith(journal+'/')),400,'CONFIG',
                'I download dalla radice richiedono un runner SSH persistente con identità e registro separato.');
        }
        if (t.workspaceDownloadHosts !== undefined) {
            assert(t.kind==='ssh' || (t.kind==='local' && t.workspaceDurableDownloads===true && !t.workspaceSubdirectoriesOnly),
                400,'CONFIG','Sul coordinatore abilita i download persistenti in un workspace autorizzato.');
            downloadPolicy(t);
        }
        unique(t.commands);
        for (const c of t.commands) {
            assert(Array.isArray(c.argv) && c.argv.length > 0 && c.argv.length <= 100 && c.argv.every(a => typeof a === 'string' && !a.includes('\0') && a.length < 16384), 400, 'CONFIG', 'argv ricetta non valido.');
        }
        if (t.kind === 'ssh') str(t.sshHost, 'SSH host', 200);
        if (t.resourceMachineId !== undefined) str(t.resourceMachineId, 'Identità macchina risorsa', 300);
        if (t.runnerGeneration !== undefined) t.runnerGeneration = integer(t.runnerGeneration, 1, 1, Number.MAX_SAFE_INTEGER);
        if (t.runnerStateDirectory !== undefined) assert(path.isAbsolute(t.runnerStateDirectory), 400, 'CONFIG', 'La directory delle ricevute runner deve essere assoluta.');
        if (t.workspaceSubdirectoriesOnly !== undefined) assert(typeof t.workspaceSubdirectoriesOnly === 'boolean',400,'CONFIG','workspaceSubdirectoriesOnly deve essere booleano.');
        for (const recipe of t.deployments ?? []) {
            if (recipe.artifact) assert(recipe.artifact.mode === 'snapshot', 400, 'CONFIG', 'Modalità artefatto non supportata.');
            if (recipe.health?.version) {
                const v = recipe.health.version;
                assert(Boolean(v.header) !== Boolean(v.jsonField), 400, 'CONFIG', 'Scegli un solo campo di versione health.');
                if (v.header) assert(/^[A-Za-z0-9-]{1,120}$/.test(v.header), 400, 'CONFIG', 'Header versione non valido.');
                if (v.jsonField) assert(/^[A-Za-z0-9_.-]{1,200}$/.test(v.jsonField), 400, 'CONFIG', 'Campo versione non valido.');
            }
        }
    }
    const claudeIdentities = new Set<string>();
    for (const p of cfg.providers) {
        if (p.residency) validateResidency(p,cfg);
        if (p.maxConcurrent !== undefined) p.maxConcurrent = integer(p.maxConcurrent, 4, 1, 16);
        if (p.maxEmbeddingChars !== undefined)
            assert(Number.isInteger(p.maxEmbeddingChars) && p.maxEmbeddingChars >= 32 && p.maxEmbeddingChars <= 4096, 400, 'CONFIG', 'maxEmbeddingChars deve essere un intero tra 32 e 4096.');
        assert(['openai-compatible', 'openai-responses', 'ollama', 'gemini', 'codex', 'antigravity', 'anthropic', 'claude-cli'].includes(p.kind), 400, 'CONFIG', 'Provider non valido.');
        if (p.claudePersonalProfile !== undefined) {
            const profile = object(p.claudePersonalProfile);
            const ownerId = str(profile.ownerId, 'Titolare Claude Code', 200);
            const directory = str(profile.directory, 'Directory Claude Code', 4096);
            const identityHash = str(profile.identityHash, 'Identità Claude Code', 64);
            assert(p.kind === 'claude-cli' && p.tag === 'cloud' && p.sharedAccount === false && !p.secretEnv && !p.env && !p.args &&
                typeof p.command === 'string' && path.isAbsolute(p.command) && !p.baseUrl && !p.activation && !p.residency && !p.loadProbe &&
                path.isAbsolute(directory) && /^[a-f0-9]{64}$/u.test(identityHash) && profile.extraUsageDisabled === true && !claudeIdentities.has(identityHash),
            400, 'CONFIG', 'Claude Code personale richiede un solo profilo nativo privato per identità, con utilizzo extra disattivato.');
            assert(!p.models?.length, 400, 'CONFIG', 'Il catalogo della sessione Claude Code personale è fornito dal runtime.');
            claudeIdentities.add(identityHash);
            p.claudePersonalProfile = { ownerId, directory, identityHash, extraUsageDisabled: true };
        }
        if (p.baseUrl)
            p.baseUrl = endpoint(p.baseUrl);
        for (const model of p.models ?? []) if (model.aliases !== undefined)
            model.aliases = textList(model.aliases,64).map(alias=>str(alias,'Alias modello',200));
        for (const model of p.models ?? []) if (model.harnessToolTransport !== undefined) {
            assert(['native','json-proposals'].includes(model.harnessToolTransport),400,'CONFIG','Trasporto strumenti harness non valido.');
            assert(model.harnessToolTransport !== 'json-proposals' || p.kind === 'openai-compatible',400,'CONFIG',
                'Il trasporto JSON degli strumenti richiede un endpoint OpenAI-compatible qualificato per response_format JSON Schema.');
        }
        const profiles = p.models?.filter(m => m.mayaAbliteration !== undefined) ?? [];
        if (profiles.length) {
            assert(p.kind === 'openai-compatible' && (p.tag === 'local' || p.tag === 'cluster'), 400, 'CONFIG', 'I profili Project Maya richiedono un motore locale OpenAI-compatible.');
            const models = p.models!;
            const names = models.map(m => str(m.model, 'ID modello', 1000));
            assert(new Set(names).size === names.length, 400, 'CONFIG', 'ID modello Project Maya duplicato.');
            const bases = new Set<string>();
            for (const m of profiles) {
                const settings = object(m.mayaAbliteration);
                assert(Object.keys(settings).length === 1 && typeof settings.baseModel === 'string', 400, 'CONFIG', 'Il profilo Project Maya richiede baseModel.');
                const base = models.find(candidate => candidate.model === settings.baseModel);
                assert(base && base.mayaAbliteration === undefined && !bases.has(base.model), 400, 'CONFIG', 'Ogni profilo Maya deve riferirsi a un modello fisico distinto dello stesso provider.');
                bases.add(base.model);
            }
        }
        for (const model of p.models ?? []) {
            if (model.contextWindow !== undefined && localInferenceSource(p))
                model.contextWindow = integer(model.contextWindow, 16384, 1, 2_000_000);
            if (model.routingEstimate !== undefined) model.routingEstimate = validateRouteCostEstimate(model.routingEstimate);
            if (model.supportedReasoningEfforts === undefined && model.reasoningEffortFormat === undefined) continue;
            assert(supportsOperatorReasoning(p) && model.supportedReasoningEfforts !== undefined, 400, 'CONFIG',
                'Dichiara i livelli di ragionamento soltanto per un motore locale Chat Completions.');
            if (model.reasoningEffortFormat !== undefined) model.reasoningEffortFormat = reasoningEffortFormat(model.reasoningEffortFormat);
            model.supportedReasoningEfforts = configuredReasoningEfforts(model.supportedReasoningEfforts, model.reasoningEffortFormat);
        }
        if (p.inferenceHostNodeIds !== undefined) {
            p.inferenceHostNodeIds = textList(p.inferenceHostNodeIds);
            assert(p.inferenceHostNodeIds.every(id => nodes.has(id)), 400, 'CONFIG', 'Nodo di inferenza non configurato.');
        }
        assert(p.inferenceDevice === undefined || p.inferenceDevice === 'cpu' || p.inferenceDevice === 'gpu', 400, 'CONFIG', 'Dispositivo di inferenza non valido.');
        p.nodeIds = textList(p.nodeIds);
        p.resourceGroupIds = textList(p.resourceGroupIds);
        assert(p.nodeIds.every(n => nodes.has(n)) && p.resourceGroupIds.every(g => groups.has(g)), 400, 'CONFIG', 'Risorse provider non valide.');
        if (p.loadProbe) validateLoadProbe(p.loadProbe, p.resourceGroupIds);
    }
    for (const p of cfg.providers)
        if (p.activation) {
            const longPrompt = p.activation.longPromptTimeoutMs;
            if (longPrompt !== undefined) assert(p.activation.nodeProtocol === true && localInferenceSource(p) &&
                Number.isSafeInteger(longPrompt) && longPrompt >= 600_000 && longPrompt <= 3_000_000,
                400, 'CONFIG', 'Il limite per input lunghi richiede un motore locale gestito e una durata fra 10 e 50 minuti.');
            if(p.activation.lifecycleSecretEnv) assert(/^[A-Z_][A-Z0-9_]{0,120}$/.test(p.activation.lifecycleSecretEnv),400,'CONFIG','Nome variabile lifecycle non valido.');
            for (const field of [p.activation.switchSecretEnv, p.activation.modelsSecretEnv, p.activation.stop?.secretEnv, p.activation.stop?.healthSecretEnv])
                assert(field === undefined || /^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(field), 400, 'CONFIG', 'Nome variabile della credenziale lifecycle non valido.');
            for (const flag of [p.activation.nodeProtocol, p.activation.stop?.nodeProtocol]) assert(flag === undefined || typeof flag === 'boolean', 400, 'CONFIG', 'nodeProtocol deve essere booleano.');
            if (p.activation.stop) {
                p.activation.stop.url=endpoint(p.activation.stop.url);
                p.activation.stop.healthUrl=endpoint(p.activation.stop.healthUrl);
            }
            const covered = cfg.resourceGroups.filter(g => p.resourceGroupIds.includes(g.id) || g.nodeIds.some(n => p.nodeIds.includes(n)));
            assert(covered.length > 0 && covered.every(g => g.capacity === 1), 400, 'CONFIG', 'Gli engine commutabili richiedono risorse esclusive capacity:1.');
            if (p.activation.recipeId) {
                const recipe = cfg.targets.find(t => t.id === p.activation?.targetId)?.commands.find(c => c.id === p.activation?.recipeId);
                assert(recipe, 400, 'CONFIG', 'Ricetta attivazione mancante.');
                recipe.controllerOnly = true;
            }
        }
    return cfg;
}
/** A switchable engine's allocated context can be smaller than the model's training
 * window. Unmanaged providers still own their discovery metadata. */
export function managedWindow(provider: SeedProvider | undefined, model: string) {
    if (!provider || !localInferenceSource(provider)) return;
    const profile = provider.models?.find(entry => entry.model === model);
    if (!profile?.contextWindow) return;
    if (provider.activation?.nodeProtocol && provider.activation.expectedModel === (profile.mayaAbliteration?.baseModel ?? model)
        || profile.capabilities?.length === 1 && profile.capabilities[0] === 'embedding') return profile.contextWindow;
}

export function routeResources(model: ModelRoute, config: Config, provider?: Provider): string[] {
    const nodes = new Set([...model.nodeIds, ...provider?.nodeIds ?? []]);
    const inferred = config.resourceGroups.filter(g => g.nodeIds.some(id => nodes.has(id))).map(g => g.id);
    return [...new Set([...model.resourceGroupIds, ...provider?.resourceGroupIds ?? [], ...inferred])];
}
