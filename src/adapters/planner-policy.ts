import { AppError } from '../util.ts';

/** ACP may execute local tools while composing its answer, including commands covered
 * by persisted rules. A serial writing assignment can be prepared without starting it. */
export function serialDeliveryPlan(goal: string, expectsFiles: boolean, feedback: string): string {
    const choice = goal.normalize('NFKC').toLowerCase();
    const explicitTeam = /\b(?:researcher|research agent|ricercator[ei]|analista|designer|architect|architetto|parallel[io]?|parallelamente|in parallel|multiple agents|multi-agent|più agenti)\b/u;
    const multiTask = /\b(?:[2-9]\d*|1\d+|due|tre|quattro|cinque|two|three|four|five|multiple|several|diversi|più)\s+(?:(?:task|attività)\s+)?(?:task|tasks|attività|agent[ies]*|coder[s]?|writer[s]?|sviluppator[ei]|revisor[ei]|reviewers?)\b/u;
    const modelPlan = /\b(?:pianific\w*|planner|planning)\s+(?:con|with|usando|using|tramite)\s+(?:il modello |the model )?(?:antigravity|flash|gemini|claude|opus|sonnet)\b/u;
    if (!expectsFiles || explicitTeam.test(choice) || multiTask.test(choice) || modelPlan.test(choice)) {
        throw new AppError(409, 'PLANNER_CAPABILITY', 'Per questo piano scegli un orchestratore HTTP con risposta strutturata o Codex. Il coordinator può assegnare direttamente una consegna a un solo agente di scrittura con revisione e verifiche.');
    }
    const instruction = 'Realizza tutti i file e i documenti richiesti nell’obiettivo utente. Rispetta ambito, vincoli e permessi e lascia la verifica finale al controller.'
        + (feedback ? '\nFeedback della precedente iterazione:\n' + feedback.slice(-8500) : '');
    return JSON.stringify({ tasks: [{ id: 'deliver', title: 'Prepara i file richiesti', role: 'coder', instruction, dependsOn: [] }] });
}
