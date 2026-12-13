import type { ChatMessageAction } from '../contracts.ts';
import type { ExecutionResult } from '../execution/types.ts';
import { terminalReceipt, toolExcerpt, visibleToolText, workspaceToolExcerpt } from '../shared/turn-trace.ts';

const parameters: Record<string, string[]> = {
    list_files: ['directory'],
    find_files: ['query', 'directory'],
    search_files: ['query', 'directory'],
    read_file: ['path', 'startLine', 'endLine'],
    query_typescript: ['path', 'mode', 'line', 'column'],
    create_directory: ['path'],
    write_file: ['path'],
    apply_patch: ['path'],
    run_command: ['recipeId', 'executable', 'cwd', 'timeoutMs'],
};

/** Only validated scalar selectors. Omit write bodies, patches, cursor tokens and process
 * arguments. The runner reports the executed argv separately in its terminal receipt. */
export function workspaceInvocation(name: string, args: Record<string, unknown>): string | undefined {
    if (!Object.hasOwn(parameters, name)) return;
    const displayed: string[] = [];
    for (const key of parameters[name]!) {
        const value = args[key];
        if (typeof value === 'string') displayed.push(key + '=' + JSON.stringify(visibleToolText(value)));
        else if (typeof value === 'number') displayed.push(key + '=' + value);
    }
    if (displayed.length < Object.keys(args).length) displayed.push('…');
    const text = name + '(' + displayed.join(', ') + ')';
    return text.length > 1024 ? text.slice(0, 1023) + '…' : text;
}

/** Use the post-authorization projection, never the serialized runner envelope.
 * Keep the original result intact for evidence and the model's tool response. */
export function workspaceActionResult(name: string, result: ExecutionResult): Partial<ChatMessageAction> {
    const terminal = result.evidence.find(entry => entry.terminal)?.terminal;
    if (name === 'run_command' && terminal) {
        return {terminal: terminalReceipt(visibleToolText(terminal.command),
            terminal.cwd && visibleToolText(terminal.cwd), visibleToolText(terminal.output ?? result.output),
            terminal.outputTruncated, terminal.exitCode === undefined ? result.exitCode : terminal.exitCode)};
    }
    if (!result.ok) return toolExcerpt(result.output);
    return workspaceToolExcerpt(name, result.output, result.data) ?? {};
}
