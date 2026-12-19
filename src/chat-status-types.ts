import type { Account, Provider, ProviderKind, Quota } from './contracts.ts';
import type { ProviderLoadObservation } from './load-types.ts';

/** Read-only coordinator snapshot. Neither a quota probe nor a model admission. */
export interface ChatStatus {
    observedAt: string;
    recentSince: string;
    accounts: ChatStatusAccount[];
    models: ChatStatusModel[];
}

export interface ChatStatusAccount {
    id: string;
    label: string;
    providerId: string;
    providerLabel: string;
    kind: ProviderKind;
    tag: Provider['tag'];
    local: boolean;
    enabled: boolean;
    status: Account['status'];
    quota?: Quota;
    /** Balance after coordinator reservations on the same visible sample. */
    available?: Partial<Record<'remainingRequests'|'remainingTokens'|'remainingProjectTokens',number>>;
    /** Freshness of the provider sample. Individual windows may have older observedAt values. */
    quotaFresh: boolean;
    /** Only the outcome of an authorized background check, never CLI diagnostics. */
    usageCheck?: 'pending'|'observed'|'unavailable'|'verification-required'|'sign-in-required'|'unsupported'|'invalid-response';
    usageCheckedAt?: string;
    sessionExpiresAt?: string;
}

export interface ChatStatusActivity {
    /** One entry per distinct personal conversation. Queued work counts separately. */
    mine: string[];
    mineQueued: string[];
    /** Current queue position only when the coordinator can observe it. */
    positions: Array<{conversationId:string; position:number}>;
    /** Distinct active conversations of other users. */
    others: number;
    /** All waiting harness conversations, including mine, excluding the gateway. */
    queued: number;
    /** Gateway requests from every user, including mine. */
    gateway: number;
    gatewayQueued: number;
}

export interface ChatStatusModel {
    id: string;
    label: string;
    model: string;
    providerId: string;
    accountId: string;
    enabled: boolean;
    /** Applicable windows on this account. The same bucket may serve several models. */
    quotaBucketIds?: string[];
    resourceGroupIds: string[];
    activity: ChatStatusActivity;
    /** Other routes on the same local resource, excluding this route. */
    sharedActivity?: ChatStatusActivity;
    /** Per-engine observation. May include the activity above and external clients. */
    load?: ProviderLoadObservation;
    ready?: 'ready'|'unknown'|'standby';
    /** Completed model calls since recentSince, including the gateway. */
    recent?: {
        mine:number;
        others:number;
        lastAt:string;
        mineLastAt?:string;
        /** Only currently readable personal chats. API calls remain in the totals. */
        mineByChat?:Array<{conversationId:string;calls:number}>;
    };
}

/** Composer snapshot. No activity history, chat identifiers or hardware probes. */
export type ChatQuotaModel = Pick<ChatStatusModel,'id'|'label'|'model'|'providerId'|'accountId'|'enabled'> & {
    quotaBucketIds: string[];
};
export interface ChatQuotaStatus {
    observedAt: string;
    accounts: ChatStatusAccount[];
    models: ChatQuotaModel[];
}
