import type { ExecutionEvidence } from './types.ts';

/** A terminal reply binds a stopped server process, never the state of files
 * it touched. A recipe, a printed message or an arbitrary scope is insufficient. */
export function confirmedProcessStop(entries: ExecutionEvidence[] | undefined, targetId: string | undefined,
    workspace: string | undefined, operationId: string,nativeServer=false): ExecutionEvidence | undefined {
    const e=entries?.[0];
    if (!targetId || !operationId || entries?.length!==1 || e?.kind!=='process' || e.uncertain ||
        e.operationId!==operationId || e.targetId!==targetId || e.workspace!==(workspace || '.') ||
        (nativeServer ? e.serverStopConfirmed!==true : e.sandboxStopConfirmed!==true) || e.recipeId || !(e.timedOut===true || e.cancelled===true) ||
        !e.terminal?.command || !e.terminal.cwd || e.terminal.exitCode!==e.exitCode ||
        !(Number.isInteger(e.exitCode) || e.exitCode===null && !!e.signal) ||
        !(Date.parse(e.finishedAt)>=Date.parse(e.startedAt))) return;
    return e;
}
