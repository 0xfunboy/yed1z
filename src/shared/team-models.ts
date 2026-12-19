import type { Conversation, ModelRoute, Provider, RoutingPreferences } from '../contracts.ts';

export type TeamProvider = 'codex' | 'claude' | 'antigravity';
export type TeamTier = 'light' | 'balanced' | 'strong';
export interface TeamModelProfile {
    provider: TeamProvider;
    tier: TeamTier;
    effort: 'low' | 'medium' | 'high';
}
export const claudeSubscriptionModels = ([
    { id: 'opus', familyLabel: 'Claude Opus', version: '5.5' },
    { id: 'sonnet', familyLabel: 'Claude Sonnet', version: '5.5' },
    { id: 'haiku', familyLabel: 'Claude Haiku', version: '5.5' }
] as const).map(({ id, familyLabel, version }) => ({
    id,
    familyLabel,
    label: familyLabel + ' ' + version,
    upstreamId: 'claude-' + id + '-' + version.replaceAll('.', '-')
}));
export type ClaudeSubscriptionModel = typeof claudeSubscriptionModels[number]['id'];
export function claudeModelVersion(model: string) {
    return claudeSubscriptionModels.find(item => item.id === model);
}

export function isClaudeModelId(model: string): boolean {
    return /^claude-(?:\d+(?:-\d+)*-)?[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*-\d+(?:-\d+)*(?:\[1m\])?$/u.test(model);
}

const slots: Record<TeamProvider, Record<TeamTier, string[]>> = {
    codex: {
        light: ['gpt-6-luna', 'gpt-5.6-luna'],
        balanced: ['gpt-6.1-sol', 'gpt-6.2-sol', 'gpt-6-sol', 'gpt-5.6-sol'],
        strong: ['gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6-astra']
    },
    claude: {
        light: ['haiku', 'claude-haiku-5-5', 'claude-haiku-4-5', 'claude-3-5-haiku'],
        balanced: ['sonnet', 'claude-sonnet-5-5', 'claude-sonnet-5', 'claude-sonnet-4-6', 'claude-sonnet-4-5'],
        strong: ['opus', 'claude-opus-5-5', 'claude-opus-5', 'claude-opus-4-8', 'claude-opus-4-7', 'claude-opus-4-6']
    },
    antigravity: {
        light: ['gemini-4-hydrogen', 'gemini-3.8-flash'],
        balanced: ['gemini-4-carbon', 'gemini-4-argon'],
        strong: ['gemini-4-neon']
    }
};
const efforts = { light: 'low', balanced: 'medium', strong: 'high' } as const;

export function teamProvider(provider: Pick<Provider, 'kind' | 'tag'> | undefined, model: string): TeamProvider | undefined {
    if (provider?.kind === 'codex' || provider?.kind === 'antigravity') return provider.kind;
    if (provider?.kind === 'claude-cli' || provider?.kind === 'anthropic' || (provider && !['local', 'cluster'].includes(provider.tag ?? '') && /^claude-/i.test(model))) return 'claude';
}

function modelKey(model: string, provider: TeamProvider): string {
    const key = model.toLowerCase();
    return provider === 'claude' ? key.replace(/-\d{8}$/u, '') :
        provider === 'antigravity' ? key.replace(/-(?:low|medium|high|xhigh|max)$/u, '') : key;
}
/** Preferred models for automatic intent routing and tier labels. */
export function teamModelProfiles(models: ModelRoute[], providers: Provider[]): Record<string, TeamModelProfile> {
    const providerById = new Map(providers.filter(provider => provider.enabled).map(provider => [provider.id, provider]));
    const profiles: Record<string, TeamModelProfile> = {};
    for (const [family, levels] of Object.entries(slots) as Array<[TeamProvider, typeof slots[TeamProvider]]>) {
        const candidates = models.filter(route => route.discoveryStatus !== 'missing' &&
            teamProvider(providerById.get(route.providerId), route.model) === family);
        for (const [tier, ids] of Object.entries(levels) as Array<[TeamTier, string[]]>) {
            const enabled = candidates.filter(route => route.enabled && !route.archived);
            const choice = ids.find(key => enabled.some(route => modelKey(route.model, family) === key)) ??
                ids.find(key => candidates.some(route => route.discoveryStatus === 'present' && modelKey(route.model, family) === key));
            const matching = candidates.filter(route => modelKey(route.model, family) === choice);
            const live = matching.filter(route => route.enabled && !route.archived);
            const variants = live.length ? live : matching.filter(route => route.discoveryStatus === 'present');
            // Choose one concrete upstream ID for this slot. Exact IDs are
            // required for cross-account rotation, even when labels match.
            const selected = variants.find(route => family === 'antigravity' && route.model.toLowerCase() === choice + '-' + efforts[tier]) ??
                variants.find(route => route.model.toLowerCase() === choice) ??
                [...variants].sort((a, b) => b.model.localeCompare(a.model))[0];
            for (const route of matching) if (route.model === selected?.model)
                profiles[route.id] = { provider: family, tier, effort: efforts[tier] };
        }
    }
    return profiles;
}

export type TeamWorkload = 'quick' | 'frontend' | 'coding' | 'deep' | 'general';
export const teamWorkloads: readonly TeamWorkload[] = ['quick', 'frontend', 'coding', 'deep', 'general'];

export function matchesConfiguredModel(route: Pick<ModelRoute, 'providerId' | 'model'> | undefined,
    configured: Pick<ModelRoute, 'providerId' | 'model'> | undefined): boolean {
    return !!route && !!configured && route.providerId === configured.providerId && route.model === configured.model;
}

export function projectConversationIntentRouting(routing?: Pick<RoutingPreferences, 'strategy' | 'intentRouting'>, teamDefault = false): boolean | undefined {
    if (routing?.strategy === 'pinned') return false;
    return routing?.intentRouting ?? (teamDefault ? true : undefined);
}

export function conversationIntentRouting(conversation: Pick<Conversation, 'routeId' | 'intentRouting'> | undefined, projectDefault?: boolean): boolean | undefined {
    return conversation?.intentRouting ?? (conversation?.routeId ? false : projectDefault);
}

export function teamWorkload(text: string, mission: boolean): TeamWorkload {
    const value = text.normalize('NFKC').toLowerCase();
    // Keep the five categories shared with the optional local classifier.
    // A long source to summarize doesn't by itself imply a complex task.
    if (!mission && /^(?:(?:puoi|please|can you|per favore)\s+)?(?:riassum\w*|traduc\w*|riscriv\w*|estrai|classifica|summari[sz]\w*|translate|extract|rewrite)\b/u.test(value.trimStart())) return 'quick';
    if (/\b(architettur\w*|architect\w*|migration\w*|migrazion\w*|incident\w*|regression\w*|refactor\w*|multi[- ]?repo|concorren\w*|concurren\w*|deadlock|race condition|postmortem|root cause|causa radice|audit|rollback|disaster recovery)\b/u.test(value)) return 'deep';
    if (/\b(front[- ]?end|css|layout|ui|ux|landing|microcopy|copywriting|design system|interfacc\w*|responsive|webview|wireframe|typography|tipografia|grafica)\b/u.test(value)) return 'frontend';
    if (mission || /\b(codice|code|debug\w*|patch|bug|tests?|typescript|javascript|python|gdscript|implemen\w*|compil\w*|build|fix\w*|corregg\w*|stack trace|traceback|unit test|commit|pull request|deploy\w*|backend)\b/u.test(value)) return 'coding';
    if (value.length < 950 && /\b(riassum\w*|traduc\w*|riscriv\w*|estrai|format\w*|classific\w*|summari[sz]\w*|translat\w*|extract|rewrite)\b/u.test(value)) return 'quick';
    return 'general';
}
