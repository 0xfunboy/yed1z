import { execFile } from 'node:child_process';
import { withAntigravityText } from './antigravity-text.ts';
import type { AdapterConnection } from './types.ts';

export type AntigravityUsageCheck =
    | { state: 'verification-required'; accountVerificationUri?: string }
    | { state: 'quota-observed' | 'unknown' };

/** CLI diagnostics can contain authentication data. Return only the classified
 * result and the exact Google continuation action, never stdout or stderr. */
export function antigravityUsageResult(success: boolean, stdout: string, stderr: string): AntigravityUsageCheck {
    if (success) {
        try {
            const data = JSON.parse(stdout);
            const quotas = Array.isArray(data) ? data : data?.quotas;
            if (Array.isArray(quotas) && quotas.length) return { state: 'quota-observed' };
        } catch { /* Older CLI versions may not support machine-readable usage. */ }
        return { state: 'unknown' };
    }
    const output = `${stderr}\n${stdout}`.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
    if (!/\b(?:VALIDATION_REQUIRED|verification required|verify your account to continue)\b/i.test(output)) return { state: 'unknown' };
    for (const [candidate] of output.matchAll(/https:\/\/accounts\.google\.com\/v3\/signin\/continue\?[^\s"'<>\x1b]{1,4096}/gu)) {
        try {
            const url = new URL(candidate);
            const target = new URL(url.searchParams.get('continue') ?? '');
            if (url.origin === 'https://accounts.google.com' && url.pathname === '/v3/signin/continue' && !url.hash &&
                !url.username && !url.password && target.origin === 'https://developers.google.com' && !target.username && !target.password &&
                !['client_id','code','redirect_uri','response_type','state'].some(key => url.searchParams.has(key)))
                return { state: 'verification-required', accountVerificationUri: url.href };
        } catch { /* Keep the verification state if its companion URL is malformed. */ }
    }
    return { state: 'verification-required' };
}

export async function checkAntigravityUsage(connection: AdapterConnection, signal: AbortSignal): Promise<AntigravityUsageCheck> {
    return withAntigravityText({ ...connection, includedUsageOnly: true }, signal, async launch => {
        const result = await new Promise<AntigravityUsageCheck>(resolve => {
            const process = execFile(launch.command, launch.args, { cwd: launch.cwd, signal, encoding: 'utf8', maxBuffer: 128 * 1024, killSignal: 'SIGKILL' },
                (error, stdout, stderr) => resolve(antigravityUsageResult(!error, stdout, stderr)));
            process.stdin?.end();
        });
        signal.throwIfAborted();
        return result;
    }, 'usage');
}
