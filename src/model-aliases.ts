import type { ModelRoute } from './contracts.ts';
import type { Config, SeedProvider } from './config.ts';

// Aliases exported by the original gateway, scoped to explicitly configured engine providers.
const legacy: Record<string,string[]> = {
    'strix-qwen':['qwen38-uncensored-gufo','qwen','qwen38','qwen3.8','qwen-38b','qwen38-uncensored'],
    'strix-deepseek':['ds41-abliterated-q2-imatrix','deepseek','deepseek-v4.1','deepseek-v4.1-flash','ds41','ds4.1'],
    'cuda-qwen':['qwen38-strata-100tps','qwen-strata','strata-qwen','qwen38-strata','qwen3.8-flash-next-iq3_s','qwen-100tps','qwen-rtx3090'],
    'cuda-deepseek':['ds41-strata-cuda','ds41-strata','strata-ds41','deepseek-strata','deepseek-v4.1-flash-ist-das-2.00bpw','deepseek-rtx3090','kirei-strata-cuda3090','kirei-strata'],
    'cuda-glm':['glm-5.3-flash','glm53-flash','glm-5.3','glm5.3','glm','glm5','maya-glm','glm-rtx3090']
};
const mayaVariantId = 'glm-5.3-flash-abliterated';
const mayaVariantAliases = [mayaVariantId, 'glm-5.3-abliterated', 'glm-abliterated'];

export function isLegacyModelName(providerId: string, model: string): boolean {
    const name = model.trim().toLowerCase();
    return (Object.hasOwn(legacy, providerId) && legacy[providerId].includes(name))
        || (providerId === 'cuda-glm' && mayaVariantAliases.includes(name));
}

export function profileAliases(provider: SeedProvider, model: NonNullable<SeedProvider['models']>[number]): string[] {
    if (model.aliases) return model.aliases;
    if (model.mayaAbliteration)
        return provider.id === 'cuda-glm' && model.model === mayaVariantId ? mayaVariantAliases : [model.model];
    if (provider.tag && ['cluster','local'].includes(provider.tag) && Object.hasOwn(legacy, provider.id) &&
        provider.models?.filter(m => !m.mayaAbliteration).length === 1) return legacy[provider.id];
    return [];
}

export function aliasRoutes(config:Config,models:ModelRoute[]) {
    const aliases = new Map<string,ModelRoute[]>();
    for(const provider of config.providers) {
        const routes=models.filter(m=>m.providerId===provider.id && m.enabled);
        for(const model of provider.models ?? []) {
            const configured = profileAliases(provider,model);
            for(const alias of configured) {
                const available=routes.filter(m=>m.model===model.model);
                if(available.length) aliases.set(alias,[...(aliases.get(alias) ?? []), ...available]);
            }
        }
    }
    return aliases;
}

/** Public model IDs from the model list of the original gateway. Other aliases remain valid inputs. */
const historicalCatalog: Record<string, { names: string[]; outputBudget: number }> = {
    'strix-qwen': { names: ['qwen38-uncensored-gufo'], outputBudget: 8192 },
    'strix-deepseek': { names: ['ds41-abliterated-q2-imatrix', 'deepseek-v4.1-flash'], outputBudget: 6144 },
    'cuda-qwen': { names: ['qwen38-strata-100tps'], outputBudget: 8192 },
    'cuda-deepseek': { names: ['ds41-strata-cuda'], outputBudget: 6144 },
    'cuda-glm': { names: ['glm-5.3-flash', mayaVariantId], outputBudget: 8192 },
};

export function historicalOutputBudget(route: ModelRoute): number | undefined {
    const policy = Object.hasOwn(historicalCatalog, route.providerId) ? historicalCatalog[route.providerId] : undefined;
    if (!policy) return undefined;
    return Math.min(policy.outputBudget, route.maxOutputTokens ?? policy.outputBudget, route.contextWindow ?? policy.outputBudget);
}

export function legacyCatalogEntries(aliases: Map<string, ModelRoute[]>) {
    const entries = [];
    for (const [providerId, { names }] of Object.entries(historicalCatalog)) {
        for (const name of names) {
            const routes = aliases.get(name);
            if (routes?.length !== 1 || routes[0].providerId !== providerId) continue;
            const route = routes[0];
            const output = historicalOutputBudget(route)!;
            // Keep the 1,024-token template allowance of the original 196,608-token Gufo profile.
            const gufoLimit = route.model === 'qwen38-uncensored-gufo' && route.contextWindow === 262_144
                ? 262_144 - 8_192 - 1_024 : 187_392;
            entries.push({ id: name, route, max_output_tokens: output,
                max_input_tokens: route.contextWindow ? Math.min(route.contextWindow - output, providerId === 'strix-qwen' ? gufoLimit : Infinity) : undefined });
        }
    }
    return entries;
}

export function matchApiModel(config: Config, available: ModelRoute[], selected: string): ModelRoute[] {
    const route = available.find(model => model.id === selected);
    if (route) return [route];
    const name = selected.trim(), aliases = aliasRoutes(config, available);
    const exact = aliases.get(name);
    if (exact) return exact;
    // Only the gateway's historical names were case-insensitive. Provider model IDs can be case-sensitive.
    const folded = name.toLowerCase();
    const historical = aliases.get(folded);
    if (historical?.some(model => isLegacyModelName(model.providerId, folded))) return historical;
    return available.filter(model => model.enabled && model.model === name);
}
