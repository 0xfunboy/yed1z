export type PressureProfile = 'rtx-3090-v1' | 'dual-strix-v1';

/** Config-only read endpoint. Never accepted from a chat message or web client. */
export interface LoadProbe {
    kind: 'llama-slots' | 'json';
    url: string;
    capacity?: number;
    timeoutMs?: number;
    maxAgeMs?: number;
    /** Require the physical admission domain on every measurement. */
    pressureProfile?: PressureProfile;
    /** Environment variable resolved only on the coordinator. Never returned as a secret. */
    secretEnv?: string;
}
/** Engine counters only: raw slot parameters/prompts and probe URLs are discarded. */
export interface ProviderLoadObservation {
    providerId: string;
    kind: LoadProbe['kind'];
    status: 'available' | 'busy' | 'unknown' | 'stale';
    activeRequests?: number;
    queuedRequests?: number;
    capacity?: number;
    residentModel?: string;
    uncertainRequests?: number;
    pressureProfile?: PressureProfile;
    protection?: string;
    /** A cold start veto on just this route. The shared hardware may be healthy. */
    switchProtection?: string;
    /** Wall-clock deadline supplied by a verified bridge. Never grants admission. */
    protectionUntil?: number;
    observedAt?: string;
    lastAttemptAt: string;
    expiresAt?: string;
    reason: string;
    source: 'engine';
}
export interface LoadProbeTarget {
    id: string;
    enabled?: boolean;
    activation?: {expectedModel:string|string[]};
    loadProbe?: LoadProbe;
}
