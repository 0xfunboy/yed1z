import { record } from './http-utils.ts';
import type { QuotaObservation } from './types.ts';

type Bucket = NonNullable<QuotaObservation['buckets']>[number];

const claudePeriods = {
    five_hour: { name: '5 h', windowMinutes: 300 },
    seven_day: { name: '7 d', windowMinutes: 10_080 },
} as const;

const percentage = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100;

/** Project only typed plan meters from the SDK get_usage control reply. This
 * display snapshot includes model-specific limits, not a routing decision.
 * The CLI reports percentages here, unlike the fractions on turn events. */
export function claudeUsageQuota(response: Record<string, unknown>): QuotaObservation | undefined {
    if (response.rate_limits_available !== true) return;
    const limits = record(response.rate_limits);
    const buckets = new Map<string, Bucket>();
    const add = (value: unknown, period: keyof typeof claudePeriods, id: string, label: string) => {
        const { utilization, utilization_precise: precise, resets_at: reset } = record(value);
        if (!percentage(utilization)) return;
        // The precise display field can stay just under 100 at exhaustion.
        const usedPercent = utilization < 100 && percentage(precise) && Math.abs(precise - utilization) < 1 ? precise : utilization;
        if (reset != null && (typeof reset !== 'string' || !/^\d{4}-\d{2}-\d{2}T/u.test(reset) || !Number.isFinite(Date.parse(reset)))) return;
        const bucket = buckets.get(id) ?? { id, label, windows: [] };
        const window = claudePeriods[period];
        if (bucket.windows.some(row => row.windowMinutes === window.windowMinutes)) return;
        bucket.windows.push({ ...window, usedPercent, remainingPercent: 100 - usedPercent,
            ...(typeof reset === 'string' && { resetsAt: Date.parse(reset) / 1000 }) });
        buckets.set(id, bucket);
    };
    add(limits.five_hour, 'five_hour', 'claude-subscription', 'Claude');
    add(limits.seven_day, 'seven_day', 'claude-subscription', 'Claude');
    add(limits.seven_day_opus, 'seven_day', 'claude-opus', 'Claude Opus');
    add(limits.seven_day_sonnet, 'seven_day', 'claude-sonnet', 'Claude Sonnet');
    add(limits.seven_day_oauth_apps, 'seven_day', 'claude-oauth-apps', 'Claude OAuth');
    if (Array.isArray(limits.model_scoped)) {
        for (const raw of limits.model_scoped.slice(0, 32)) {
            const name = record(raw).display_name;
            if (typeof name !== 'string') continue;
            const match = /^(?:Claude )?(Opus|Sonnet|Haiku|Fable)(?: (\d{1,2}(?:\.\d{1,2})?))?$/iu.exec(name);
            if (!match) continue;
            const family = match[1][0].toUpperCase()+match[1].slice(1).toLowerCase();
            const model = family+(match[2] ? ' '+match[2] : '');
            add(raw, 'seven_day', 'claude-'+model.toLowerCase().replace(/[ .]/gu, '-'), 'Claude '+model);
        }
    }
    if (!buckets.size) return;
    return { state: 'known', source: 'official-runtime', observedAt: new Date().toISOString(), buckets: [...buckets.values()] };
}
