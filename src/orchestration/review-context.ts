import type { AgentTask, Artifact, Conversation, Evidence, Run } from '../contracts.ts';
import type { ToolDefinition } from '../adapters/types.ts';
import type { ReviewContextScope, ReviewReceiptReference } from '../context.ts';
import type { Retrieved } from '../knowledge.ts';
import type { Store } from '../store.ts';
import { currentReceiptDetails } from '../turn-evidence.ts';
import { isFileObservation } from '../execution/file-changes.ts';
import { deliveredReviewReads, reviewReadCoverage } from './review-evidence.ts';
import { sha256 } from '../execution/workspace.ts';
import { assert } from '../util.ts';
import { isDeepStrictEqual } from 'node:util';

function receiptAttemptId(proof: Evidence): string | undefined {
    return typeof proof.details?.attemptId === 'string' ? proof.details.attemptId : undefined;
}
function isAdmittedPriorAttemptReceipt(run: Run, source: AgentTask, proof: Evidence): boolean {
    const attemptId = receiptAttemptId(proof);
    if (!attemptId || !source.attempts?.some(attempt => attempt.id === attemptId)) return false;
    const operationId = typeof proof.details?.operationId === 'string' ? proof.details.operationId : undefined;
    return (run.operations ?? []).some(op =>
        op.taskId === source.id &&
        op.attemptId === attemptId &&
        (op.state === 'succeeded' || op.reconciliation?.outcome === 'applied') &&
        (op.evidenceId === proof.id || (!!operationId && op.id === operationId)));
}
function reviewReceipts(store:Store,run:Run,task:AgentTask):Evidence[] {
    if(task.role!=='reviewer' || task.runId!==run.id || !run.tasks.some(item=>item.id===task.id && item.role==='reviewer'))return [];
    const currentTasks=new Map(run.tasks.filter(item=>item.runId===run.id && (item.id===task.id || task.dependencies.includes(item.id))).map(item=>[item.id,item]));
    return [...new Set([...currentTasks.values()].flatMap(item=>item.evidenceIds))]
        .map(id=>store.get<Evidence>('evidence',id)).filter((proof):proof is Evidence=>{
            if(!proof || proof.runId!==run.id || proof.projectId!==run.projectId || !proof.taskId || !['tool','test'].includes(proof.kind))return false;
            const source=currentTasks.get(proof.taskId),latestAttemptId=source?.attempts?.at(-1)?.id;
            const action=proof.details?.action as {ownerId?:unknown}|undefined;
            if (!source || !source.evidenceIds.includes(proof.id) || !latestAttemptId) return false;
            if (action?.ownerId !== undefined && action.ownerId !== run.ownerId) return false;
            return receiptAttemptId(proof) === latestAttemptId || (source.id !== task.id && isAdmittedPriorAttemptReceipt(run, source, proof));
        }).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
}

export const reviewEvidenceTool:ToolDefinition={name:'read_turn_evidence',
    description:'Discover current-run receipts with {} (follow nextCursor with {cursor}), or read recorded output, command result or diff with {evidenceId}. Scope covers this review and direct dependencies, including confirmed prior effects marked resumedFromPriorAttempt. Discovery lists references, not output. This never executes a command. Output may be partial; inspect current files separately with read_file.',
    parameters:{type:'object',properties:{evidenceId:{type:'string',minLength:1,maxLength:120},cursor:{type:'string',minLength:1,maxLength:1024}},additionalProperties:false,
        oneOf:[{required:['evidenceId'],not:{required:['cursor']}},{not:{required:['evidenceId']}}]}};

function currentReview(store:Store,thread:Conversation,run:Run,task:AgentTask) {
    const current=store.get<Run>('run',run.id),assigned=current?.tasks.find(item=>item.id===task.id);
    assert(current && assigned?.role==='reviewer' && current.mode==='mission' && current.ownerId===run.ownerId &&
        current.ownerId===thread.ownerId && current.projectId===run.projectId && current.projectId===thread.projectId &&
        current.conversationId===run.conversationId && current.conversationId===thread.id && !!assigned.attempts?.at(-1)?.id && assigned.attempts.at(-1)!.id===task.attempts?.at(-1)?.id,
        404,'TURN_EVIDENCE','Ricevuta non disponibile in questa revisione.');
    return {current,assigned,receipts:reviewReceipts(store,current,assigned)};
}

export function readReviewEvidence(store:Store,thread:Conversation,run:Run,task:AgentTask,evidenceId:unknown) {
    const {current,receipts}=currentReview(store,thread,run,task);
    const proof=typeof evidenceId==='string' && evidenceId.length<=120 ? receipts.find(item=>item.id===evidenceId) : undefined;
    assert(proof,404,'TURN_EVIDENCE','Ricevuta non disponibile in questa revisione.');
    return {...currentReceiptDetails(proof,REVIEW_DETAIL_LIMIT), ...(receiptReference(proof,current).resumedFromPriorAttempt && {resumedFromPriorAttempt:true})};
}

const REVIEW_INDEX_PAGE_SIZE=16, REVIEW_SCOPE_INDEX_SIZE=8, REVIEW_DETAIL_LIMIT=2200;
function receiptReference(proof:Evidence, run?:Run):ReviewReceiptReference {
    const tool=proof.title.slice(0,96).replace(/[\uD800-\uDBFF]$/u,'');
    const source=run?.tasks.find(item=>item.id===proof.taskId);
    const resumedFromPriorAttempt = !!source && !!receiptAttemptId(proof) && receiptAttemptId(proof) !== source.attempts?.at(-1)?.id;
    return {evidenceId:proof.id,tool,ok:proof.ok,...(tool!==proof.title ? {toolTruncated:true as const} : {}),...(resumedFromPriorAttempt ? {resumedFromPriorAttempt:true as const} : {})};
}
function receiptSnapshot(receipts:readonly Evidence[]) {
    return sha256(JSON.stringify(receipts.map(proof=>[proof.id,proof.taskId,proof.details?.attemptId,proof.title,proof.ok,proof.createdAt,sha256(proof.output)])));
}
export interface ReviewEvidenceIndex {
    kind:'index';runId:string;taskId:string;attemptId:string;snapshotSha256:string;snapshotCount:number;offset:number;
    receipts:ReviewReceiptReference[];nextCursor:string|null;
}

/** A cursor selects a page, never authority. Recheck the stored assignment and every receipt on every request. */
export function queryReviewEvidence(store:Store,thread:Conversation,run:Run,task:AgentTask,args:unknown):ReturnType<typeof currentReceiptDetails>|ReviewEvidenceIndex {
    assert(args && typeof args==='object' && !Array.isArray(args),404,'TURN_EVIDENCE','Richiesta di ricevute non valida.');
    const input=args as Record<string,unknown>,keys=Object.keys(input);
    assert(keys.every(key=>key==='evidenceId'||key==='cursor') && !(keys.includes('evidenceId')&&keys.includes('cursor')),404,'TURN_EVIDENCE','Richiesta di ricevute non valida.');
    if(keys.includes('evidenceId'))return readReviewEvidence(store,thread,run,task,input.evidenceId);
    const {current,assigned,receipts}=currentReview(store,thread,run,task);
    const scope=sha256(JSON.stringify([current.ownerId,current.projectId,current.conversationId,current.id,assigned.id,assigned.attempts?.at(-1)?.id,
        current.tasks.filter(item=>item.id===assigned.id||assigned.dependencies.includes(item.id)).map(item=>[item.id,item.attempts?.at(-1)?.id])]));
    let offset=0,count=receipts.length,snapshot=receiptSnapshot(receipts);
    if(keys.includes('cursor')){
        assert(typeof input.cursor==='string' && input.cursor.length>0 && input.cursor.length<=1024 && /^[A-Za-z0-9_-]+$/.test(input.cursor),404,'TURN_EVIDENCE','Cursore ricevute non valido; ripeti la scoperta con {}.');
        let parsed:unknown;
        try { parsed=JSON.parse(Buffer.from(input.cursor,'base64url').toString('utf8')); } catch { /* Deny malformed cursors without interpreting their text. */ }
        const cursor=parsed && typeof parsed==='object' && !Array.isArray(parsed) ? parsed as Record<string,unknown> : {};
        assert(cursor.scope===scope && Number.isSafeInteger(cursor.offset) && Number.isSafeInteger(cursor.count) &&
            Number(cursor.offset)>0 && Number(cursor.offset)<Number(cursor.count) && Number(cursor.count)<=receipts.length &&
            typeof cursor.snapshot==='string' && /^[a-f0-9]{64}$/.test(cursor.snapshot),404,'TURN_EVIDENCE','Cursore ricevute non valido; ripeti la scoperta con {}.');
        offset=Number(cursor.offset);count=Number(cursor.count);snapshot=cursor.snapshot;
        assert(receiptSnapshot(receipts.slice(0,count))===snapshot,404,'TURN_EVIDENCE','Le ricevute disponibili sono cambiate; ripeti la scoperta con {}.');
    }
    const page=receipts.slice(offset,Math.min(count,offset+REVIEW_INDEX_PAGE_SIZE));
    const next=offset+page.length;
    return {kind:'index',runId:current.id,taskId:assigned.id,attemptId:assigned.attempts!.at(-1)!.id,
        snapshotSha256:snapshot,snapshotCount:count,offset,receipts:page.map(proof => receiptReference(proof, current)),
        nextCursor:next<count ? Buffer.from(JSON.stringify({scope,snapshot,count,offset:next})).toString('base64url') : null};
}

/** A changed path needs either the delivered chain of complete worker diffs
 * or a complete read of its last observed revision. An index, a report or
 * a read of some other file cannot cover the change. A single observed
 * defect, however, is sufficient to block approval. */
export function reviewCoverage(store: Store, run: Run, task: AgentTask, direct: ReadonlySet<string>, issues: readonly string[]) {
    const receipts=reviewReceipts(store,run,task).filter(item=>item.taskId!==task.id);
    const included = new Set(task.context?.sources.filter(source=>source.kind==='task' && source.included).map(source=>source.id));
    const changes = new Map<string,{sha256:string|null;complete:boolean;evidenceId:string}>();
    const named = (value:string) => issues.some(issue=>issue.includes(value));
    let inspected=false;
    for (const proof of receipts) {
        const detail = direct.has(proof.id);
        const delivered = detail || included.has(proof.id);
        if ((detail && (proof.kind==='test' || proof.title==='run_command')) || (delivered && named(proof.id))) inspected=true;
        const files = proof.details?.fileChanges;
        if (!proof.ok || !Array.isArray(files)) continue;
        const patches = delivered ? currentReceiptDetails(proof,detail ? REVIEW_DETAIL_LIMIT : undefined).patches : undefined;
        for (const change of files.filter(isFileObservation)) {
            const previous=changes.get(change.path);
            const diff=patches?.some(patch=>patch.path===change.path && !patch.partial) ?? false;
            if (detail || diff && named(change.path)) inspected=true;
            changes.set(change.path, {sha256:change.sha256, evidenceId:proof.id,
                complete:diff && (!previous || previous.complete && previous.sha256===change.beforeSha256)});
        }
    }
    const reads=deliveredReviewReads(store,run,task);
    const missing: Array<{path:string;evidenceId:string}> = [];
    for (const [path,change] of changes) {
        const read = change.sha256 && reviewReadCoverage(reads,path,change.sha256);
        if (read && read.inspected) inspected=true;
        if (!change.complete && !(read && read.complete)) missing.push({path,evidenceId:change.evidenceId});
    }
    if (!changes.size) inspected ||= !!reads.length || receipts.some(proof=>direct.has(proof.id));
    return {missing,inspected,available:receipts.length>0};
}

/** Durable provenance for review; prior runs remain history and never become the current candidate. */
export function reviewContext(store: Store, run: Run, task: AgentTask, retrieved: readonly Retrieved[], discoveryAvailable=false): ReviewContextScope | undefined {
    if (task.role !== 'reviewer') return;
    const currentTasks = new Map(run.tasks.filter(item => item.id === task.id || task.dependencies.includes(item.id)).map(item => [item.id, item]));
    const receipts = reviewReceipts(store,run,task);
    const bounded = receipts.slice(-64);
    const observations = bounded.map(proof => {
        const details = proof.details ?? {};
        const sourceRead = details.sourceRead as {path?: unknown;sha256?: unknown;first?: unknown;last?: unknown;lines?: unknown} | undefined;
        const source = currentTasks.get(proof.taskId!)!;
        const rawChanges = Array.isArray(details.fileChanges) ? details.fileChanges : [];
        const fileChanges = rawChanges.slice(0, 32).flatMap(change => {
            if (!change || typeof change !== 'object' || typeof change.path !== 'string') return [];
            return [{ path: change.path, kind: change.kind,
                ...(typeof change.beforeSha256 === 'string' || change.beforeSha256 === null ? { beforeSha256: change.beforeSha256 } : {}),
                ...(typeof change.sha256 === 'string' || change.sha256 === null ? { sha256: change.sha256 } : {}),
            }];
        });
        const proofAttemptId = receiptAttemptId(proof) ?? source.attempts?.at(-1)?.id;
        const resumedFromPriorAttempt = !!proofAttemptId && proofAttemptId !== source.attempts?.at(-1)?.id;
        return { evidenceId: proof.id, runId: proof.runId, taskId: proof.taskId, attemptId: proofAttemptId,
            ...(resumedFromPriorAttempt ? { resumedFromPriorAttempt: true as const } : {}),
            tool: proof.title, ok: proof.ok, observedAt: proof.createdAt,
            ...(source.worktree ? { taskCommit: source.worktree.candidateCommit, integratedCommit: source.worktree.integratedCommit } : {}),
            ...(sourceRead && typeof sourceRead.path === 'string' && typeof sourceRead.sha256 === 'string'
                ? { read: { path: sourceRead.path, sha256: sourceRead.sha256, first: sourceRead.first, last: sourceRead.last, lines: sourceRead.lines } } : {}),
            ...(fileChanges.length ? { fileChanges, ...(rawChanges.length > fileChanges.length ? { fileChangesTruncated: true } : {}) } : {}),
            ...(proof.kind==='test' || Array.isArray(details.execution) && details.execution.some(item=>item?.terminal || item?.patch)
                ? {recordedResult:currentReceiptDetails(proof)} : {}),
        };
    });
    const sourceRuns: Record<string, string> = {};
    for (const source of retrieved) {
        const artifact = store.get<Artifact>('artifact', source.id);
        if (artifact?.runId && artifact.projectId === run.projectId) sourceRuns[source.id] = artifact.runId;
    }
    const webId=run.webResearch?.evidenceId;
    const webReceipt=discoveryAvailable && typeof webId==='string' && webId.length>0 && webId.length<=120
        ? receipts.find(proof=>proof.id===webId && proof.ok && ['search_web','open_web_source'].includes(proof.title)) : undefined;
    const storedWeb=webReceipt?.details?.webResearch;
    // The coordinator replaces only the projection's evidenceId when recording
    // a new immutable web receipt. A stale/different snapshot is not recoverable.
    const recoverableWeb=storedWeb && typeof storedWeb==='object' && !Array.isArray(storedWeb) &&
        isDeepStrictEqual({...storedWeb,evidenceId:undefined},{...run.webResearch,evidenceId:undefined});
    return { runId: run.id, taskId: task.id, attemptId: task.attempts?.at(-1)?.id, iteration: run.iteration,
        planRevision: run.planRevision, candidateDigest: run.checkpoint?.reviewWorkspaceDigest,
        candidateCommit: run.worktree?.candidateCommit,
        ...(discoveryAvailable ? {receiptIndex:{receipts:receipts.slice(-REVIEW_SCOPE_INDEX_SIZE).map(proof => receiptReference(proof, run)),total:receipts.length,omitted:Math.max(0,receipts.length-REVIEW_SCOPE_INDEX_SIZE)},
            ...(recoverableWeb ? {recoverableWebEvidenceId:webId} : {})} : {}),
        observations, omittedObservations: receipts.length - bounded.length, sourceRuns };
}
