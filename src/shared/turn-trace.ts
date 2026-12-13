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

// Chat also shows file excerpts and older receipts. Mask structured fields
// here so this presentation rule works across installed runner versions.
export function visibleToolText(text: string) {
    return redactSensitiveText(text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, '')
        .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[redacted]')
        .replace(/((?:api[_-]?key|token|password|secret)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi, '$1[redacted]'));
}

export function toolExcerpt(text: string, partial = false, limit = 2048) {
    const clean = visibleToolText(text);
    return { output: clean.slice(0, limit), outputTruncated: partial || clean.length > limit };
}

/** Display only the observed paths or matches. Older receipts may keep a
 * serialized workspace envelope in output instead of the structured field. */
export function workspaceToolExcerpt(name: string, output: string, observation?: unknown, limit = 2048) {
    if (!observation && ['list_files','find_files','query_typescript'].includes(name) && output.trimStart().startsWith('{')) {
        try { observation = JSON.parse(output); }
        catch { return; }
    }
    const data = observation as {
        entries?: {path: string; kind: string}[]; files?: string[];
        complete?: boolean; truncated?: boolean; nextCursor?: string; omitted?: number;
        completeLines?: boolean; firstLine?: number; lastLine?: number; totalLines?: number;
        matches?: {path?: string; line?: number; column?: number; name?: string; message?: string}[];
    } | undefined;
    const partial = !!(data?.truncated || data?.nextCursor || data?.omitted || data?.complete === false);
    if (name === 'list_files' || name === 'find_files') {
        const paths = Array.isArray(data?.entries)
            ? data.entries.flatMap(entry => typeof entry?.path === 'string' ? [entry.path + (entry.kind === 'directory' ? '/' : '')] : [])
            : data?.files;
        if (!Array.isArray(paths)) {
            if (output.trimStart().startsWith('{')) return;
            return toolExcerpt(output.replace(/\nNext page cursor: [^\n]+$/u, ''), partial || output.includes('\nNext page cursor: '), limit);
        }
        const lines = paths.filter(path => typeof path === 'string').map(path =>
            /[\p{Cc}\p{Cf}]/u.test(path) ? JSON.stringify(path) : path);
        return toolExcerpt(lines.join('\n'), partial, limit);
    }
    if (name === 'query_typescript') {
        if (!Array.isArray(data?.matches)) return;
        return toolExcerpt(data.matches.flatMap(item => typeof item?.path === 'string'
            ? [item.path + ':' + item.line + ':' + item.column + ' ' + (item.name ?? item.message ?? '')] : []).join('\n'), partial, limit);
    }
    const partialRead = name === 'read_file' && (data?.completeLines === false ||
        (data?.firstLine ?? 1) > 1 || data?.lastLine !== data?.totalLines);
    return toolExcerpt(output, partial || partialRead, limit);
}
