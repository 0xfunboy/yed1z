import type { Provider } from '../contracts.ts';

/** Limit an installation to the official CLIs and its own inference servers. */
export function inferenceSourceAllowed(provider: Pick<Provider, 'id' | 'kind' | 'tag' | 'baseUrl'>, cliAndLocalOnly: boolean | undefined, includedUsageOnly = false): boolean {
    if (includedUsageOnly && provider.kind === 'claude-cli') return false;
    if (includedUsageOnly) cliAndLocalOnly = true;
    if (!cliAndLocalOnly) return true;
    if (provider.kind === 'codex' || provider.kind === 'antigravity' || provider.kind === 'claude-cli') return true;
    if (provider.tag === 'gemrouter' || /gemrouter/i.test(provider.id)) return false;
    if (!['ollama', 'openai-compatible', 'openai-responses'].includes(provider.kind) || !provider.baseUrl) return false;
    if (provider.tag !== 'local' && provider.tag !== 'cluster') return false;
    const url = URL.parse(provider.baseUrl);
    if (!url || !['http:', 'https:'].includes(url.protocol)) return false;
    const host = url.hostname.toLowerCase();
    return /^(localhost|\[::1\]|127\.[\d.]+|10\.[\d.]+|192\.168\.[\d.]+|172\.(?:1[6-9]|2\d|3[01])\.[\d.]+)$/u.test(host) || host.endsWith('.local');
}

export function localInferenceSource(provider: Pick<Provider, 'id' | 'kind' | 'tag' | 'baseUrl'>): boolean {
    return ['openai-compatible', 'openai-responses', 'ollama'].includes(provider.kind) && inferenceSourceAllowed(provider, true);
}
