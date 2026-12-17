/** Public routing data. No account owners, credentials or other users' task text. */
export type RoutePurpose = 'chat' | 'primary' | 'researcher' | 'coder' | 'reviewer' | 'embedding';
/** Explicit operator estimates or measured samples, never inferred from a model name. */
export interface RouteCostEstimate {
    currency: string;
    inputPerMillion: number;
    outputPerMillion: number;
    loadMs?: number;
    tokensPerSecond?: number;
    qualityTier?: number;
    observedAt: string;
    source: 'operator' | 'measured';
    maxAgeMs?: number;
}
export interface RoutingEstimate {
    policy: 'least-cost' | 'fastest';
    source: 'estimate';
    currency: string;
    cost: number;
    serviceMs?: number;
    inputTokens: number;
    outputTokens: number;
    observedAt: string;
    candidatesCompared: number;
}
export interface RouteDecision {
    accountDecision?: {accountId: string; quota: import('./account-routing-policy.ts').RouteQuotaSignal; priority: number};
    requestedRouteId: string;
    chosenRouteId: string;
    switched: boolean;
    waitMs: number;
    reason: string;
    estimate?: RoutingEstimate;
}
export interface RouteAvailability {
    credit?: import('./quota-credit.ts').CreditCounter[];
    routeId: string;
    status: 'available' | 'busy' | 'cooldown' | 'disabled' | 'unavailable' | 'unknown';
    activeCount: number;
    queueCount: number;
    externalActiveRequests?: number;
    externalQueuedRequests?: number;
    resourceGroupIds: string[];
    busyResourceIds: string[];
    busyResourceLabels: string[];
    oldestWaitMs?: number;
    cooldownUntil?: string;
    quotaLimited?: true;
    /** A recorded engine switch needs operator review before reuse. */
    lifecycleUncertain?: true;
    engineUnavailable?: true;
    reason: string;
    observedAt: string;
    source: 'coordinator' | 'provider' | 'configuration';
}
