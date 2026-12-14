import type { ToolCall, ToolDefinition } from '../adapters/types.ts';
import { validateActionArguments } from '../action-validation.ts';
import { sha256 } from '../execution/workspace.ts';
import { AppError } from '../util.ts';

/** Coordinator-owned identity. None of these fields is accepted from a model. */
export interface ActionScope {
    runId: string;
    taskId: string;
    attemptId?: string;
    ownerId: string;
    routeId: string;
    providerId: string;
    accountId: string;
    serverId?: string;
    targetId?: string;
    workspace?: string;
    transport: 'native-tools' | 'json-proposals' | 'native-callback' | 'approved-proposal' | 'coordinator';
}

export interface PreparedAction {
    call: ToolCall;
    arguments: Record<string, unknown>;
    effect?: 'write' | 'command';
    digest: string;
    /** Existing operation journals remain resumable across the kernel upgrade. */
    legacyDigest: string;
    provenance: ActionScope & { callId: string; tool: string; argumentDigest: string; registryDigest: string };
}

/** Stable JSON is shared by approval/recovery identity and immutable receipts. */
function canonical(value: unknown): string {
    if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
    if (value && typeof value === 'object') return '{' + Object.keys(value).sort()
        .map(key => JSON.stringify(key) + ':' + canonical((value as Record<string, unknown>)[key])).join(',') + '}';
    return JSON.stringify(value);
}

/**
 * Prepare the complete batch before dispatching its first effect. Native tool
 * calls and the explicitly negotiated JSON bridge enter this same boundary.
 * The transport never grants authority or supplies an execution destination.
 */
export function prepareActionBatch(calls: ToolCall[], tools: ToolDefinition[], scope: ActionScope, attempted: ReadonlySet<string> = new Set()): PreparedAction[] {
    if (calls.length > 32) throw new AppError(422, 'TOOL_FORMAT', 'Il gruppo supera il limite di 32 chiamate. Nessuna azione è stata eseguita.');
    const ids = new Set(attempted);
    const registry = new Map(tools.map(tool => [tool.name, tool]));
    const registryDigest = sha256(canonical(tools));
    for (const call of calls) {
        if (typeof call.id !== 'string' || !call.id.trim() || call.id.length > 256 || ids.has(call.id))
            throw new AppError(422, 'TOOL_FORMAT', 'Identificativo chiamata mancante o ripetuto. Nessuna azione del gruppo è stata eseguita.');
        ids.add(call.id);
    }
    return calls.map(call => {
        const definition = registry.get(call.name);
        if (!definition) throw new AppError(422, 'ACTION_TOOL_UNAVAILABLE', 'Il modello ha richiesto uno strumento assente dal registro autorizzato.');
        let input: unknown;
        try { input = typeof call.arguments === 'string' ? JSON.parse(call.arguments) : call.arguments; }
        catch { throw new AppError(422, 'ACTION_ARGUMENTS_INVALID', 'Gli argomenti della chiamata devono essere un oggetto JSON valido.'); }
        const args = validateActionArguments(definition, input);
        const serialized = canonical(args);
        const effect = ['write_file', 'apply_patch', 'create_directory'].includes(call.name) ? 'write'
            : call.name === 'run_command' || call.name === 'service_restart' ? 'command' : undefined;
        return {
            call: { ...call, arguments: serialized }, arguments: args, effect,
            digest: sha256(canonical([scope.serverId ?? null, scope.targetId ?? null, scope.workspace ?? '.', call.name, args])),
            legacyDigest: sha256(JSON.stringify([scope.targetId, scope.workspace, call.name, args])),
            provenance: { ...scope, callId: call.id, tool: call.name, argumentDigest: sha256(serialized), registryDigest }
        };
    });
}
