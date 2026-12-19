import type { IntelligentPolicy } from '../contracts.ts';

/** Shared by the coordinator, the web composer and the editor panel. */
export function defaultIntelligence(): IntelligentPolicy {
    return {preference:'balanced', saveQuota:true, switchModel:true, parallel:true, resume:true,
        compact:true, reevaluateSeconds:30, reservePercent:10};
}
