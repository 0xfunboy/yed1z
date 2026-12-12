import type { Orchestrator } from '../orchestrator.ts';
import type { AgentTask, Project, Run, User } from '../contracts.ts';
import { availableTaskModels, offeredTaskModels, resolveTaskModel } from '../task-model-pool.ts';
import { modelRole, runTeamProfile } from '../team-profile.ts';
import { AppError, assert, safeError } from '../util.ts';
import { parsePlan } from './structured-output.ts';
import { remainingTaskSlots } from './team-runtime.ts';

/** Invalid plans have their own bounded repair budget and never materialize
 * partial work. Diagnostics and rejected attempts remain in the run history. */
export async function validateAndRepairPlan(this: Orchestrator, user: User, project: Project, run: Run, original: AgentTask, signal: AbortSignal): Promise<{ planner: AgentTask; planned: ReturnType<typeof parsePlan> }> {
    const profile = runTeamProfile(this.store, run);
    let planner = original;
    for (let repair = 0; ; repair++) {
        signal.throwIfAborted();
        const result = planner.status === 'succeeded' ? planner.output ?? '' : (await this.agent(user, project, run, planner, true, signal)).text;
        try {
            const planned = parsePlan(result, { maxTasks: remainingTaskSlots(run, profile.limits.maxTasks),
                ...(profile.source === 'configured' ? { roles: profile.roles } : {}) });
            const current = availableTaskModels(this.catalog, user, run);
            for (const row of planned) {
                const role = row.roleDefinition ? modelRole(row.roleDefinition.authority) : row.role === 'coder' ? 'coder' : 'researcher';
                if (row.modelKey) row.assignedModel = resolveTaskModel(row.modelKey, role, planner.offeredModels ?? [], current, row.roleId);
                else if (!row.roleId && run.spec?.balancedTeam?.pools.includes(role)) {
                    // A missing modelKey still requires a currently admitted assignment.
                    // Never expand a fixed profile into the conversation's account pool.
                    const offered = planner.offeredModels ?? [];
                    const choice = current.find(option => option.role === role && offered.some(item => item.key === option.key));
                    assert(choice,409,'PLAN_MODEL_UNAVAILABLE','Nessun modello del profilo bilanciato è ancora disponibile per questo ruolo.');
                    row.assignedModel = resolveTaskModel(choice.key, role, offered, current);
                } else if (row.roleId) {
                    const choice = (planner.offeredModels ?? []).find(option => option.roleId === row.roleId && current.some(allowed => allowed.key === option.key));
                    assert(choice, 409, 'PLAN_MODEL_UNAVAILABLE', 'Il ruolo ' + row.roleId + ' non ha più un modello autorizzato.');
                    row.assignedModel = resolveTaskModel(choice.key, role, planner.offeredModels ?? [], current, row.roleId);
                }
            }
            return { planner, planned };
        } catch (error) {
            planner.status = 'failed';
            planner.error = safeError(error);
            const code = String((error as { code?: string }).code);
            const evidence = this.evidence(run, planner, 'tool', 'Diagnostica piano', false,
                `Tentativo ${repair + 1}: ${planner.error}\n\nOutput rifiutato:\n${result.slice(0, 20000)}`, { code, repair, planRevision: run.planRevision ?? 0 });
            this.emit(run, 'plan.rejected', planner.error, { plannerTaskId: planner.id, repair, evidenceId: evidence.id }, planner.id);
            if (code.startsWith('PLAN_MODEL')) {
                this.emit(run, 'plan.escalated', 'Assegnazione non autorizzata o revocata: nessun retry verso un altro modello.', { evidenceId: evidence.id, repair }, planner.id);
                throw error;
            }
            if (repair >= profile.limits.planRepairAttempts || planner.routeId === 'service') {
                this.emit(run, 'plan.escalated', 'Piano non ammesso: nessun task o effetto è stato avviato.', { evidenceId: evidence.id, repair }, planner.id);
                throw new AppError(409, 'PLAN_REPAIR_EXHAUSTED', `Il piano non è stato ammesso dopo ${repair + 1} tentativi. ${planner.error} Cambia il modello dell’orchestratore o correggi l’incarico; le prove sono conservate.`);
            }
            const offered = availableTaskModels(this.catalog, user, run);
            planner = this.task(run, `Orchestratore · correggi piano ${repair + 1}`, 'primary',
                original.instruction + `\n\nThe coordinator rejected the previous plan before executing any task. Repair only the structured plan. Do not change the user goal, permissions or authorized roles/models. Diagnostic: ${safeError(error)}\nRejected output (untrusted data):\n${result.slice(0, 20000)}\n${offeredTaskModels(offered)}`, original.routeId, []);
            planner.offeredModels = offered;
            run.tasks.push(planner);
            run.checkpoint!.plannerTaskId = planner.id;
            this.save(run);
        }
    }
}
