import type { AgentTask, Evidence, Run } from '../contracts.ts';
import type { ToolDefinition } from '../adapters/types.ts';
import type { WorkspaceFileObservation } from '../workbench-types.ts';
import type { ActionScope, PreparedAction } from './action-kernel.ts';
import { currentReceiptDetails } from '../turn-evidence.ts';
import { visibleToolText } from '../shared/turn-trace.ts';
import { assert } from '../util.ts';
import { reviewEvidenceTool } from './review-context.ts';

export const resumeEvidenceTool:ToolDefinition = {
    ...reviewEvidenceTool,
    description:'Optional lookup of earlier results. Read one known receipt with {"evidenceId":"..."} or request the first index page with {}. Pass nextCursor unchanged as a string in {"cursor":"16"} for the next page. Never combine selectors. No command is executed.'
};

type RecordedRead = {tool:string; args:Record<string,unknown>; observation?:WorkspaceFileObservation; searchedFile?:string};

/** Restore the actual scope of successful file observations, never a path
 * parsed from assistant prose, an invocation label or an output excerpt. */
export function recordedRead(proof:Evidence): RecordedRead | undefined {
    if ((!proof.ok && !(proof.title==='inspect_file' && proof.details?.readScope)) || !['read_file','inspect_file','search_files','find_files','list_files'].includes(proof.title)) return;
    const scope = proof.details?.readScope as {path?:string; directory?:string; searchedFile?:string; destination?:string} | undefined;
    const observation = proof.details?.workspaceObservation as WorkspaceFileObservation | undefined;
    const path = scope?.path ?? (proof.details?.sourceRead as {path?:string}|undefined)?.path;
    const directory = scope?.directory ?? observation?.directory;
    // A legacy receipt without coordinates can only be reused if the whole
    // workspace is still readable. It proves no particular file was read.
    if (proof.title==='read_file' || proof.title==='inspect_file' ? !path : !directory) return {tool:'search_files',args:{directory:'.'}};
    return {tool:proof.title,args:{path,directory,...(scope?.destination==='models' && {destination:'models'})},observation,searchedFile:scope?.searchedFile};
}

const brief = (text:string,length:number) => {
    const safe = visibleToolText(text);
    return safe.length>length ? safe.slice(0,length)+'…' : safe;
};

/** Freeze the boundary once. New observations cannot enter the old index or
 * be mistaken for a replay of an earlier dispatch in the same live segment. */
export function chatContinuation(run:Run, task:AgentTask, scope:Pick<ActionScope,'targetId'|'workspace'>, read:(id:string)=>(Evidence & {ownerId?:string})|undefined) {
    const mark = task.chatResume;
    if (run.mode!=='chat' || !mark) return;
    assert(task.role==='primary' && task.runId===run.id &&
        Number.isSafeInteger(mark.evidenceCount) && mark.evidenceCount>=0 && mark.evidenceCount<=task.evidenceIds.length &&
        Number.isSafeInteger(mark.actionCount) && mark.actionCount>=0 && mark.actionCount<=(task.actions?.length ?? 0),
        409,'CHAT_RESUME','Punto di ripresa non valido.');
    const actions = (task.actions ?? []).slice(0,mark.actionCount);
    const steps = new Map(actions.map((a,i)=>[a.evidenceId,{action:a,step:i+1}]));
    const operations = (run.operations ?? []).filter(op=>op.taskId===task.id);
    const effects = new Map(operations.map(op=>[op.digest,op]));
    const statuses = new Map(operations.map(op=>[op.id,op]));
    const receipts = task.evidenceIds.slice(0,mark.evidenceCount).map(key=>{
        const proof = read(key);
        const origin = proof?.details?.action as Partial<ActionScope>|undefined;
        assert(proof && proof.id===key && proof.projectId===run.projectId && proof.runId===run.id && proof.taskId===task.id &&
            (proof.ownerId===undefined || proof.ownerId===run.ownerId) &&
            (!origin || Object.entries({runId:run.id,taskId:task.id,ownerId:run.ownerId,serverId:run.spec?.serverId,...scope})
                .every(([name,value])=>origin[name as keyof ActionScope]===undefined || origin[name as keyof ActionScope]===value)),
            409,'CHAT_RESUME','Una ricevuta non appartiene più a questo turno o alla destinazione corrente.');
        return proof;
    });
    // Keep every proof addressable but never make a receipt index index
    // itself on the next resume. The page offsets of original work stay stable.
    const work = receipts.filter(proof=>!proof.details?.chatEvidenceIndex);
    const index = work.map(proof=>{
        const entry=steps.get(proof.id);
        const op=typeof proof.details?.operationId==='string' ? statuses.get(proof.details.operationId) : undefined;
        const invocation=entry?.action.invocation ?? entry?.action.terminal?.command ?? op?.label;
        return {step:entry?.step,evidenceId:proof.id,tool:brief(proof.title,100),
            status:op?.reconciliation?.outcome ?? (proof.details?.approvalExpired ? 'expired' : op?.state) ??
                (proof.details?.actionRejected ? 'not_executed' : proof.details?.denied ? 'denied' : proof.ok ? 'succeeded' : 'failed'),
            effect:op?.kind,invocation:invocation && brief(invocation,220)};
    });
    const byId = new Map(receipts.map(proof=>[proof.id,proof]));
    const draft=mark.partialText && visibleToolText(mark.partialText);
    const context = {
        taskId:task.id, actionCount:mark.actionCount, evidenceCount:receipts.length, lastReceipt:index.at(-1),
        reason:mark.reason && brief(mark.reason,360),
        partialAnswer:draft && draft.length>2400 ? draft.slice(0,600)+'\n[…]\n'+draft.slice(-1800) : draft,
        // Select newest results first and preserve effects even in long tasks.
        observations:index.flatMap((item,i)=>i>=index.length-12 || item.effect ? [{...item,
            ...(i>=index.length-6 && {recordedResult:currentReceiptDetails(work[i]!,900)})}] : []).slice(-40)
    };
    return {
        receipts,context,byId,
        // A rejected proposal is not an executed tool. It must not extend
        // the registry of a text or web turn with no actual observations.
        hasObservations:work.some(proof=>!proof.details?.actionRejected),
        priorEffect:(proposal:PreparedAction)=>proposal.effect && (effects.get(proposal.digest) ?? effects.get(proposal.legacyDigest)),
        query(args:Record<string,unknown>) {
            if (args.evidenceId!==undefined) {
                const proof = typeof args.evidenceId==='string' && byId.get(args.evidenceId);
                assert(proof,404,'TURN_EVIDENCE','Ricevuta non disponibile in questo turno.');
                return currentReceiptDetails(proof,2200);
            }
            const start = args.cursor===undefined ? 0 :
                typeof args.cursor==='string' && /^(?:0|[1-9]\d*)$/.test(args.cursor) ? Number(args.cursor) : NaN;
            assert(Number.isSafeInteger(start) && start>=0 && start<index.length,404,'TURN_EVIDENCE','Pagina di ricevute non disponibile.');
            const end = start+16;
            return {total:index.length,receipts:index.slice(start,end),nextCursor:end<index.length ? String(end) : undefined};
        }
    };
}

export type ChatContinuationContext = NonNullable<ReturnType<typeof chatContinuation>>['context'];
