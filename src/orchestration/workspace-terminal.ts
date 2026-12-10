import type { AgentTask, Project, Run, RunSpec, User } from '../contracts.ts';
import { acquireWorkspace, agentCommandRecipes, execute, executeTool } from '../execution/index.ts';
import type { ExecutionResult, ExecutionTarget } from '../execution/types.ts';
import { sha256 } from '../execution/workspace.ts';
import type { WorkspaceTerminalRequest } from '../shared/terminal-request.ts';
import { AppError, assert } from '../util.ts';
import { currentActor } from './authority.ts';
import type { Orchestrator } from '../orchestrator.ts';
import { uncertainCodes } from './policy.ts';

type TerminalSpec = NonNullable<RunSpec['terminal']>;

export function resolveTerminalRequest(request: WorkspaceTerminalRequest, target: ExecutionTarget, project: Project, editorRoot: boolean): TerminalSpec {
    if (request.kind === 'inspect') return request;
    const recipes = editorRoot || target.kind === 'editor' ? [] : agentCommandRecipes(target);
    const isTest = /(?:^|[-_ \t])(?:test|tests|pytest|vitest|jest)(?=$|[-_ \t])/iu;
    let matches = request.tests
        ? recipes.filter(recipe => recipe.verification && isTest.test(recipe.argv.join(' ')))
        : recipes.filter(recipe => recipe.id === request.command || recipe.argv.join(' ') === request.command);
    if (request.tests && matches.length > 1) {
        const configured = matches.filter(recipe => project.verifyRecipeIds.includes(recipe.id));
        if (configured.length) matches = configured;
    }
    assert(matches.length > 0, 409, 'TERMINAL_COMMAND_UNAVAILABLE', recipes.length
        ? `Il comando non è autorizzato per questa cartella. Comandi configurati: ${recipes.map(recipe => recipe.id).join(', ')}.`
        : 'Questa cartella non ha comandi configurati. Un operatore può aggiungerli sul runner associato.');
    assert(matches.length === 1, 409, 'TERMINAL_COMMAND_AMBIGUOUS',
        `Indica quale comando eseguire: ${matches.map(recipe => recipe.id).join(', ')}.`);
    const recipe = matches[0]!;
    return { kind:'recipe', recipeId:recipe.id, timeoutMs:recipe.timeoutMs ?? 90_000 };
}

export async function executeWorkspaceTerminal(this: Orchestrator, user: User, project: Project, run: Run, task: AgentTask, signal: AbortSignal) {
    const terminal = run.spec!.terminal!;
    const target = this.target(project);
    const workspace = project.workspace ?? '.';
    const authorize = async () => {
        signal.throwIfAborted();
        const actor = currentActor(this.store, user.id, { projectId: run.projectId, trustedExecution: terminal.kind === 'recipe' });
        const liveProject = this.store.projectFor(actor, run.projectId);
        if (!run.spec?.editorWorkspace?.windowRoot) assert(liveProject.targetId === project.targetId && liveProject.workspace === project.workspace,
            409,'WORKSPACE_CHANGED','La cartella del progetto è cambiata dopo l’invio.');
        await this.assertEditorWorkspace(actor, project, run, signal);
        if (terminal.kind === 'recipe') {
            assert(run.spec?.definitionDigest === this.definitionDigest(project), 409,'CONFIG_CHANGED','La configurazione del terminale è cambiata. Invia di nuovo il comando.');
            await this.assertWorkspaceWritable(project);
        }
    };
    const record = (result: ExecutionResult, label: string, operationId?: string) => {
        const receipt = result.evidence.find(entry => entry.terminal)?.terminal;
        if (result.ok) assert(receipt, 502, 'TERMINAL_RECEIPT_MISSING', 'Il runner non ha restituito una prova verificabile del comando.');
        const output = receipt?.output ?? (result.denied ? 'Comando non approvato. Nessun comando è stato eseguito.' : result.output);
        const action = { title: receipt?.command ?? label, kind: 'command' as const,
            status: result.denied ? 'denied' : result.ok ? 'succeeded' : 'failed', terminal: receipt };
        (task.actions ??= []).push(action);
        const proof = this.evidence(run, task, 'tool', label, result.ok, output, {
            terminal:true, execution:result.evidence, operationId, denied:result.denied, exitCode:receipt?.exitCode
        });
        return {ok:result.ok, denied:result.denied, output, proof};
    };
    run.phase = terminal.kind === 'inspect' ? 'Lettura del terminale' : 'Esecuzione comando';
    this.save(run);
    await authorize();
    if (terminal.kind === 'inspect') {
        const result = await execute({ target, workspace, operation:{kind:'inspect-terminal',inspection:terminal.inspection},
            signal, approve:async()=>false, assertReadable:authorize });
        await authorize();
        return record(result, terminal.inspection === 'directory' ? 'Cartella di lavoro (pwd)' : 'Spazio disponibile (df -h .)');
    }

    const release = await acquireWorkspace(target, workspace, signal);
    try {
        await authorize();
        await this.captureResource(project, run);
        const recipe = agentCommandRecipes(target).find(item => item.id === terminal.recipeId);
        assert(recipe, 409, 'TERMINAL_COMMAND_UNAVAILABLE', 'Il comando configurato è stato rimosso.');
        const label = recipe.label;
        const call = { id:task.id + '-terminal', name:'run_command', arguments:JSON.stringify({recipeId:recipe.id}) };
        const operation = this.beginOperation(run, task, 'command', label, sha256(JSON.stringify([run.spec?.definitionDigest, recipe.id])));
        // The peer is the node that executes the command. An automatic grant
        // must never authorize argv or a working directory different from the
        // configured definition used to select the command.
        const expected = `Target: ${target.id}\nWorkspace: ${workspace}\nRecipe: ${recipe.id}\nArgv: ${JSON.stringify(recipe.argv)}\nDirectory: ${recipe.cwd ?? '.'}`;
        try {
            const result = await executeTool(call, { target, workspace, signal, operationId:operation.id, assertWritable:authorize,
                approve: async proposed => {
                    if (proposed.kind !== 'command' || proposed.detail !== expected || proposed.digest !== sha256(expected))
                        throw new AppError(409, 'TERMINAL_RECIPE_CHANGED', 'Il comando configurato sul runner è diverso da quello richiesto.');
                    return this.approveExecution(run, task, proposed, signal, operation, call);
                },
                onEvent: event => this.emit(run, 'tool.status', event.message, {operationId:operation.id}, task.id) });
            const recorded = record(result, label, operation.id);
            const uncertain = result.evidence.some(entry => entry.cancelled || entry.timedOut);
            this.finishOperation(run, operation, uncertain ? 'uncertain' : result.denied ? 'denied' : result.ok ? 'succeeded' : 'failed', recorded.proof.id);
            if (uncertain) throw new AppError(409, 'EXECUTION_UNCERTAIN', 'Il terminale è stato interrotto. Verifica l’esito prima di ripetere il comando.');
            return recorded;
        } catch (error) {
            if (operation.finishedAt) throw error;
            const uncertain = operation.state === 'running' || uncertainCodes.has(String((error as {code?:string})?.code));
            this.finishOperation(run, operation, uncertain ? 'uncertain' : 'failed');
            if (uncertain && !uncertainCodes.has(String((error as {code?:string})?.code)))
                throw new AppError(409, 'EXECUTION_UNCERTAIN', 'L’esito del comando non è confermato. Verifica la cartella prima di ripetere il comando.');
            throw error;
        }
    } finally { release(); }
}
