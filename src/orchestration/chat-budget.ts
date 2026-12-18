import type { AgentTask, Run } from '../contracts.ts';
import type { Orchestrator } from '../orchestrator.ts';
import type { ChatLimits, TeamProfile } from '../team-contracts.ts';

// A direct chat can use many serial tool rounds. A mission has a separate
// budget shared by the planner, workers and reviewer. Neither is a context window.
const multiDay: ChatLimits = {
    maxDurationMs: 7 * 24 * 60 * 60 * 1000,
    maxModelCalls: 32_768,
    maxOutputTokens: 67_108_864
};

/** Re-evaluated for each message, including follow-ups in existing chats.
 * A deliberately configured project policy remains an upper bound. */
export function chatLimits(profile?: TeamProfile): ChatLimits {
    if (profile?.source !== 'configured') return { ...multiDay };
    const { maxDurationMs, maxModelCalls, maxOutputTokens } = profile.limits;
    return {
        maxDurationMs: Math.min(maxDurationMs, multiDay.maxDurationMs),
        maxModelCalls: Math.min(maxModelCalls, multiDay.maxModelCalls),
        maxOutputTokens: Math.min(maxOutputTokens, multiDay.maxOutputTokens)
    };
}

/** Apply the new default to pre-upgrade chat turns only at explicit resume.
 * Keep the original receipts and cumulative usage, including prior renewals.
 * An exhausted dimension can renew once per explicit resume. */
export function resumedChatBudget(run: Run, profile?: TeamProfile): Run['budget'] {
    const old = run.budget;
    const captured = chatLimits(run.spec?.teamProfile);
    const current = chatLimits(profile);
    const inherited = old.maxDurationMs === undefined && run.spec?.teamProfile?.source !== 'configured';
    const allowance = (used: number, ceiling: number, limit: number, minimum: number) => {
        // The historical cap can be 128, 512 or a previously extended default.
        const effective = inherited ? Math.max(ceiling, limit) : ceiling;
        if (effective - used < minimum) return used + limit;
        return Math.min(effective, used + limit);
    };
    return {
        ...old,
        maxDurationMs: Math.min(old.maxDurationMs ?? captured.maxDurationMs, captured.maxDurationMs, current.maxDurationMs),
        maxModelCalls: allowance(old.callsUsed, old.maxModelCalls, Math.min(captured.maxModelCalls, current.maxModelCalls), 1),
        maxOutputTokens: allowance(old.outputTokensUsed, old.maxOutputTokens, Math.min(captured.maxOutputTokens, current.maxOutputTokens), 128)
    };
}

/** Keep a final answer available to the parent. Callers must reserve
 * synchronously after this check. Charges for other agents are already
 * in run.budget, but native web calls hold output separately until settled. */
export function availableToolBudget(host:Orchestrator,run:Run,task:AgentTask) {
    const {budget,taskCallReservations={}}=run;
    const owner=task.id===run.checkpoint?.reviewTaskId ? '$review' : task.id;
    const other=Object.entries(taskCallReservations).reduce((sum,[key,value])=>key===owner ? sum : sum+value,0);
    const reserved=host.outputReservations.get(run.id)??0;
    return {
        calls:Math.max(0,budget.maxModelCalls-budget.callsUsed-other-1),
        outputTokens:Math.max(0,budget.maxOutputTokens-budget.outputTokensUsed-reserved-other*128-256)
    };
}
