import type { RunOperation } from '../contracts.ts';
import type { PreparedAction } from './action-kernel.ts';

/** A different call ID, checksum spelling or explicit default destination
 * cannot re-open the decision to write a refused file in the same task. */
export function refusedTransfer(operations:RunOperation[]|undefined,taskId:string,action:PreparedAction,workspace:string|undefined) {
    if (action.call.name!=='download_file') return;
    return operations?.find(op=>op.taskId===taskId && op.state==='denied' &&
        (op.digest===action.digest || op.digest===action.legacyDigest ||
         !!op.download && op.download.workspace===workspace && op.download.request.path===action.arguments.path));
}

/** A tool response can have been compacted during a long wait. Preserve
 * actual outcomes without promoting a filename or remote text to instructions. */
export function transferOutcomes(operations:RunOperation[]|undefined,taskId:string) {
    const files=operations?.filter(op=>op.taskId===taskId && op.download);
    if (!files?.length) return '';
    const counts=new Map<string,number>();
    for (const op of files) {
        const outcome=op.approvalExpired ? 'expired' : op.state==='succeeded' && !op.evidenceId ? 'unverified' : op.state;
        counts.set(outcome,(counts.get(outcome)??0)+1);
    }
    return 'Download attempts in this task: '+JSON.stringify(Object.fromEntries(counts))+
        '. Report the actual results separately. An expired proposal never started. A failed or denied attempt does not prove a file is missing. Check current file evidence before claiming completion.';
}
