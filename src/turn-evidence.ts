import type { Artifact, Conversation, Evidence, Run, User } from './contracts.ts';
import type { ExecutionEvidence } from './execution/types.ts';
import type { ToolDefinition } from './adapters/types.ts';
import { sha256 } from './execution/workspace.ts';
import { diffLines, type DiffSelection } from './shared/diff-lines.ts';
import { dependencyLinkCounts, terminalReceipt } from './shared/turn-trace.ts';
import type { Store } from './store.ts';
import type { Knowledge } from './knowledge.ts';
import { assert, integer, str } from './util.ts';

export function sameRecordedWorkspace(before: Run, after: Run): boolean {
    const a = before.spec, b = after.spec;
    type Directory = NonNullable<Run['spec']>['serverDirectory'];
    const sameDirectory = (left:Directory,right:Directory) =>
        left?.path===right?.path && left?.machineIdentity===right?.machineIdentity && left?.directoryIdentity===right?.directoryIdentity;
    return !!a?.targetId && !!b && a.targetId === b.targetId && a.workspace === b.workspace &&
        !!a.definitionDigest && a.definitionDigest === b.definitionDigest &&
        a.serverId===b.serverId && sameDirectory(a.serverDirectory,b.serverDirectory) && sameDirectory(a.serverScope,b.serverScope) &&
        a.serverScope?.serverId===b.serverScope?.serverId && a.serverScope?.targetId===b.serverScope?.targetId &&
        a.serverScope?.projectWorkspace===b.serverScope?.projectWorkspace && a.serverScope?.workspace===b.serverScope?.workspace &&
        a.editorWorkspace?.machineIdentity === b.editorWorkspace?.machineIdentity &&
        a.editorWorkspace?.directoryIdentity === b.editorWorkspace?.directoryIdentity &&
        a.editorWorkspace?.path === b.editorWorkspace?.path;
}

/** Only turns represented on both sides of the conversation prefix carry receipts.
 * Branching at a question cannot expose its later answer or tool output. */
function visibleRuns(thread: Conversation, current?: Run): Set<string> {
    const result = new Set<string>(), questions = new Set<string>();
    for (const msg of thread.messages) {
        if (current && msg.id === current.sourceMessageId) break;
        if (!msg.runId) continue;
        if (msg.role === 'user') questions.add(msg.runId);
        if (msg.role === 'assistant' && questions.has(msg.runId) && msg.status !== 'streaming') result.add(msg.runId);
    }
    return result;
}

function originalTurn(thread:Conversation,run:Run):boolean {
    return thread.id===run.conversationId && thread.messages.some(message=>message.id===run.sourceMessageId && message.runId===run.id && message.role==='user');
}

const records = (proof: Evidence): ExecutionEvidence[] => Array.isArray(proof.details?.execution) ? proof.details.execution : [];
const terminalRecord = (proof: Evidence) => records(proof).find(record => record?.terminal?.command)?.terminal;
const allowedProof = (proof: Evidence) => proof.kind === 'test' || !!terminalRecord(proof) || records(proof).some(record=>record?.patch?.text);
const continuing = /\b(?:continu(?:a|are|e)|riprend(?:i|iamo)|prosegui|riparti|resume|proceed|precedent[ei]|preceding|previous|earlier|last (?:turn|test)|ricevut[ae]|receipts?|test fallit[oi]|failed test|what failed|fix it|fix (?:the|that) test|failure|(?:ripara|correggi|risolvi) (?:il|quel|questo) (?:test|problema|errore)|errore del test|prova fallita)\b/iu;

function asksForTurnEvidence(goal:string) { return continuing.test(goal); }

function scope(thread: Conversation, current: Run, previous?: Run): previous is Run {
    return !!previous && current.conversationId === thread.id && thread.ownerId === current.ownerId &&
        previous.ownerId === current.ownerId && previous.projectId === thread.projectId && current.projectId === thread.projectId &&
        sameRecordedWorkspace(previous, current);
}

function receiptDetails(proof:Evidence, limit:number) {
    const raw = terminalRecord(proof);
    const command = raw ? terminalReceipt(raw.command,raw.cwd,raw.output,raw.outputTruncated,raw.exitCode) : undefined;
    const patches = records(proof).flatMap(record => record?.patch?.text ? [{path:record.patch.path, diff:record.patch.text.slice(0,limit),partial:record.patch.truncated || record.patch.text.length>limit}] : []);
    const recipe = records(proof).find(record=>record?.recipeId);
    const output = command?.output ?? (proof.kind === 'test' ? proof.output : undefined);
    const excerpt = output && output.length > limit ? output.slice(0,Math.floor(limit/3)) + '\n[…]\n' + output.slice(-Math.floor(limit*2/3)) : output;
    return {id:proof.id,runId:proof.runId,title:proof.title.slice(0,200),ok:proof.ok,
        ...(recipe && {recipe:recipe.recipeId,exitCode:recipe.exitCode}),
        ...(command && {command:command.command,cwd:command.cwd,exitCode:command.exitCode,dependencyLinks:dependencyLinkCounts(raw)}),
        ...(excerpt && {output:excerpt,partial:command?.outputTruncated || !!output && output.length>limit}),
        ...(patches.length && {patches:patches.slice(0,3)})};
}

/** A bounded observation of durable receipt bytes, never a teammate's account
 * of those bytes. The two hashes distinguish stored output from its delivered
 * (possibly redacted or shortened) excerpt. Reading this cannot repeat an effect. */
export function currentReceiptDetails(proof:Evidence, limit=900) {
    const raw=terminalRecord(proof);
    const recorded=raw?.output ?? proof.output;
    const rendered=terminalReceipt('',undefined,recorded,raw?.outputTruncated===true).output ?? '';
    const output=rendered.length>limit ? rendered.slice(0,Math.floor(limit/3))+'\n[…]\n'+rendered.slice(-Math.floor(limit*2/3)) : rendered;
    const partial=raw?.outputTruncated===true || proof.details?.storedOutputTruncated===true || output!==recorded;
    return {...receiptDetails(proof,limit),taskId:proof.taskId,attemptId:proof.details?.attemptId,observedAt:proof.createdAt,
        output,partial,outputSha256:sha256(recorded),outputHashScope:'recorded-output' as const,
        excerptSha256:sha256(output),recordedOutputCharacters:recorded.length};
}

export function evidenceHandoff(store:Store, thread:Conversation, current:Run, routeId=current.routeId) {
    if (current.ownerId !== thread.ownerId) return;
    const end = thread.messages.findIndex(m=>m.id===current.sourceMessageId);
    const prefix = end<0 ? thread.messages : thread.messages.slice(0,end);
    const previousMessage = prefix.findLast(m=>m.role==='assistant' && m.routeId);
    if (!asksForTurnEvidence(current.goal) && (!previousMessage?.routeId || previousMessage.routeId===routeId)) return;
    const receipts: Array<{id:string;runId:string;ok:boolean;title:string}> = [];
    let latest:ReturnType<typeof receiptDetails>|undefined, failure:ReturnType<typeof receiptDetails>|undefined;
    for (const runId of [...visibleRuns(thread,current)].reverse().slice(0,32)) {
        const previous = store.get<Run>('run',runId);
        if (!scope(thread,current,previous)) continue;
        const ids = new Set([...previous.tasks.flatMap(task=>task.evidenceIds ?? []),...(previous.operations ?? []).flatMap(op=>op.evidenceId?[op.evidenceId]:[])]);
        for (const evidenceId of [...ids].reverse().slice(0,32)) {
            const item = store.get<Evidence>('evidence',evidenceId);
            if (!item || item.runId !== previous.id || item.projectId !== current.projectId || !allowedProof(item)) continue;
            receipts.push({id:item.id,runId:item.runId,ok:item.ok,title:item.title.slice(0,150)});
            if (!latest && (item.kind==='test' || terminalRecord(item))) latest=receiptDetails(item,900);
            if (!failure && !item.ok && (item.kind === 'test' || terminalRecord(item))) failure = receiptDetails(item,1200);
            if (receipts.length >= 16) break;
        }
        if (receipts.length >= 16) break;
    }
    return receipts.length ? {receipts, ...(latest && latest.id!==failure?.id && {latestObservation:latest}), ...(failure && {lastObservedFailure:failure})} : undefined;
}

export const historicalEvidenceTool: ToolDefinition = {name:'read_turn_evidence',
    description:'Read the recorded command output, test outcome or diff for an evidence ID from an earlier turn in this conversation and workspace. This does not execute anything.',
    parameters:{type:'object',properties:{evidenceId:{type:'string'}},required:['evidenceId'],additionalProperties:false}};

export function readTurnEvidence(store:Store, thread:Conversation, current:Run, evidenceId:unknown) {
    const proof = typeof evidenceId === 'string' && evidenceId.length<=120 ? store.get<Evidence>('evidence',evidenceId) : undefined;
    assert(proof && proof.projectId === current.projectId && visibleRuns(thread,current).has(proof.runId) &&
        scope(thread,current,store.get<Run>('run',proof.runId)) && allowedProof(proof),404,'TURN_EVIDENCE','Ricevuta non disponibile in questa conversazione e cartella.');
    return receiptDetails(proof,2200);
}

export function createDiffAttachment(store:Store, knowledge:Knowledge, user:User, conversationId:string, data:Record<string,unknown>):Artifact {
    const thread = store.own<Conversation>(user,'conversation',conversationId);
    assert(thread.ownerId === user.id && user.role !== 'viewer',403,'FORBIDDEN','Puoi citare modifiche nelle tue conversazioni.');
    store.projectFor(user,thread.projectId);
    const first = integer(data.first,-1,0,250000), last = integer(data.last,-1,0,250000);
    assert(first>=0 && last>=first && last-first<80,400,'DIFF_SELECTION','Seleziona da 1 a 80 righe.');
    const artifactId = data.artifactId === undefined ? undefined : str(data.artifactId,'Artefatto diff',120);
    const proof = artifactId ? undefined : store.get<Evidence>('evidence',str(data.evidenceId,'Ricevuta',120));
    const artifact = artifactId ? store.own<Artifact>(user,'artifact',artifactId) : undefined;
    const runId = artifact?.runId ?? proof?.runId;
    const previous = runId && store.get<Run>('run',runId);
    assert(previous && (artifact ?? proof)?.projectId === thread.projectId && previous.ownerId === user.id &&
        previous.projectId === thread.projectId && (visibleRuns(thread).has(previous.id) || originalTurn(thread,previous)),404,'TURN_EVIDENCE','Ricevuta non disponibile.');
    let text:string, path:string, selection:DiffSelection;
    if (artifact) {
        assert(artifact.kind === 'deliverable' && [previous.worktree,...previous.tasks.map(t=>t.worktree)].some(w=>w?.reviewArtifactId===artifact.id),
            404,'DIFF_SELECTION','Diff candidato non disponibile.');
        text=knowledge.artifact(user,artifact.id).content;
        const raw=text.split('\n'), start=raw.slice(0,first+1).findLastIndex(line=>line.startsWith('diff --git '));
        assert(start>=0 && !raw.slice(first+1,last+1).some(line=>line.startsWith('diff --git ')),400,'DIFF_SELECTION','Seleziona le righe di un solo file.');
        const header=raw.slice(start,first+1);
        const destination=header.find(line=>line.startsWith('+++ '))?.slice(4).split('\t')[0];
        path=(destination==='/dev/null' ? header.find(line=>line.startsWith('--- '))?.slice(4).split('\t')[0] : destination)?.replace(/^[ab]\//,'') ?? '';
        assert(path,400,'DIFF_SELECTION','Intestazione del file mancante nel diff.');
        selection={artifactId:artifact.id,first,last};
    } else {
        path=str(data.path,'File',4096);
        const patch=proof && records(proof).find(record=>record?.patch?.path===path)?.patch;
        assert(patch && proof && typeof patch.text==='string',404,'DIFF_SELECTION','Diff non disponibile.');
        text=patch.text;
        selection={evidenceId:proof.id,path,first,last};
    }
    const lines = diffLines(text);
    assert(last<lines.length,400,'DIFF_SELECTION','Riga non presente nella ricevuta.');
    const selected = lines.slice(first,last+1);
    assert(selected.some(line=>line.next!==undefined || line.old!==undefined),400,'DIFF_SELECTION','Seleziona una riga di codice.');
    const version = sha256(text);
    const coords = (key:'old'|'next') => selected.flatMap(line=>line[key] === undefined ? [] : [line[key]!]);
    const old = coords('old'), next = coords('next'), representative = next.length ? next : old;
    const suffix = representative[0] === representative.at(-1) ? String(representative[0]) : representative[0] + '–' + representative.at(-1);
    const changes:unknown=proof?.details?.fileChanges;
    const change=Array.isArray(changes) ? changes.find(item=>item?.path===path) : undefined;
    const hashes = change && [change.beforeSha256,change.sha256].every(value=>value===null || typeof value==='string' && /^[a-f0-9]{64}$/u.test(value))
        ? {beforeFileSha256:change.beforeSha256,afterFileSha256:change.sha256} : {};
    const content = JSON.stringify({...hashes,source:'recorded diff selection',file:path,runId:previous.id,...selection,patchSha256:version,
        oldLines:old.length?[old[0],old.at(-1)]:[],newLines:next.length?[next[0],next.at(-1)]:[],lines:selected.map(({text})=>text),
        note:'Historical snapshot. Check the current workspace revision before editing.'});
    assert(Buffer.byteLength(content) <= 24_000,413,'DIFF_SELECTION','La selezione supera il limite. Seleziona meno righe.');
    return knowledge.addDiffSelection(user,thread.projectId,(path.split('/').pop() ?? 'diff').slice(-155)+' · '+suffix+'.diff',
        content,{conversationId,runId:previous.id,...selection});
}

export function validateDiffAttachment(store:Store, source:NonNullable<Artifact['diffSelection']>, thread:Conversation, current:Run) {
    assert(source.conversationId === thread.id && (visibleRuns(thread,current).has(source.runId) || current.id===source.runId && originalTurn(thread,current)) &&
        scope(thread,current,store.get<Run>('run',source.runId)),409,'DIFF_SCOPE','La selezione proviene da un’altra conversazione o cartella. Seleziona le righe nel contesto corrente.');
}
