import type { Account, Provider } from './contracts.ts';

/** Server-owned access facts. A client acknowledgement never grants provider rights. */
export interface ProviderAccessPolicy {
    version: 1;
    authKind: 'consumer' | 'api' | 'cloud' | 'enterprise' | 'unknown';
    source: 'runtime' | 'configuration' | 'migration';
    permissions: { interactive: boolean; orchestrate: boolean; delegate: boolean; rotate: boolean };
    reason: string;
    reviewedAt?: string;
}
export interface ProviderAccessIssue {
    kind: 'service-disabled' | 'terms-restricted' | 'authentication';
    code: string;
    message: string;
    observedAt: string;
}
export type ProviderAccessUse = 'interactive' | 'orchestration' | 'probe';
export const ANTIGRAVITY_ACCESS_DOCS = 'https://antigravity.google/docs/faq';
const PERSONAL = { interactive: true, orchestrate: false, delegate: false, rotate: false };
const DISABLED = { interactive: false, orchestrate: false, delegate: false, rotate: false };

/** The installed native adapter does not implement Gemini API/Cloud/Enterprise
 * authentication selection. Metadata claiming such a mode cannot enable it. */
export function effectiveAccessPolicy(provider: Pick<Provider, 'kind' | 'claudeSubscription'>, account: Pick<Account, 'hasSecret' | 'accessPolicy'>, includedUsageOnly?: boolean, isolatedMissionAllowed = false): ProviderAccessPolicy {
    const stored = account.accessPolicy;
    const mission = includedUsageOnly === true && isolatedMissionAllowed;
    if (provider.kind === 'codex' && includedUsageOnly) return {
        version: 1, authKind: 'consumer', source: 'configuration',
        permissions: { interactive: stored?.permissions.interactive !== false, orchestrate: mission, delegate: false, rotate: stored?.permissions.rotate !== false },
        reason: 'Chat personale con login ChatGPT. Il runtime controlla quota e crediti prima di inviare la richiesta.'
    };
    if (provider.kind === 'claude-cli' && provider.claudeSubscription) return {
        version: 1, authKind: 'consumer', source: 'configuration', permissions: { ...(account.hasSecret ? DISABLED : PERSONAL), orchestrate: !account.hasSecret && mission },
        reason: 'Abbonamento Claude Code del titolare, disponibile nella sua chat testuale.'
    };
    if (provider.kind === 'claude-cli') return {
        version: 1, authKind: 'api', source: 'configuration', permissions: { ...(account.hasSecret ? PERSONAL : DISABLED) },
        reason: 'Claude Code usa una chiave personale Claude Console per la chat testuale del titolare.'
    };
    if (provider.kind === 'antigravity') {
        const unsupported = stored && !['unknown', 'consumer'].includes(stored.authKind);
        return {
            version: 1, authKind: stored?.authKind ?? 'unknown', source: stored?.source ?? 'migration',
            permissions: { ...(unsupported ? DISABLED : PERSONAL), orchestrate: !unsupported && mission },
            reason: unsupported
                ? 'Questo adapter ACP non ha verificato il metodo API, Cloud o Enterprise dichiarato. Usa il collegamento Gemini API; una dichiarazione del piano non abilita il runtime.'
                : 'Profilo Antigravity personale con account fisso: solo uso interattivo del titolare. Deleghe, orchestrazione e rotazione non abilitate; il piano del provider non è attestato dal login.',
            ...(stored?.reviewedAt ? { reviewedAt: stored.reviewedAt } : {})
        };
    }
    // Existing HTTP/API and Codex capabilities retain their application policy.
    // This is not an assertion about an unseen provider subscription contract.
    return {
        version: 1, authKind: provider.kind === 'gemini' || account.hasSecret ? 'api' : 'unknown',
        source: 'configuration', permissions: {
            interactive: stored?.permissions.interactive !== false,
            orchestrate: stored?.permissions.orchestrate !== false,
            delegate: stored?.permissions.delegate !== false,
            rotate: stored?.permissions.rotate !== false
        },
        reason: provider.kind === 'codex' ? 'Runtime ufficiale Codex; accesso e quote restano soggetti al profilo configurato.'
            : 'Endpoint di inferenza configurato dal titolare; deleghe, budget e quote del coordinator restano applicati.'
    };
}

export function accessPolicyDenial(provider: Pick<Provider, 'kind' | 'claudeSubscription'>, account: Account, actorId: string,
    use: ProviderAccessUse = 'orchestration', automatedSelection = false, teamChat = false,
    scope: {includedUsageOnly?: boolean; isolatedMissionAllowed?: boolean} = {}): string | undefined {
    const mission = use === 'orchestration' && scope.isolatedMissionAllowed === true && scope.includedUsageOnly === true;
    const policy = effectiveAccessPolicy(provider, account, scope.includedUsageOnly, mission);
    if (account.ownerId !== actorId && !policy.permissions.delegate && !(teamChat && use === 'interactive') && !mission)
        return 'Il profilo del provider è personale e non può essere delegato.';
    if (automatedSelection && !policy.permissions.rotate) return 'Questo profilo richiede un account fisso: selezione automatica, pool e rotazione non sono autorizzati.';
    if (use === 'orchestration' && !policy.permissions.orchestrate) return policy.reason;
    if ((use === 'interactive' || use === 'probe') && !policy.permissions.interactive) return policy.reason;
}

/** Classify provider failures only, never model text or a guessed quota balance.
 * Store bounded generic diagnostics: upstream error bodies may contain secrets. */
export function providerAccessFailure(error: unknown): Omit<ProviderAccessIssue, 'observedAt'> | undefined {
    if (!error || typeof error !== 'object') return;
    const details = error as { code?: unknown; providerCode?: unknown; message?: unknown; status?: unknown; upstreamStatus?: unknown };
    const code = typeof details.providerCode === 'string' ? details.providerCode : typeof details.code === 'string' ? details.code : '';
    if (['PROVIDER_ACCESS_POLICY', 'PROVIDER_SUSPENDED', 'PROVIDER_AUTH_REQUIRED', 'FORBIDDEN', 'NOT_FOUND'].includes(code)) return;
    const text = `${code} ${typeof details.message === 'string' ? details.message.slice(0, 8192) : ''}`;
    if (/\b(?:service[_ -]disabled|account[_ -]suspended)\b|\b(?:account|service)\s+(?:has been\s+|is\s+)?(?:disabled|suspended)\b/i.test(text))
        return { kind: 'service-disabled', code: 'SERVICE_DISABLED', message: 'Il provider ha disabilitato o sospeso l’accesso. Connessione in quarantena; nessuna rotazione automatica. Verifica lo stato con il provider.' };
    if (/\b(?:tos[_ -]violation|terms[_ -](?:restricted|violation)|terms[_ -]of[_ -]service[_ -]violation)\b|\b(?:violation|breach|violat(?:es|ing|ion of))\b.{0,80}\bterms of (?:service|use)\b|\bterms of (?:service|use)\b.{0,80}\b(?:violat\w*|breach)\b/i.test(text))
        return { kind: 'terms-restricted', code: 'TERMS_RESTRICTED', message: 'Il provider ha segnalato una restrizione delle condizioni di accesso. Connessione in quarantena; nessun retry o passaggio automatico ad altri account.' };
    // A 403 can reject one prompt, model or operation while the credential
    // remains valid. Persist an identity failure only with an authentication
    // signal; request-scoped denials still fail without automatic fallback.
    if (details.status === 401 || details.upstreamStatus === 401 ||
        /\b(?:authentication[_ -]required|invalid[_ -](?:api[_ -]key|credentials|grant)|unauthenticated|unauthorized|login required)\b/i.test(text))
        return { kind: 'authentication', code: 'AUTHENTICATION_REQUIRED', message: 'Il provider ha rifiutato l’autenticazione di questo account. Ripara la credenziale o completa il login ufficiale.' };
}

export function isAccessQuarantined(account: Pick<Account, 'accessIssue'>): boolean {
    return !!account.accessIssue && account.accessIssue.kind !== 'authentication';
}
