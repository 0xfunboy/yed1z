import type { ChatMessageAction } from '../contracts.ts';
import type { CommandRecipe, ExecutionResult } from '../execution/types.ts';
import { dependencyLinkCounts, terminalReceipt, toolExcerpt, visibleToolText, workspaceToolExcerpt } from '../shared/turn-trace.ts';

/** A proposal has no output, status or exit code. Keep argument boundaries and
 * redact complete option values before quoting, including values with spaces. */
export function proposedCommand(args: Record<string, unknown>, recipes: CommandRecipe[]): ChatMessageAction['proposedCommand'] {
    const recipe = recipes.find(item => item.id === args.recipeId);
    const argv = recipe?.argv ?? (typeof args.executable === 'string' && Array.isArray(args.args)
        && args.args.every(arg => typeof arg === 'string') ? [args.executable, ...args.args] : undefined);
    if (!argv?.length) return;
    const sensitive = /^--?(?:api[_-]?key|(?:access[_-]?)?token|password|secret|authorization|cookie|user|header)$/i;
    const safe = argv.map((arg, index) => {
        if (index && sensitive.test(argv[index-1]!)) return '[redacted]';
        const equals = arg.indexOf('=');
        if (equals > 0 && sensitive.test(arg.slice(0,equals))) return arg.slice(0,equals+1) + '[redacted]';
        return visibleToolText(arg);
    });
    const cwd = recipe?.cwd ?? (typeof args.cwd === 'string' ? args.cwd : '.');
    return {command: visibleToolText(terminalReceipt(safe, undefined, undefined, false).command),
        cwd: visibleToolText(cwd).slice(0,1024)};
}

/** Count authorized results before shortening their display preview. Never parse
 * stdout, paths or model text to infer a successful change or complete coverage. */
export function workspaceObservation(name: string, result: ExecutionResult): ChatMessageAction['observation'] {
    if (!result.ok || !result.data || typeof result.data !== 'object') return;
    const data = result.data as Record<string, unknown>;
    const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
    const partial = !!(data.truncated || data.nextCursor || data.omitted || data.complete === false);
    if (name === 'list_files' || name === 'find_files') {
        const page = data.entries ?? data.files;
        if (Array.isArray(page)) return {entries:page.length,partial};
    }
    if (name === 'search_files' || name === 'query_typescript') {
        const matches = Array.isArray(data.matches) ? data.matches.length : data.matches;
        if (count(matches)) return {matches,partial};
    }
    if (name === 'read_file') {
        const {firstLine,lastLine,totalLines} = data;
        if (count(firstLine) && firstLine > 0 && count(lastLine) && firstLine <= lastLine &&
            count(totalLines) && totalLines >= lastLine && data.completeLines === true)
            return {firstLine,lastLine,totalLines};
    }
    if (name === 'download_file' && count(data.bytes) && typeof data.sha256==='string' && /^[a-f0-9]{64}$/i.test(data.sha256)) {
        const bytes={fileBytes:data.bytes,...data.verified===true && {checksumVerified:true as const}};
        if (data.present===true && data.verified===true && data.beforeSha256===data.sha256) return {...bytes,fileChange:'unchanged'};
        if (result.changedFiles?.length===1 && data.beforeSha256===null) return {...bytes,fileChange:'created'};
    }
    if (name === 'create_directory' && typeof data.created === 'boolean') return {directoryCreated:data.created};
    if ((name === 'write_file' || name === 'apply_patch' || name === 'download_file') && result.changedFiles?.length === 1 &&
        typeof data.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(data.sha256) &&
        (data.beforeSha256 === null || typeof data.beforeSha256 === 'string' && /^[a-f0-9]{64}$/i.test(data.beforeSha256))) {
        return {fileChange:data.beforeSha256 === null ? 'created' : data.beforeSha256 === data.sha256 ? 'unchanged' : 'modified'};
    }
}

/** Use the post-authorization projection, never the serialized runner envelope.
 * Keep the original result intact for evidence and the model's tool response. */
export function workspaceActionResult(name: string, result: ExecutionResult): Partial<ChatMessageAction> {
    const observed = result.evidence.find(entry => entry.terminal);
    if (name === 'run_command' && observed?.terminal) {
        const terminal = observed.terminal;
        const receipt = terminalReceipt(visibleToolText(terminal.command),
            terminal.cwd && visibleToolText(terminal.cwd), visibleToolText(terminal.output ?? result.output),
            terminal.outputTruncated, terminal.exitCode === undefined ? result.exitCode : terminal.exitCode);
        const links=dependencyLinkCounts(terminal);
        if (links) receipt.dependencyLinks=links;
        if (observed.timedOut || observed.cancelled) {
            receipt.outputTruncated = true;
            receipt.interruption = observed.timedOut ? 'timeout' : 'cancelled';
        }
        return {terminal:receipt};
    }
    if (!result.ok) return toolExcerpt(result.output);
    if (result.evidence[0]?.infrastructure && result.data && typeof result.data==='object') {
        const data=result.data as {text?:unknown;truncated?:unknown};
        const rendered=name==='infra_read_file' && typeof data.text==='string' ? data.text : JSON.stringify(data,null,2);
        return toolExcerpt(rendered,data.truncated===true);
    }
    return workspaceToolExcerpt(name, result.output, result.data) ?? {};
}
