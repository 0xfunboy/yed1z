import {sameRecordedWorkspace} from './turn-evidence.ts';
import type { Artifact, ChatMessage, Conversation, Run, User, VerificationReceipt } from './contracts.ts';
import { execute } from './execution/index.ts';
import type { ExecutionTarget } from './execution/types.ts';
import { relativePath, sha256 } from './execution/workspace.ts';
import { asksForAllDeliveries, requestsSoftwareDelivery } from './intent.ts';
import { splitRequestSteps } from './shared/request-steps.ts';
import type { Knowledge } from './knowledge.ts';
import type { Store } from './store.ts';
import { conversationDeliveries } from './thread-deliveries.ts';
import { decodeOutput, describeOutput, MAX_DELIVERY_BYTES, MAX_DELIVERY_FILES, type OutputFile } from './output-file.ts';
import { AppError, assert } from './util.ts';

export interface FileChange { path: string; beforeSha256: string | null; sha256: string; }
export type { OutputFile } from './output-file.ts';
export type DeliveredFiles = NonNullable<VerificationReceipt['outputFiles']>;

/** Carry recorded outcomes into the next turn, including when its provider changes. */
export function previousTurnFiles(store: Store, conversation: Conversation, current: Run) {
    const position = conversation.messages.findIndex(message => message.id === current.sourceMessageId);
    if (position < 1 || conversation.id !== current.conversationId || conversation.ownerId !== current.ownerId) return;
    const question = conversation.messages.slice(0, position).findLast(message => message.role === 'user');
    const previous = question?.runId && store.get<Run>('run', question.runId);
    if (!previous || previous.sourceMessageId !== question?.id || previous.conversationId !== current.conversationId ||
        previous.ownerId !== current.ownerId || previous.projectId !== current.projectId ||
        !['succeeded','failed'].includes(previous.status)) return;
    if (!sameRecordedWorkspace(previous,current)) return;
    const changes = (previous.operations ?? []).filter(op => op.evidenceId && ['succeeded','failed'].includes(op.state));
    const entries = changes.flatMap(op => op.fileChanges ?? []);
    if (!entries.length) return;
    const files = entries.slice(0, 20).filter(file => file.path.length <= 256);
    if (!files.length) return;
    return { runId:previous.id, files, partial:files.length < entries.length || changes.some(op => op.fileChangesTruncated || op.fileChangesUnavailable) };
}

const digest = /^[0-9a-f]{64}$/u;
export function fileChange(value: unknown): value is FileChange {
    if (!value || typeof value !== 'object') return false;
    const change = value as Partial<FileChange>;
    return typeof change.path === 'string' && typeof change.sha256 === 'string' && digest.test(change.sha256)
        && (change.beforeSha256 === null || typeof change.beforeSha256 === 'string' && digest.test(change.beforeSha256));
}

function requestedNames(goal: string): string[] {
    // Only names directly following an output directive are requirements. References
    // to examples, assets to read, and tests that must be left alone are inputs.
    const name = '[\\p{L}\\p{N}_.\\/-]+\\.[a-z0-9]{1,10}';
    const item = '(?:`(' + '[^`\\n]{1,240}\\.[a-z0-9]{1,10}' + ')`|(' + name + '))';
    const separators = '(?:\\s*(?:,|;|\\band\\b|\\be\\b|\\bed\\b|\\+)\\s*)';
    const start = /\b(?:nel solo|nel file|nei file|in the file|files? (?:named|called)|create|crea|genera|prepara|prepare|generate|build and verify|write|scrivi|modify|modifica|consegna|deliver|produce|esporta|export|salva|save)\s+(?:(?:i (?:due |tre )?file|(?:un |il )(?:nuovo )?file(?: di testo)?|(?:(?:a |an |the )(?:new )?)?(?:(?:UTF-?8|text) )?files?)\s+)?/giu;
    const out: string[] = [];
    for (const m of goal.matchAll(start)) {
        if (/(?:\bnon|\bsenza|\bdo not|\bdon't|\bnever)\s*$/iu.test(goal.slice(Math.max(0, m.index - 12), m.index))) continue;
        const list = new RegExp('^' + item + '(?:' + separators + item + ')*','iu').exec(goal.slice(m.index + m[0].length));
        if (list) for (const token of list[0].matchAll(new RegExp(item, 'giu'))) out.push(token[1] ?? token[2]!);
    }
    return [...new Set(out)];
}

/** A green suite covering the original workspace is insufficient for a delivery. */
function hasRequestedOutput(goal: string, files: OutputFile[]): boolean {
    const named = requestedNames(goal);
    const missing = named.filter(name => !files.some(file => file.path === name || !name.includes('/') && file.path.endsWith('/' + name)));
    if (missing.length) throw new AppError(409, 'DELIVERY_MISSING', 'File richiesti assenti dalla consegna: ' + missing.join(', ') + '. Generali in una cartella del progetto accessibile al runner; i percorsi protetti e le cache di build sono esclusi.');
    const deliverySteps = splitRequestSteps(goal).filter(requestsSoftwareDelivery);
    const requirements = deliverySteps.length ? deliverySteps.join('\n') : goal;
    const counts: Record<string,number> = {due:2, two:2, tre:3, three:3, quattro:4, four:4};
    const count = /(?<![\p{L}\p{N}_.-])(\d{1,3}|due|two|tre|three|quattro|four)\s+(?:documenti|documents|file|files|reports|relazioni)\b/iu.exec(requirements)?.[1].toLowerCase();
    if (count && files.length < (counts[count] ?? Number(count))) return false;
    const language = /\b(?:in|using|con)\s+(?:linguaggio\s+)?(c\+\+|c#|typescript|javascript|python|rust|golang|java|c)(?=\s|[.,;:!?)]|$)/iu.exec(requirements)?.[1]?.toLowerCase();
    const extensions: Record<string, RegExp> = { c: /\.[ch]$/iu, 'c++': /\.(?:cpp|cc|cxx|hpp|hh|hxx|h)$/iu, 'c#': /\.cs$/iu, typescript: /\.[mc]?tsx?$/iu, javascript: /\.[mc]?jsx?$/iu, python: /\.py$/iu, rust: /\.rs$/iu, golang: /\.go$/iu, java: /\.java$/iu };
    const software = /\b(?:uno?|una|an?|the|il|lo|la|my|il mio)\s+(?:sof(?:t)?ware|applicazione|application|videogioco|gioco|game|program(?:ma)?|engine)\b/iu.test(requirements);
    if (software || language) {
        // For an unspecified language, a README or changelog alone cannot implement a program.
        const documentation = /(?:^|\/)(?:readme|changelog|license|todo)(?:\.|$)|\.(?:md|rst|adoc|txt)$/iu;
        return files.some(file => (language ? extensions[language]!.test(file.path) : !documentation.test(file.path)) && file.content.trim().length > 0);
    }
    // Derive format requirements from the requested product, before references
    // to the inputs. A .md note cannot satisfy a request for a Word document.
    const subject = (deliverySteps.length ? deliverySteps : [goal]).map(step =>
        step.split(/[.!?](?:\s|$)|\b(?:basat[oaie] su|a partire da|usando|utilizzando|using|from the|based on|senza modificare|without editing)\b/iu, 1)[0]
    ).join('\n');
    const documents = /\b(?:document[oi]|documents?|report[s]?|relazion[ei]|guid[ae]|guides?|manual[ei]|manuals?|presentazion[ei]|presentations?|archivi[oi]|archives?|tabell[ae]|spreadsheet[s]?)\b/iu.test(subject);
    const formatRequest = /\b(?:in (?:formato )?|(?:un[oa]?|an?|the) )(?:pdf|docx|xlsx|pptx|odt|ods|csv|markdown|html|zip|svg|png)\b/iu.test(subject);
    if (documents || formatRequest || /^\s*(?:esporta|export|consegna|deliver|salva|save)\b/iu.test(subject)) {
        const formats = [...subject.matchAll(/(?<![.\w])(?:pdf|docx|xlsx|pptx|odt|ods|csv|markdown|html|zip|svg|png)(?![.\w])/giu)].map(m => m[0].toLowerCase());
        const absent = [...new Set(formats)].filter(format => !files.some(f => (format === 'markdown' ? /\.(?:md|markdown)$/iu.test(f.path) : f.path.toLowerCase().endsWith('.' + format))));
        if (absent.length) throw new AppError(409, 'DELIVERY_MISSING', 'Formati richiesti assenti nella consegna: ' + absent.join(', ') + '.');
        const separate = subject.match(/\b(?:e|and) (?:un[oa]?|an?) (?:document[oi]|document|report|relazione|guida|guide|manuale|manual|presentazione|presentation|tabella|spreadsheet)\b/giu);
        if (separate && files.length < separate.length + 1) return false;
    }
    return files.length > 0;
}

export async function candidateOutput(target: ExecutionTarget, workspace: string | undefined, run: Run, store: Store, signal: AbortSignal, required = true): Promise<OutputFile[]> {
    const changes = new Map<string, FileChange>();
    for (const task of run.tasks.filter(task => task.role === 'coder')) {
        for (const id of task.evidenceIds) {
            const evidence = store.get<{ id: string; runId: string; ok: boolean; details?: { fileChanges?: unknown } }>('evidence', id);
            if (!evidence?.ok || evidence.runId !== run.id || !Array.isArray(evidence.details?.fileChanges)) continue;
            for (const observed of evidence.details.fileChanges.filter(fileChange)) {
                const previous = changes.get(observed.path);
                changes.set(observed.path, { ...observed, beforeSha256: previous ? previous.beforeSha256 : observed.beforeSha256 });
            }
        }
    }
    const observed = [...changes.values()].filter(change => change.beforeSha256 !== change.sha256).map(change => change.path);
    const paths = [...new Set([...(run.worktree?.changedFiles ?? []), ...observed])].sort();
    assert(paths.length <= MAX_DELIVERY_FILES, 413, 'DELIVERY_LIMIT', 'Consegna oltre il limite di 256 file. Riduci lo scope del candidato.');
    const files: OutputFile[] = [];
    let bytes = 0;
    for (const name of paths) {
        relativePath(name);
        let data: { missing?: boolean; sha256?: string; content?: string; encoding?: string } | undefined;
        try {
            const result = await execute({ target, workspace, operation: { kind: 'read-output', path: name, raw: true }, signal, approve: async () => false });
            data = result.ok ? result.data as typeof data : undefined;
        } catch (error) {
            signal.throwIfAborted();
            throw new AppError(409, 'DELIVERY_UNREADABLE', 'Impossibile consegnare ' + name + '. Il runner deve poter leggere un file regolare entro 8 MiB, senza collegamenti.');
        }
        if (data?.missing) continue;
        assert(typeof data?.content === 'string' && (data.encoding === undefined || data.encoding === 'base64'), 409, 'DELIVERY_INTEGRITY', 'Rappresentazione del file non valida: ' + name);
        const raw = decodeOutput(data.content, data.encoding);
        const sha = sha256(raw);
        assert(sha === data.sha256, 409, 'DELIVERY_INTEGRITY', 'Il runner non ha fornito il contenuto integrale verificabile di ' + name);
        if (!run.worktree?.changedFiles?.includes(name)) {
            const observed = changes.get(name);
            if (observed?.beforeSha256 === sha) continue;
            assert(observed?.sha256 === sha, 409, 'DELIVERY_CHANGED', 'Il contenuto è cambiato dopo la scrittura osservata: ' + name);
        }
        bytes += raw.length;
        assert(bytes <= MAX_DELIVERY_BYTES, 413, 'DELIVERY_LIMIT', 'Consegna oltre il limite di 16 MiB per candidato.');
        files.push(describeOutput(name, raw, sha));
    }
    if (required) assert(hasRequestedOutput(run.goal, files), 409, 'DELIVERY_MISSING', 'Nessun file di implementazione pertinente consegnabile o consegna incompleta. Il coordinator richiede una modifica osservata prima delle verifiche.');
    return files;
}

const stop = new Set('documento documenti document documents dove sta sono trova trovo posso scaricare hai messo salvato file codice programma software progetto consegna artefatto artefatti download nella cartella che avevi promesso creato scritto consegnato preparato generato della delle degli finale generati generato creati creato promesso promessi trovano risultato miei nostri where find download game application program artifact artifacts files code project promised created built wrote deliverable what delivered the for you did have can here our results build zip con tipo'.split(' '));
const words = (text: string) => (text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}_.+-]+/gu) ?? []).filter(token => token.length >= 4 && !stop.has(token));
function score(request: string, terms: string[]): number {
    const tokens = words(request);
    return terms.filter(term => tokens.some(token => term === token || Math.min(token.length, term.length) >= 5 && (term.startsWith(token) || token.startsWith(term)))).length;
}
export function deliveryAnswer(store: Store, knowledge: Knowledge, user: User, conversation: Conversation, question: string): Pick<ChatMessage, 'text' | 'attachmentIds'> {
    if (asksForAllDeliveries(question)) {
        const {files, unavailableCount} = conversationDeliveries(store, user, conversation);
        return { text: files.length ? `Nel riepilogo delle consegne in fondo alla conversazione sono registrati ${files.length} file. Puoi scaricarli singolarmente o insieme come ZIP.${unavailableCount ? ' File ritirati: ' + unavailableCount + '.' : ''}` : 'Nessun documento consegnato disponibile in questa conversazione.' };
    }
    const manual = new Map<string, string[]>();
    for (const message of conversation.messages) {
        if (message.role === 'assistant' && message.source === 'service' && message.deliveryForMessageId && message.attachmentIds?.length) {
            const requestId = message.deliveryForMessageId;
            manual.set(requestId, [...(manual.get(requestId) ?? []), ...message.attachmentIds]);
        }
    }
    const deliveredRequests = new Set(conversation.messages.filter(m => m.role === 'assistant' && m.source !== 'service' && m.attachmentIds?.length && m.runId).map(m => m.runId));
    const requests = conversation.messages.filter(m => m.role === 'user' && (manual.has(m.id) || deliveredRequests.has(m.runId) || requestsSoftwareDelivery(m.text))).reverse();
    const terms = words(question.replace(/\b(?:che (?:mi )?(?:hai|avevi)|(?:that )?you (?:promised|created|wrote)).*$/iu, ''));
    const candidates = requests.map(message => ({ message, rank: score(message.text, terms) })).sort((a, b) => b.rank - a.rank);
    const chosen = candidates[0];
    if (!chosen || terms.length && chosen.rank === 0) return { text: 'Non ho trovato una richiesta corrispondente nel registro delle consegne di questa conversazione. Indica il nome del progetto o del file.' };
    const source = chosen.message;
    const run = source.runId ? store.get<Run>('run', source.runId) : undefined;
    const receipt = run?.ownerId === user.id && run.projectId === conversation.projectId && run.sourceMessageId === source.id ? run.verification : undefined;
    const manualKeys = new Set(manual.get(source.id) ?? []);
    const keys = [...new Set([...manualKeys, ...(receipt?.outputFiles?.map(file => file.artifactId) ?? [])])];
    const visible = keys.map(key => store.get<Artifact>('artifact', key)).filter((a): a is Artifact => {
        if (!a || a.ownerId !== user.id || a.projectId !== conversation.projectId || (manualKeys.has(a.id) ? a.kind !== 'attachment' : a.kind !== 'deliverable' || a.runId !== run?.id)) return false;
        try {
            knowledge.artifactBytes(user, a.id);
            return true;
        } catch (error) {
            if (error instanceof AppError && error.code === 'INTEGRITY' || (error as NodeJS.ErrnoException).code === 'ENOENT') return false;
            throw error;
        }
    });
    const request = '“' + source.text.slice(0, 150) + '”';
    if (!visible.length) return { text: keys.length ? 'I file registrati per ' + request + ' non sono più disponibili.' : 'Per ' + request + ' il coordinator non ha registrato file consegnati. Questa risposta consulta le ricevute della conversazione.' };
    return { text: 'File disponibili per ' + request + ':\n' + visible.map(a => '• ' + a.name).join('\n') + (visible.length < keys.length ? '\nAlcuni file della consegna non sono più disponibili.' : ''), attachmentIds: visible.map(a => a.id) };
}
