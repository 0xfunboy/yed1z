import type { ModelRoute } from './contracts.ts';
import type { Config } from './config.ts';

// Aliases exported by the original gateway, scoped to explicitly configured engine providers.
const legacy: Record<string,string[]> = {
    'strix-qwen':['qwen38-uncensored-gufo','qwen','qwen38','qwen3.8','qwen-38b','qwen38-uncensored'],
    'strix-deepseek':['ds41-abliterated-q2-imatrix','deepseek','deepseek-v4.1','deepseek-v4.1-flash','ds41','ds4.1'],
    'cuda-qwen':['qwen38-strata-100tps','qwen-strata','strata-qwen','qwen38-strata','qwen3.8-flash-next-iq3_s','qwen-100tps','qwen-rtx3090'],
    'cuda-deepseek':['ds41-strata-cuda','ds41-strata','strata-ds41','deepseek-strata','deepseek-v4.1-flash-ist-das-2.00bpw','deepseek-rtx3090','kirei-strata-cuda3090','kirei-strata'],
    'cuda-glm':['glm-5.3-flash','glm53-flash','glm-5.3','glm5.3','glm','glm5','maya-glm','glm-rtx3090']
};
export function isLegacyModelName(providerId: string, model: string): boolean {
    return Object.hasOwn(legacy, providerId) && legacy[providerId].includes(model.trim().toLowerCase());
}

export function aliasRoutes(config:Config,models:ModelRoute[]) {
    const aliases = new Map<string,ModelRoute[]>();
    for(const provider of config.providers) {
        const routes=models.filter(m=>m.providerId===provider.id && m.enabled);
        for(const model of provider.models ?? []) {
            const configured=model.aliases ?? (provider.models?.length===1 && provider.tag && ['cluster','local'].includes(provider.tag) ? legacy[provider.id] : []) ?? [];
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
    'cuda-glm': { names: ['glm-5.3-flash'], outputBudget: 8192 },
};

export function legacyCatalogEntries(aliases: Map<string, ModelRoute[]>) {
    const entries = [];
    for (const [providerId, { names, outputBudget }] of Object.entries(historicalCatalog)) {
        for (const name of names) {
            const routes = aliases.get(name);
            if (routes?.length !== 1 || routes[0].providerId !== providerId) continue;
            const route = routes[0];
            const output = Math.min(route.maxOutputTokens ?? outputBudget, outputBudget, route.contextWindow ?? outputBudget);
            entries.push({ id: name, route, max_output_tokens: output,
                max_input_tokens: route.contextWindow ? Math.min(route.contextWindow - output, providerId === 'strix-qwen' ? 187392 : Infinity) : undefined });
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
    if (historical?.some(model => Object.hasOwn(legacy, model.providerId) && legacy[model.providerId].includes(folded))) return historical;
    return available.filter(model => model.enabled && model.model === name);
}
