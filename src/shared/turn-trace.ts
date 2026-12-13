/** Only populated from protocol fields explicitly marked as public summaries or commentary. */
export interface ProviderSummary {
    source: 'codex' | 'openai-responses';
    text: string;
    truncated: boolean;
}

export const summaryLimit = 12_000;
export function providerSummary(source: ProviderSummary['source'], text: string): ProviderSummary | undefined {
    // Summaries are display-only. Apply the same redaction to live and final snapshots.
    const visible = redactSensitiveText(text.slice(0, summaryLimit + 1)
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ''));
    if (!visible.trim()) return;
    return { source, text: visible.slice(0, summaryLimit), truncated: text.length > summaryLimit || visible.length > summaryLimit };
}
/** Each tool round can return its own provider-authored public summary. */
export function appendProviderSummary(previous: ProviderSummary | undefined, next: ProviderSummary): ProviderSummary {
    if (!previous || previous.source !== next.source) return next;
    if (previous.truncated || previous.text === next.text) return previous;
    const text = previous.text + '\n\n' + next.text;
    return { source: next.source, text: text.slice(0, summaryLimit), truncated: next.truncated || text.length > summaryLimit };
}

export interface TerminalReceipt {
    command: string;
    cwd?: string;
    output?: string;
    outputTruncated: boolean;
    exitCode?: number | null;
}

export function redactSensitiveText(value: string): string {
    return value.replace(/\bBearer\s+[^\s"']+/gi, 'Bearer [redacted]')
        .replace(/((?:api[_-]?key|access[_-]?token|password|secret|--token)\s*(?:[:=]\s*|\s+))(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi, '$1[redacted]')
        .replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/gi, '$1[redacted]@')
        .replace(/\b(?:sk-|ghp_|github_pat_)[a-zA-Z0-9_-]{12,}/g, '[redacted]');
}
export function terminalReceipt(command: string | string[], cwd: string | undefined, output: string | undefined, truncated: boolean, exitCode?: number | null): TerminalReceipt {
    // Render argv for inspection, preserving each argument boundary. The receipt is never executable.
    const display = Array.isArray(command) ? command.map(arg => /^[a-z0-9/:.,_=@%+-]+$/i.test(arg) ? arg : JSON.stringify(arg)).join(' ') : command;
    const clean = output === undefined ? undefined : redactSensitiveText(output);
    return {
        command: redactSensitiveText(display).slice(0, 2048) + (display.length > 2048 ? '…' : ''),
        cwd, output: clean?.slice(-4096), outputTruncated: truncated || (clean?.length ?? 0) > 4096, exitCode,
    };
}
