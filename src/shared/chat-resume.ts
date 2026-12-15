import type { Run } from '../contracts.ts';

/** Availability only. The coordinator verifies the actor, transcript and execution scope again. */
export function chatCanResume(run:Run):boolean {
    if (run.mode !== 'chat' || run.spec?.terminal?.kind === 'trash') return false;
    if (run.operations?.some(op=>!['succeeded','failed','reconciled','denied'].includes(op.state))) return false;
    if (run.status === 'paused' || run.status === 'interrupted') return true;
    // A long tool history can fill a model's window. Resume can replace it
    // with an evidence index, but cannot shrink an oversized initial request.
    if (run.status === 'failed' && run.errorCode === 'CONTEXT') return !!run.tasks.at(-1)?.evidenceIds?.length;
    return run.status === 'failed' && ['TOOL_LIMIT','BUDGET','MODEL_STREAM_INCOMPLETE','MODEL_IDLE_TIMEOUT','OUTPUT_LIMIT','INFERENCE_INTERRUPTED']
        .includes(run.errorCode ?? '');
}

export function chatResumeNeedsBudget(run:Run):boolean {
    const b=run.budget;
    return b.callsUsed >= b.maxModelCalls || b.maxOutputTokens - b.outputTokensUsed < 128;
}
