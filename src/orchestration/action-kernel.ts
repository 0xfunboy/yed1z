import type { ToolCall, ToolDefinition } from '../adapters/types.ts';
import { ActionValidationError, validateActionArguments } from '../action-validation.ts';
import { lookupArguments, lookupPathError } from '../read-lookup.ts';
import { infrastructureReads } from '../execution/infrastructure-policy.ts';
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
    /** Attested destination only. The coordinator and model may run on another OS. */
    editorPlatform?: 'win32' | 'linux' | 'darwin';
    editorDirectory?: string;
    transport: 'native-tools' | 'json-proposals' | 'native-callback' | 'approved-proposal' | 'coordinator';
}

export interface PreparedAction {
    call: ToolCall;
    arguments: Record<string, unknown>;
    effect?: 'write' | 'command';
    /** A local refusal to record in a read-only batch. Never dispatch it. */
    readPathError?: string;
    digest: string;
    /** Existing operation journals remain resumable across the kernel upgrade. */
    legacyDigest: string;
    provenance: ActionScope & { callId: string; tool: string; argumentDigest: string; registryDigest: string };
}

const independentReads = new Set<string>(['list_files','find_files','search_files','read_file','inspect_file','query_typescript',
    'read_turn_evidence',...infrastructureReads]);

// Only rewrite structured workspace selectors. In particular argv, executable,
// prompts, file contents and model/tool identifiers must remain byte-exact.
const editorSelectors = new Map([
    ['list_files','directory'], ['find_files','directory'], ['search_files','directory'], ['studio_file','directory'],
    ['create_directory','path'], ['write_file','path'], ['apply_patch','path'], ['read_file','path'], ['inspect_file','path'],
    ['query_typescript','path'], ['run_command','cwd'], ['generate_asset','savePath'], ['export_asset','path']
]);

function windowsArguments(tool:string, args:Record<string,unknown>, directory?:string) {
    const key=editorSelectors.get(tool);
    if (!key || typeof args[key]!=='string') return;
    const slash=(s:string)=>s.replaceAll('\\','/').replace(/^[a-z]:/u,d=>d.toUpperCase());
    const root=directory && slash(directory).replace(/\/$/u,'');
    function relative(value:string, folder:boolean):string | undefined {
        let path=slash(value);
        // Do not resolve "..", drive-relative paths, device paths or UNC. Even
        // inside a drive, only strip the exact, attested chat folder prefix.
        if (root && /^[A-Z]:\//u.test(root) && (path===root || path.startsWith(root+'/')))
            path=path.slice(root.length+1) || '.';
        if (path.startsWith('./')) path=path.slice(2) || '.';
        if (folder && path.endsWith('/')) path=path.slice(0,-1);
        if (folder && path==='.') return path;
        if (path.split('/').some(part=>!part || /[:<>?"|*\p{Cc}]|[. ]$/u.test(part) ||
            /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/iu.test(part))) return;
        return path;
    }
    const path=relative(args[key],key==='directory'||key==='cwd'||tool==='create_directory');
    const files=tool==='query_typescript' && Array.isArray(args.files) ? args.files.map(file=>relative(file,false)) : undefined;
    if (!path || files?.includes(undefined))
        return 'Percorso Windows non valido. Usa un percorso relativo alla cartella della chat, con "/" e senza "..".';
    args[key]=path;
    if (files) args.files=files;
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
    const {editorPlatform,editorDirectory,...identity}=scope;
    const ids = new Set(attempted);
    const registry = new Map(tools.map(tool => [tool.name, tool]));
    const registryDigest = sha256(canonical(tools));
    for (const call of calls) {
        if (typeof call.id !== 'string' || !call.id.trim() || call.id.length > 256 || ids.has(call.id))
            throw new AppError(422, 'TOOL_FORMAT', 'Identificativo chiamata mancante o ripetuto. Nessuna azione del gruppo è stata eseguita.');
        ids.add(call.id);
    }
    // Independent reads may still return verified results alongside a failed
    // lookup. When a batch may have side effects, reject it in its entirety.
    const independent = calls.every(call => independentReads.has(call.name));
    return calls.map(call => {
        const definition = registry.get(call.name);
        if (!definition) throw new AppError(422, 'ACTION_TOOL_UNAVAILABLE', 'Il modello ha richiesto uno strumento assente dal registro autorizzato.');
        let input: unknown;
        try { input = typeof call.arguments === 'string' ? JSON.parse(call.arguments) : call.arguments; }
        catch { throw new AppError(422, 'ACTION_ARGUMENTS_INVALID', 'Gli argomenti della chiamata devono essere un oggetto JSON valido.'); }
        const args = validateActionArguments(definition, independent ? lookupArguments(call.name, input) : input);
        const readPathError = lookupPathError(call.name,args) ??
            (editorPlatform==='win32' ? windowsArguments(call.name,args,editorDirectory) : undefined);
        if (readPathError && (!independent || scope.transport === 'native-callback'))
            throw new ActionValidationError('ACTION_ARGUMENTS_INVALID',call.name,[{path:'',keyword:'lookup',message:readPathError}]);
        const serialized = canonical(args);
        const effect = ['write_file', 'apply_patch', 'create_directory', 'export_asset', 'download_file'].includes(call.name) ? 'write'
            : call.name === 'run_command' || call.name === 'service_restart' ? 'command' : undefined;
        return {
            call: { ...call, arguments: serialized }, arguments: args, effect, ...(readPathError && {readPathError}),
            digest: sha256(canonical([scope.serverId ?? null, scope.targetId ?? null, scope.workspace ?? '.', call.name, args])),
            legacyDigest: sha256(JSON.stringify([scope.targetId, scope.workspace, call.name, args])),
            provenance: { ...identity, callId: call.id, tool: call.name, argumentDigest: sha256(serialized), registryDigest }
        };
    });
}
