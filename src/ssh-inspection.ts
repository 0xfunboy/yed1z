import { execute } from './execution/index.ts';
import type { ExecutionTarget } from './execution/types.ts';
import type { SshInspection } from './contracts.ts';

function failureKind(error: unknown): NonNullable<SshInspection['issue']> {
    const text = error instanceof Error ? error.message : String(error);
    if (/host key verification|host identification has changed/i.test(text)) return 'host-key';
    if (/permission denied|authentication failed/i.test(text)) return 'authentication';
    if (/protocol|generation|capabilities/i.test(text)) return 'protocol';
    if (/timed? ?out|deadline|interrupted|aborted/i.test(text)) return 'timeout';
    if (/could not resolve|connection refused|no route to host|network is unreachable/i.test(text)) return 'connection';
    return 'runner';
}

/** Only the configured SSH runner can answer this probe. No client-supplied argv,
 * workspace or shell is passed to it. Concurrent requests share one observation. */
export class SshInspector {
    private pending = new Map<string, Promise<SshInspection>>();
    private observations = new Map<string, SshInspection>();
    private readonly run: typeof execute;
    constructor(run = execute) { this.run = run; }

    last(id: string): SshInspection | undefined { return this.observations.get(id); }

    inspect(target: ExecutionTarget, shutdown: AbortSignal): Promise<SshInspection> {
        const pending = this.pending.get(target.id);
        if (pending) return pending;
        const request = this.sample(target, shutdown).then(observation => {
            this.observations.set(target.id, observation);
            return observation;
        }).finally(() => this.pending.delete(target.id));
        this.pending.set(target.id, request);
        return request;
    }

    private async sample(target: ExecutionTarget, shutdown: AbortSignal): Promise<SshInspection> {
        const start = performance.now();
        let issue: SshInspection['issue'];
        try {
            const result = await this.run({ target, operation: { kind: 'telemetry' }, signal: AbortSignal.any([shutdown, AbortSignal.timeout(22_000)]), approve: async () => false });
            const data = result.data as { schema?: string; observedAt?: string } | undefined;
            if (!result.ok || data?.schema !== 'yed1z.telemetry.v1' || !data.observedAt || !Number.isFinite(Date.parse(data.observedAt))) issue = 'runner';
        } catch (error) { issue = failureKind(error); }
        return { targetId: target.id, checkedAt: new Date().toISOString(), durationMs: Math.round(performance.now() - start), ...(issue ? {issue} : {}) };
    }
}
