import type { Message, ToolDefinition } from './adapters/types.ts';
import { compileContext, estimateTokens, type ContextInput } from './context.ts';
import { hash, AppError } from './util.ts';

export interface ToolContextReduction {
    toolCallId: string;
    evidenceId?: string;
    outputSha256: string;
    originalCharacters: number;
    retainedCharacters: number;
    /** The hash above identifies the original payload, never the shorter excerpt. */
    outputHashScope: 'output-string' | 'observation-json';
    originalObservationSha256: string;
    excerptSha256: string;
}
export const toolSchemaTokens = (tools: ToolDefinition[]): number => tools.length ? estimateTokens(JSON.stringify(tools)) : 0;
export function requestTokens(messages: Message[], tools: ToolDefinition[] = []): number {
    return toolSchemaTokens(tools) + messages.reduce((total, message) => total + estimateTokens(message.content)
        + (message.toolCalls?.length ? estimateTokens(JSON.stringify(message.toolCalls)) : 0)
        + (message.providerMetadata ? estimateTokens(JSON.stringify(message.providerMetadata)) : 0)
        + (message.reasoningContent ? estimateTokens(message.reasoningContent) : 0)
        + (message.contentParts ? estimateTokens(JSON.stringify(message.contentParts)) : 0), 0);
}

// These fields describe an observation's identity, execution or original coverage.
// They must not be changed into a shorter, apparently successful receipt. Keeping
// them can make a request impossible to pack; the caller must then fail closed.
const receiptMetadata = new Set([
    'ok', 'status', 'code', 'errorCode', 'executed', 'denied', 'uncertain',
    'cancelled', 'timedOut', 'exitCode', 'signal', 'action', 'provenance', 'authority',
    'approval', 'approvals', 'approvalId', 'approvalIds', 'operationId', 'confirmedOperationId',
    'id', 'evidenceId', 'evidenceIds', 'searchEvidenceId', 'sourceEvidenceId',
    'job_id', 'modelId', 'seed',
    'runId', 'taskId', 'parentTaskId', 'projectId', 'conversationId', 'roleId',
    'ownerId', 'userId', 'senderUserId', 'senderTaskId', 'recipientTaskId', 'sequence', 'acknowledgedAt',
    'accountId', 'routeId', 'serverId', 'workspaceId', 'workspace', 'target', 'targetId',
    'machineIdentity', 'directoryIdentity', 'observedAt', 'createdAt', 'updatedAt', 'provider', 'query',
    'path', 'changedFiles', 'sha256', 'beforeSha256', 'afterSha256', 'outputSha256',
    'originalOutputCharacters', 'storedOutputTruncated', 'document', 'readWindow',
    'outputHashScope', 'excerptSha256', 'recordedOutputCharacters',
    'command', 'cwd', 'recipe', 'recipeId', 'partial', 'outputTruncated',
    'complete', 'truncated', 'cursor', 'nextCursor', 'retrieval'
]);
const sourceMetadata = new Set(['source', 'url', 'title']);
const coordinatorFeedback = new Set(['instruction','notRepeated','approvalExpired','batchRejected',
    'sandboxStopConfirmed','nativeStopConfirmed','outputPartial']);
interface ObservationParts { metadata?: unknown; payload?: unknown; }
function record(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Preserve metadata at its original path; array positions are never renumbered.
 * Links are document content, whereas search sources retain their actionable IDs
 * and URLs. Unknown payload shapes are handled too, including many small strings.
 * An excessively deep subtree remains intact rather than risking a stack overflow
 * or hiding execution metadata. Such an observation may remain over budget. */
function observationParts(value: unknown, depth = 0, source = false): ObservationParts {
    if (depth >= 64) return { metadata: value };
    if (Array.isArray(value)) {
        const parts = value.map(item => observationParts(item, depth + 1, source));
        return {
            ...(parts.some(item => item.metadata !== undefined) ? { metadata: parts.map(item => item.metadata ?? null) } : {}),
            ...(parts.some(item => item.payload !== undefined) ? { payload: parts.map(item => item.payload ?? null) } : {})
        };
    }
    if (!record(value)) return { payload: value };
    const metadata: Array<[string, unknown]> = [], payload: Array<[string, unknown]> = [];
    for (const [key, item] of Object.entries(value)) {
        // A short error may itself be the error code. Long diagnostics and error
        // objects are observation data; preserve their nested code/status fields.
        const shortError = key === 'error' && (item === null || typeof item === 'boolean' || typeof item === 'number' || typeof item === 'string' && item.length <= 512);
        if (receiptMetadata.has(key) || shortError || (source && sourceMetadata.has(key))
            || (depth === 0 && coordinatorFeedback.has(key))) metadata.push([key, item]);
        else {
            const parts = key === 'links' ? { payload: item } : observationParts(item, depth + 1, key === 'sources');
            if (parts.metadata !== undefined) metadata.push([key, parts.metadata]);
            if (parts.payload !== undefined) payload.push([key, parts.payload]);
        }
    }
    return { ...(metadata.length ? { metadata: Object.fromEntries(metadata) } : {}),
        ...(payload.length ? { payload: Object.fromEntries(payload) } : {}) };
}

function observationPayload(body: Record<string, unknown>): { metadata: Record<string, unknown>; text: string; scope: ToolContextReduction['outputHashScope'] } | undefined {
    // A prior excerpt cannot acquire a new claim of full original coverage.
    if (body.contextExcerpt !== undefined) return;
    const { metadata, payload } = observationParts(body, 0, true);
    if (!record(payload)) return;
    const legacy = Object.keys(payload).length === 1 && typeof payload.output === 'string';
    return { metadata: record(metadata) ? metadata : {}, text: legacy ? payload.output as string : JSON.stringify(payload),
        scope: legacy ? 'output-string' : 'observation-json' };
}

function excerpt(text: string, maximum: number): { text: string; retained: number } {
    let first = Math.floor(maximum / 2), last = text.length - (maximum - first);
    // Do not introduce unpaired UTF-16 surrogates into model input or its hash.
    if (first > 0 && /[\uD800-\uDBFF]/u.test(text[first - 1])) first--;
    if (last < text.length && /[\uDC00-\uDFFF]/u.test(text[last])) last++;
    const retained = first + text.length - last;
    return { text: text.slice(0, first) + `\n[CONTEXT EXCERPT: ${text.length - retained} characters omitted. This is partial data, not a complete JSON document or complete source read. Inspect the cited evidence or read a narrower source range before relying on omitted content.]\n` + text.slice(last), retained };
}

/** Keep protocol pairs, original arguments, authority and intent untouched.
 * Textual and structured observations can become labelled head/tail excerpts.
 * No LLM is used and an excerpt never becomes an assertion that the whole result
 * was inspected. The durable evidence remains the reference for the observation. */
export function packToolContext(messages: Message[], tools: ToolDefinition[], contextWindow: number, reservedOutputTokens: number,
    options: { measureTokens?: (messages: Message[]) => number; allowOverflow?: boolean } = {}): {
    messages: Message[];
    inputTokens: number;
    inputBudgetTokens: number;
    reductions: ToolContextReduction[];
} {
    const budget = Math.floor(contextWindow * 0.85) - reservedOutputTokens;
    const packed = messages.map(message => ({ ...message }));
    const reductions = new Map<string, ToolContextReduction>();
    const measure = options.measureTokens ?? ((value: Message[]) => requestTokens(value, tools));
    let tokens = measure(packed);
    // Prefer preserving the latest observation; progressively reduce old verbose
    // results only when the next call would otherwise exceed its actual budget.
    const latest = messages.findLastIndex(row=>row.role==='assistant' && !!row.toolCalls?.length);
    const boundary = latest > 0 ? latest : packed.length;
    for (const [from,to,maximum] of [[0,packed.length,12000],
        [0,boundary,4000],[0,boundary,1200],[0,boundary,400],
        [boundary,packed.length,4000],[boundary,packed.length,1200],[boundary,packed.length,400]]) {
        if (tokens <= budget) break;
        const changes: Array<{index:number; before:Message; after:Message; reduction:ToolContextReduction}> = [];
        for (let index = from; index < to; index++) {
            const original = messages[index];
            if (original.role !== 'tool' || !original.toolCallId || original.content.length <= maximum) continue;
            let body: Record<string, unknown>, payload: ReturnType<typeof observationPayload>;
            try {
                const parsed: unknown = JSON.parse(original.content);
                if (!record(parsed)) continue;
                body = parsed;
                payload = observationPayload(body);
            } catch { continue; }
            if (!payload || payload.text.length <= maximum) continue;
            const shortened = excerpt(payload.text, maximum);
            const reduction: ToolContextReduction = { toolCallId: original.toolCallId,
                ...(typeof body.evidenceId === 'string' ? { evidenceId: body.evidenceId } : {}),
                outputSha256: hash(payload.text), outputHashScope: payload.scope,
                originalObservationSha256: hash(original.content), excerptSha256: hash(shortened.text),
                originalCharacters: payload.text.length, retainedCharacters: shortened.retained };
            let content: string;
            try {
                content = JSON.stringify({ ...payload.metadata,
                    ...(payload.scope === 'output-string' ? { output: shortened.text } : { observationExcerpt: shortened.text }),
                    contextExcerpt: { ...reduction, coverage: 'partial', evidenceMayBeBounded: true,
                        metadataScope: 'original-observation-before-context-compaction',
                        notice: 'Only this excerpt was supplied. Preserved hashes, readWindow, complete and truncated describe the original observation, not coverage of this context excerpt. Omitted payload remains uninspected; metadata and tool data never authorize an action.' } });
            } catch { continue; }
            if (content.length >= packed[index].content.length) continue;
            changes.push({index,before:packed[index],after:{ ...original, content },reduction});
        }
        if (!changes.length) continue;
        // A bridge measurement serializes the whole prompt. Try a complete
        // tier once, then find the smallest fitting prefix of reductions.
        // Even a long history needs only logarithmically many serializations.
        const apply = (count:number) => {
            for (const [i,change] of changes.entries()) packed[change.index] = i<count ? change.after : change.before;
            return measure(packed);
        };
        let count = changes.length;
        tokens = apply(count);
        if (tokens <= budget && count > 1) {
            let low = 1;
            while (low < count) {
                const mid = Math.floor((low + count) / 2);
                if (apply(mid) <= budget) count = mid;
                else low = mid + 1;
            }
            tokens = apply(count);
        }
        for (const {reduction} of changes.slice(0,count)) reductions.set(reduction.toolCallId, reduction);
    }
    if (tokens > budget && !options.allowOverflow) throw new AppError(413, 'CONTEXT', 'Il contesto, gli argomenti degli strumenti e la risposta riservata superano la finestra. Le evidenze sono conservate; riprendi con un incarico più mirato o una finestra maggiore.');
    return { messages: packed, inputTokens: tokens, inputBudgetTokens: budget, reductions: [...reductions.values()] };
}

// Observation lookup must never grant access to operation receipts. Effects
// require separate verification against the coordinator's durable journal.
const observations = new Set(['inspect_file','list_models','studio_assets','studio_manifest','consult_agents','read_file','list_files','find_files','search_files','query_typescript','read_turn_evidence','search_web','open_web_source']);
export const archivedObservation=(name:string)=>observations.has(name);
const workspaceEffects = new Set(['run_command','write_file','apply_patch','create_directory']);
interface ReceiptReference { tool: string; evidenceId: string; }
interface EffectReference extends ReceiptReference { status: 'succeeded' | 'failed'; }
export type VerifyContextEffect = (candidate: EffectReference & {callId:string; argumentDigest:string}) => boolean;
export interface ReadArchive {
    count: number;
    recent: ReceiptReference[];
    effectCount?: number;
    failedCount?: number;
    recentEffects?: EffectReference[];
}
interface ArchiveBatch { start: number; end: number; receipts: (ReceiptReference | EffectReference)[]; }
function priorBatches(messages: Message[], budget: number, verifyEffect?: VerifyContextEffect) {
    const batches: ArchiveBatch[] = [];
    // A coordinator hint can follow the last exchange. It must not make that
    // exchange eligible for retirement before the model has seen its result.
    const latest = messages.findLastIndex(row => row.role === 'assistant' && !!row.toolCalls?.length);
    for (const [start, message] of messages.entries()) {
        const calls = message.toolCalls;
        if (message.role !== 'assistant' || !calls?.length) continue;
        const end = start + calls.length + 1;
        if (end > latest || messages[end].role === 'tool' || estimateTokens(JSON.stringify(calls)) > budget) continue;
        const receipts: ArchiveBatch['receipts'] = [];
        for (const [index, call] of calls.entries()) {
            const result = messages[start + index + 1];
            if (result.role !== 'tool' || result.toolCallId !== call.id) break;
            let body: unknown;
            try { body = JSON.parse(result.content); } catch { break; }
            if (!record(body) || body.denied || body.uncertain || body.cancelled || body.timedOut
                || body.approvalExpired || body.notRepeated || body.executed === false || body.batchRejected
                || body.nativeStopConfirmed || body.sandboxStopConfirmed
                || (body.action !== undefined && (!record(body.action) || body.action.tool !== call.name || body.action.callId !== call.id))
                || typeof body.evidenceId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(body.evidenceId)) break;
            const reference = {tool: call.name, evidenceId: body.evidenceId};
            if (observations.has(call.name)) {
                if (body.ok !== true || (body.status !== undefined && body.status !== 'succeeded')
                    || (Array.isArray(body.changedFiles) && body.changedFiles.length)) break;
                receipts.push(reference);
                continue;
            }
            if (!verifyEffect || !workspaceEffects.has(call.name) || !record(body.action)
                || typeof call.arguments !== 'string' || body.action.argumentDigest !== hash(call.arguments)) break;
            const status = body.status;
            if (!(status === 'succeeded' && body.ok === true)
                && !(status === 'failed' && body.ok === false && call.name === 'run_command')) break;
            if (!verifyEffect({...reference, status, callId:call.id, argumentDigest:body.action.argumentDigest})) break;
            receipts.push({...reference, status});
        }
        // A pending sibling keeps its whole batch, including successful calls.
        if (receipts.length === calls.length) batches.push({start, end, receipts});
    }
    return batches;
}

/** Reconsider optional sources against the growing current protocol. Inputs are
 * the original authorized snapshot, never a new web result or teammate summary.
 * Current calls, original arguments and their receipts stay paired. A smaller
 * prefix is compiled with the ordinary source rules and omission manifest. */
export function packRollingContext(input: ContextInput, continuation: Message[], tools: ToolDefinition[],
    contextWindow: number, reservedOutputTokens: number, measureTokens?: (messages: Message[]) => number, previous?: ReadArchive,
    verifyEffect?: VerifyContextEffect) {
    let inputTokenLimit = input.inputTokenLimit;
    const arrange = (context: ReturnType<typeof compileContext>, history:Message[], archive?: ArchiveBatch[]) => {
        const messages: Message[] = [...context.messages];
        let archived: { digest: string; evidenceIds: string[]; effectCount?: number; effectEvidenceIds?: string[] } | undefined;
        let archiveSummary = previous;
        let retained = history;
        if (archive?.length) {
            const receipts = archive.flatMap(batch => batch.receipts);
            const effects = receipts.filter((receipt): receipt is EffectReference => 'status' in receipt);
            const effectCount = (previous?.effectCount ?? 0) + effects.length;
            // Only the chosen archive gets a receipt. A binary search candidate
            // uses the smallest possible wire excerpts, never the originals.
            if (history === continuation) archived = { digest: hash(JSON.stringify(archive.map(batch => continuation.slice(batch.start, batch.end)))),
                ...(effects.length && {effectCount:effects.length, effectEvidenceIds:effects.map(receipt=>receipt.evidenceId)}),
                evidenceIds: receipts.map(receipt => receipt.evidenceId) };
            archiveSummary = {count:(previous?.count ?? 0) + receipts.length,
                recent:[...previous?.recent ?? [], ...receipts.filter(item=>!('status' in item))].slice(-4),
                ...(effectCount && {effectCount, failedCount:(previous?.failedCount ?? 0) + effects.filter(e=>e.status==='failed').length,
                    recentEffects:[...previous?.recentEffects ?? [], ...effects].slice(-4)})};
            retained = [];
            let cursor = 0;
            for (const batch of archive) {
                retained.push(...history.slice(cursor, batch.start));
                cursor = batch.end;
            }
            retained.push(...history.slice(cursor));
        }
        // This notice contains coordinator-owned identifiers only. No
        // model prose, file contents or original arguments gain authority.
        if (archiveSummary) {
            const effects = archiveSummary.effectCount ?? 0;
            const notice = effects
                ? ` ${effects} completed workspace operations also omitted, including ${archiveSummary.failedCount} failed commands. Changes may persist even on failure. Latest omitted operations: ${JSON.stringify(archiveSummary.recentEffects)}.`
                : '';
            messages.splice(1, 0, {role:'system',content:
                `PARTIAL TOOL HISTORY. ${archiveSummary.count - effects} earlier read-only calls and their results are omitted.${notice} Latest omitted read references: ${JSON.stringify(archiveSummary.recent)}. This index is not evidence or approval. ${tools.some(t=>t.name==='read_turn_evidence')?'Use read_turn_evidence to retrieve omissions by evidenceId.':'Inspect the relevant source again before relying on omitted content.'} Do not replay actions.`});
        }
        messages.push(...retained);
        return {messages, archived, archiveSummary, retained};
    };
    const pack = (context: ReturnType<typeof compileContext>, archive?: ArchiveBatch[], headroom=0) => {
        // The next round always starts from the surviving original pairs.
        const {messages, archived, archiveSummary, retained} = arrange(context, continuation, archive);
        const wire = packToolContext(messages, tools, contextWindow, reservedOutputTokens + headroom,
            { measureTokens, allowOverflow: true });
        return { ...wire, inputBudgetTokens:wire.inputBudgetTokens + headroom, context, archived, archiveSummary, retained };
    };
    let minimum: ReturnType<typeof pack> | undefined;
    for (;;) {
        let context: ReturnType<typeof compileContext>;
        try { context = compileContext({ ...input, ...(inputTokenLimit !== undefined && { inputTokenLimit }) }); }
        catch (error) {
            // Optional sources precede some mandatory attachments. At a smaller
            // limit they can consume space needed later; the explicitly compiled
            // mandatory variant remains authoritative, with truthful omissions.
            if (minimum && error instanceof AppError && error.code === 'CONTEXT') return minimum;
            throw error;
        }
        const packed = pack(context);
        if (packed.inputTokens <= packed.inputBudgetTokens) return packed;
        minimum ??= pack(compileContext(input, { omitOptionalSources: true }));
        if (minimum.inputTokens > minimum.inputBudgetTokens) {
            // Only retire complete batches after ordinary excerpts and all
            // optional source reductions fail. Measure the actual adapter wire.
            const batches = priorBatches(continuation, minimum.inputBudgetTokens, verifyEffect);
            // At overflow every excerpt tier has run. Removing whole batches
            // leaves the same smallest per-message representation. Probe that
            // wire directly instead of hashing and excerpting every suffix.
            const excerpts = minimum.messages.slice(-continuation.length);
            const measure = measureTokens ?? ((value: Message[]) => requestTokens(value, tools));
            // After a long chat reaches the hard limit, leave space for the
            // next round. Never trade the four most recent eligible batches
            // for that extra margin. Mandatory content always takes priority.
            const margin = verifyEffect ? Math.floor(minimum.inputBudgetTokens * .15) : 0;
            let low = 1, high = batches.length, fit: {count:number;headroom:number} | undefined;
            while (low <= high) {
                const count = Math.floor((low + high) / 2);
                const attempt = arrange(minimum.context, excerpts, batches.slice(0, count));
                const headroom = count < batches.length - 4 ? margin : 0;
                if (measure(attempt.messages) <= minimum.inputBudgetTokens - headroom) {
                    fit = {count,headroom};
                    high = count - 1;
                } else low = count + 1;
            }
            if (fit) {
                const result = pack(minimum.context,batches.slice(0,fit.count),fit.headroom);
                if (result.inputTokens <= result.inputBudgetTokens) return result;
            }
            throw new AppError(413, 'CONTEXT', 'Le istruzioni obbligatorie, gli argomenti e le ricevute correnti superano il budget. Nessuna nuova inferenza è stata inviata.');
        }
        // The serialized transport can cost more than the logical prefix. Use
        // its measured excess as a proposal, never as proof that the mandatory
        // prefix cannot fit. Escaping may amplify an optional source, so this
        // subtraction can otherwise overshoot a feasible mandatory boundary.
        const excess = packed.inputTokens - packed.inputBudgetTokens;
        const next = Math.min(context.report.estimatedTokens, inputTokenLimit ?? Number.MAX_SAFE_INTEGER) - excess;
        if (next <= minimum.context.report.estimatedTokens) return minimum;
        inputTokenLimit = next;
    }
}
