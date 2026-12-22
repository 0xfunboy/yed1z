import type { Run } from '../contracts.ts';

/** Expired scheduler waits and busy replies from an engine describe the
 * same contention. Never treat missing telemetry or quarantine as progress. */
export function isAdmissionContention(code?:string):boolean {
    return code==='QUEUE_TIMEOUT' || code==='EXTERNAL_BUSY' || code==='LIFECYCLE_BUSY' || code==='RESIDENCY_WAIT';
}

/** Availability only. The coordinator verifies the actor, transcript and execution scope again. */
export function chatCanResume(run:Run):boolean {
    if (run.mode !== 'chat' || run.spec?.terminal?.kind === 'trash') return false;
    if (run.operations?.some(op=>!['succeeded','failed','reconciled','denied'].includes(op.state))) return false;
    if (run.status === 'paused' || run.status === 'interrupted') return true;
    // A long tool history can fill a model's window. Resume can replace it
    // with an evidence index, but cannot shrink an oversized initial request.
    if (run.status === 'failed' && run.errorCode === 'CONTEXT') return !!run.tasks.at(-1)?.evidenceIds?.length;
    if (run.status !== 'failed') return false;
    // Older adapters saved only their fixed, public HTTP/CLI message. Never
    // infer a quota from assistant text, command output or an arbitrary error.
    if (!run.errorCode) return /^(?:(?:Codex|Claude Code) ha raggiunto un limite del provider\.|(?:Provider|Ollama) returned HTTP 429[.:])/u.test(run.error ?? '');
    return isAdmissionContention(run.errorCode) ||
        ['TOOL_LIMIT','BUDGET','MODEL_STREAM_INCOMPLETE','MODEL_IDLE_TIMEOUT','OUTPUT_LIMIT','INFERENCE_INTERRUPTED',
            'QUOTA','QUOTA_RESERVE','429','INCLUDED_USAGE_ONLY','MODEL_CAPACITY','LOAD_UNAVAILABLE'].includes(run.errorCode);
}

export function chatResumeNeedsBudget(run:Run):boolean {
    const b=run.budget;
    return b.callsUsed >= b.maxModelCalls || b.maxOutputTokens - b.outputTokensUsed < 128;
}
