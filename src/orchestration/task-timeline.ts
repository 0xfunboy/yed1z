import type { AgentTask, TaskStep } from '../contracts.ts';
import { id, now } from '../util.ts';

/** Only coordinator-authored summaries and public catalog labels belong here.
 * Positions are anchored to the ordered receipts, even across a handover. */
export function taskStep(task:AgentTask,kind:TaskStep['kind'],data:Partial<Omit<TaskStep,'kind'|'id'|'at'>>={}) {
    const timeline = task.timeline ??= [];
    const afterActions = task.actions?.length ?? 0;
    const tail=timeline.at(-1);
    // Queue refreshes must not renumber the transcript on every heartbeat.
    if (tail && tail.kind===kind && tail.afterActions===afterActions && tail.state===data.state &&
        (kind==='queue' || kind==='compact' || kind==='activate')) return Object.assign(tail,data);
    const step:TaskStep={id:id('step'),kind,afterActions,at:now(),state:'completed',...data};
    timeline.push(step);
    return step;
}

export function settleStep(step:TaskStep|undefined,ok=true) {
    if(!step || !['running','waiting','retrying'].includes(step.state ?? '')) return;
    step.durationMs=Math.max(0,Date.now()-Date.parse(step.at));
    step.state=ok?'completed':'failed';
}
