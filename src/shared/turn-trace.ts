/** Only populated from protocol fields explicitly marked as public summaries or commentary. */
export interface ProviderSummary {
    /** New adapters can normalize an explicitly public channel to provider-public.
     * The two original sources remain readable in existing conversations. */
    source: 'provider-public' | 'codex' | 'openai-responses';
    text: string;
    truncated: boolean;
}

export const summaryLimit = 12_000;
export function isPublicSummary(value?: ProviderSummary): value is ProviderSummary {
    return !!value && (value.source === 'provider-public' || value.source === 'codex' || value.source === 'openai-responses') &&
        typeof value.text === 'string' && !!value.text.trim() && !/<\/?(?:think|thinking|reasoning|analysis)\b/iu.test(value.text);
}
export function providerSummary(source: ProviderSummary['source'], text: string): ProviderSummary | undefined {
    // Summaries are display-only. Apply the same redaction to live and final snapshots.
    const visible = visibleToolText(text.slice(0, summaryLimit + 1));
    const value = { source, text: visible.slice(0, summaryLimit), truncated: text.length > summaryLimit || visible.length > summaryLimit };
    return isPublicSummary(value) ? value : undefined;
}
/** Each tool round can return its own provider-authored public summary. */
export function appendProviderSummary(previous: ProviderSummary | undefined, next: ProviderSummary): ProviderSummary {
    // Keep a separate budget for the whole turn. A long first response must
    // not prevent a later tool round from publishing its own update.
    const turnSummaryLimit = 8 * summaryLimit;
    if (!isPublicSummary(previous)) return next;
    if (previous.text.length >= turnSummaryLimit) return previous.truncated ? previous : {...previous,truncated:true};
    if (previous.text === next.text || previous.text.endsWith('\n\n' + next.text)) return previous;
    const text = previous.text + '\n\n' + next.text;
    return { source: previous.source === next.source ? next.source : 'provider-public', text: text.slice(0, turnSummaryLimit),
        truncated: previous.truncated || next.truncated || text.length > turnSummaryLimit };
}

export interface TerminalReceipt {
    command: string;
    dependencyLinks?: {readOnly:number;masked:number};
    interruption?: 'timeout' | 'cancelled';
    nativeStopConfirmed?: boolean;
    sandboxStopConfirmed?: boolean;
    cwd?: string;
    output?: string;
    outputTruncated: boolean;
    exitCode?: number | null;
}

/** Trust only bounded counts from a runner. Never expose a list of aliases
 * or paths outside the authorized workspace through this diagnostic. */
export function dependencyLinkCounts(receipt?:TerminalReceipt) {
    const links=receipt?.dependencyLinks;
    if (!links || !Number.isSafeInteger(links.readOnly) || !Number.isSafeInteger(links.masked) ||
        links.readOnly<0 || links.masked<0 || links.readOnly+links.masked>100000) return;
    return {readOnly:links.readOnly,masked:links.masked};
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

export const publicUpdateLimit = 2048;
/** Validate public assistant notes without requesting or repeating an
 * operation. Private reasoning and provider metadata are never inputs. */
export function publicActionUpdate(value: unknown): string | undefined {
    if (typeof value !== 'string' || value.length > publicUpdateLimit) return;
    // Keep simple inline names, paths, flags and empty function signatures
    // as plain text. Reject other code spans and fenced blocks. Run the same
    // checks after normalization, including credentials split by backticks.
    const text = value.replace(/\r\n/g, '\n').trim()
        .replace(/\x60([\p{L}\p{N}_-][\p{L}\p{N}_./-]{0,255}(?:\(\))?)\x60/gu, '$1');
    // Validate the entire note before splitting it for display. A credential
    // may span two lines. No HTML, commands or markdown are interpreted here.
    if (!text || visibleToolText(text) !== text || /https?:\/\/|\[redacted\]/iu.test(text)) return;
    const lines = text.split(/\n+/u).map(line => line.trim()).filter(Boolean);
    if (lines.length > 8 || lines.some(line => /[\p{Cc}\p{Cf}<>{}\x60]|^#{1,6}\s|^~~~/u.test(line))) return;
    return lines.join('\n');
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

const workspaceParameters: Record<string, string[]> = {
    system_info: [], disk_usage: [], process_list: [], network_status: [], container_status: [],
    service_status: ['resource'], service_logs: ['resource'], service_restart: ['resource'],
    rpc_health: ['resource'], infra_read_file: ['resource'],
    // Keep team message bodies and task instructions in the authorized receipt.
    delegate_task: [], inspect_task: [], send_task_message: [], read_task_messages: [], cancel_task: [],
    search_web: ['query'],
    generate_asset: ['type','modelId','savePath','seed','width','height'],
    list_models: ['offset','tool'],
    studio_assets: ['offset'],
    studio_manifest: ['recipe'],
    export_asset: ['jobId','outputIndex','path'],
    ask_model: ['modelId','source','reasoning','responseFormat'], ask_models: ['responseFormat'], consult_agents: [],
    embed: ['modelId','source'], get_task: ['taskId','waitMs'],
    open_web_source: ['source','url','query','startLine','render'],
    list_files: ['destination', 'directory'],
    model_inventory: ['server', 'mode', 'path', 'sha256'],
    inspect_file: ['destination', 'path', 'sha256'],
    find_files: ['query', 'directory'],
    search_files: ['query', 'directory'],
    read_file: ['path', 'startLine', 'endLine'],
    query_typescript: ['path', 'mode', 'line', 'column'],
    create_directory: ['destination','path'],
    write_file: ['path'],
    download_file: ['destination','path'],
    apply_patch: ['path'],
    run_command: ['recipeId', 'executable', 'cwd', 'timeoutMs'],
    'browse-directory': ['path'],
    'inspect-terminal': ['inspection'],
    'trash-workbench-entry': ['path'],
};

/** Only validated scalar selectors. Omit write bodies, patches, cursor tokens and process
 * arguments. The runner reports the executed argv separately in its terminal receipt. */
export function workspaceInvocation(name: string, args: Record<string, unknown>, partial = false): string | undefined {
    if (!Object.hasOwn(workspaceParameters, name)) return;
    // The current list/find/search registry resolves omitted selectors at the
    // root of the conversation's workspace. Never infer defaults for old calls.
    if (!partial && workspaceParameters[name]!.includes('directory') && args.directory === undefined)
        args = {...args, directory:'.'};
    const displayed: string[] = [];
    for (const key of workspaceParameters[name]!) {
        const value = args[key];
        if (typeof value === 'string') displayed.push(key + '=' + JSON.stringify(visibleToolText(value)));
        else if (typeof value === 'number') displayed.push(key + '=' + value);
    }
    if (partial || displayed.length < Object.keys(args).length) displayed.push('…');
    const text = name + '(' + displayed.join(', ') + ')';
    return text.length > 1024 ? text.slice(0, 1023) + '…' : text;
}

/** Legacy labels recorded one subject, while server observations may retain a
 * normalized directory and query. Neither is the complete original input.
 * The caller must match the receipt to the action and its run/task first. */
export function historicalWorkspaceInvocation(title: string, proof?: Pick<import('../contracts.ts').Evidence,'title'|'details'|'output'>): string | undefined {
    const separator = title.indexOf(' · ');
    const tool = (separator < 0 ? title : title.slice(0, separator)).replace(/^yed1z_/, '');
    const subject = separator < 0 ? undefined : title.slice(separator + 3);
    const details = proof?.title === tool ? proof.details : undefined;
    if (details?.actionRejected) return;
    const args: Record<string, unknown> = {};
    switch (tool) {
        case 'list_files':
        case 'find_files': {
            let observation = details?.workspaceObservation;
            if (!observation && proof?.title === tool && proof.output?.trimStart().startsWith('{')) {
                try { observation = JSON.parse(proof.output); }
                catch { /* Older receipts can end in a truncated entry. */ }
            }
            const page = observation as {kind?: unknown; directory?: unknown; query?: unknown} | undefined;
            if (page?.kind === tool) {
                if (typeof page.directory === 'string') args.directory = page.directory;
                if (tool === 'find_files' && typeof page.query === 'string') args.query = page.query;
            }
            if (subject) args[tool === 'list_files' ? 'directory' : 'query'] ??= subject;
            break;
        }
        case 'search_web':
        case 'search_files':
            if (subject) args.query = subject;
            break;
        case 'read_file':
        case 'download_file':
        case 'write_file':
        case 'apply_patch':
        case 'create_directory':
        case 'query_typescript': {
            // Observed first/last lines are not the requested start/end selectors.
            const read = details?.sourceRead as {path?: unknown} | undefined;
            const path = read?.path ?? details?.requestedPath ?? details?.path ?? subject;
            if (typeof path === 'string') args.path = path;
            break;
        }
        default: return;
    }
    return workspaceInvocation(tool, args, true);
}
