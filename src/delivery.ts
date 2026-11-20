import type { Artifact, ChatMessage, Conversation, Run, User, VerificationReceipt } from './contracts.ts';
import { execute } from './execution/index.ts';
import type { ExecutionTarget } from './execution/types.ts';
import { relativePath, sha256 } from './execution/workspace.ts';
import { requestsSoftwareDelivery } from './intent.ts';
import type { Knowledge } from './knowledge.ts';
import type { Store } from './store.ts';
import { AppError, assert } from './util.ts';

export interface FileChange { path: string; beforeSha256: string | null; sha256: string; }
export interface OutputFile { path: string; sha256: string; content: string; }
export type DeliveredFiles = NonNullable<VerificationReceipt['outputFiles']>;

const digest = /^[0-9a-f]{64}$/u;
export function fileChange(value: unknown): value is FileChange {
    if (!value || typeof value !== 'object') return false;
    const change = value as Partial<FileChange>;
    return typeof change.path === 'string' && typeof change.sha256 === 'string' && digest.test(change.sha256)
        && (change.beforeSha256 === null || typeof change.beforeSha256 === 'string' && digest.test(change.beforeSha256));
}

/** An unrelated old test suite may be green even if a coding agent only wrote notes. */
function hasRequestedOutput(goal: string, files: OutputFile[]): boolean {
    const named = /(?:\b(?:nel solo|nel file|in the file|create|crea|build and verify|write|scrivi|modify|modifica)\s+)`?([\w./-]+\.[\w]+)\b/iu.exec(goal)?.[1];
    if (named) return files.some(file => file.path === named || !named.includes('/') && file.path.endsWith('/' + named));
    const language = /\b(?:in|using|con)\s+(?:linguaggio\s+)?(c\+\+|c#|typescript|javascript|python|rust|golang|java|c)(?=\s|[.,;:!?)]|$)/iu.exec(goal)?.[1]?.toLowerCase();
    const extensions: Record<string, RegExp> = { c: /\.[ch]$/iu, 'c++': /\.(?:cpp|cc|cxx|hpp|hh|hxx|h)$/iu, 'c#': /\.cs$/iu, typescript: /\.[mc]?tsx?$/iu, javascript: /\.[mc]?jsx?$/iu, python: /\.py$/iu, rust: /\.rs$/iu, golang: /\.go$/iu, java: /\.java$/iu };
    const software = /\b(?:uno?|una|an?|the|il|lo|la|my|il mio)\s+(?:sof(?:t)?ware|applicazione|application|videogioco|gioco|game|program(?:ma)?|engine)\b/iu.test(goal);
    if (software || language) {
        // For an unspecified language, a README or changelog alone cannot implement a program.
        const documentation = /(?:^|\/)(?:readme|changelog|license|todo)(?:\.|$)|\.(?:md|rst|adoc|txt)$/iu;
        return files.some(file => (language ? extensions[language]!.test(file.path) : !documentation.test(file.path)) && file.content.trim().length > 0);
    }
    return files.length > 0;
}

export async function candidateOutput(target: ExecutionTarget, workspace: string | undefined, run: Run, store: Store, signal: AbortSignal): Promise<OutputFile[]> {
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
    const paths = run.worktree?.changedFiles ?? [...changes.values()].filter(change => change.beforeSha256 !== change.sha256).map(change => change.path);
    assert(paths.length <= 256, 413, 'DELIVERY_LIMIT', 'Consegna oltre il limite di 256 file. Riduci lo scope del candidato.');
    const files: OutputFile[] = [];
    let bytes = 0;
    for (const name of new Set(paths)) {
        relativePath(name);
        let data: { missing?: boolean; sha256?: string; content?: string } | undefined;
        try {
            const result = await execute({ target, workspace, operation: { kind: 'read-output', path: name }, signal, approve: async () => false });
            data = result.ok ? result.data as typeof data : undefined;
        } catch (error) {
            signal.throwIfAborted();
            throw new AppError(409, 'DELIVERY_UNREADABLE', 'Impossibile consegnare ' + name + '. Il file deve essere un normale sorgente UTF-8 fino a 500 KB, accessibile al runner.');
        }
        if (data?.missing) continue;
        assert(typeof data?.content === 'string' && sha256(data.content) === data.sha256, 409, 'DELIVERY_INTEGRITY', 'Il runner non ha fornito il contenuto integrale verificabile di ' + name);
        if (!run.worktree) assert(changes.get(name)?.sha256 === data.sha256, 409, 'DELIVERY_CHANGED', 'Il contenuto è cambiato dopo la scrittura osservata: ' + name);
        bytes += Buffer.byteLength(data.content);
        assert(bytes <= 16 * 1024 * 1024, 413, 'DELIVERY_LIMIT', 'Consegna oltre il limite di 16 MiB per candidato.');
        files.push({ path: name, sha256: data.sha256, content: data.content });
    }
    assert(hasRequestedOutput(run.goal, files), 409, 'DELIVERY_MISSING', 'Nessun file di implementazione pertinente consegnabile. Il coordinator richiede una modifica osservata prima delle verifiche.');
    return files;
}

const stop = new Set('dove sta sono trova trovo posso scaricare hai messo salvato file codice programma software progetto consegna artefatto artefatti download nella cartella che avevi promesso creato scritto consegnato preparato generato della delle degli finale generati generato creati creato promesso promessi trovano risultato miei nostri where find download game application program artifact artifacts files code project promised created built wrote deliverable what delivered the for you did have can here our results build zip con tipo'.split(' '));
const words = (text: string) => (text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}_.+-]+/gu) ?? []).filter(token => token.length >= 4 && !stop.has(token));
function score(request: string, terms: string[]): number {
    const tokens = words(request);
    return terms.filter(term => tokens.some(token => term === token || Math.min(token.length, term.length) >= 5 && (term.startsWith(token) || token.startsWith(term)))).length;
}
export function deliveryAnswer(store: Store, knowledge: Knowledge, user: User, conversation: Conversation, question: string): Pick<ChatMessage, 'text' | 'attachmentIds'> {
    const manual = new Map<string, string[]>();
    for (const message of conversation.messages) {
        if (message.role === 'assistant' && message.source === 'service' && message.deliveryForMessageId && message.attachmentIds?.length) {
            const requestId = message.deliveryForMessageId;
            manual.set(requestId, [...(manual.get(requestId) ?? []), ...message.attachmentIds]);
        }
    }
    const requests = conversation.messages.filter(m => m.role === 'user' && (manual.has(m.id) || requestsSoftwareDelivery(m.text))).reverse();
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
            knowledge.artifact(user, a.id);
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
