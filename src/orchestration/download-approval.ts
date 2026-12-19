import { isDeepStrictEqual } from 'node:util';
import type { Approval, Run, RunOperation, User } from '../contracts.ts';
import { downloadApproval, downloadPolicy } from '../execution/download.ts';
import type { ExecutionApproval, ExecutionTarget } from '../execution/types.ts';
import type { Orchestrator } from '../orchestrator.ts';
import { canRunAccess } from '../run-access.ts';

/** Grant one runner challenge for one approved file. The decision must arrive
 * within the human window. A long transfer ahead of this file does not use up
 * that window again. Recheck the approver's current authority at handoff. */
export function consumeDownloadApproval(host:Orchestrator,run:Run,op:RunOperation,target:ExecutionTarget,proposal:ExecutionApproval) {
    const intent=op.download;
    if (!intent?.queued || op.state!=='dispatched' || op.kind!=='write' || op.approvalIds?.length!==1 ||
        intent.request.policyDigest!==downloadPolicy(target) ||
        !isDeepStrictEqual(proposal,downloadApproval(target,intent.workspace,intent.request))) return false;
    const a=host.store.get<Approval>('approval',op.approvalIds[0]);
    if (!a || a.status!=='approved' || a.kind!=='write' || a.runId!==run.id || a.ownerId!==run.ownerId ||
        a.projectId!==run.projectId || a.taskId!==op.taskId || a.operationId!==op.id || a.consumedByOperationId ||
        a.digest!==proposal.digest || a.detail!==proposal.detail || a.title!==proposal.title ||
        !a.decidedAt || !(Date.parse(a.decidedAt)<Date.parse(a.expiresAt))) return false;
    const actor=a.decidedBy && host.store.get<User>('user',a.decidedBy);
    if (!actor || !canRunAccess(host.store,actor,run,'approve')) return false;
    host.store.transaction(()=>{
        host.store.put('approval',{...a,consumedByOperationId:op.id});
        delete intent.queued;
        host.updateOperation(run,op,'running');
    });
    return true;
}
