import { assertFullAccess } from '../full-access.ts';
import path from 'node:path';
import { terminalReceipt, toolExcerpt, workspaceInvocation } from '../shared/turn-trace.ts';
import { isFileObservation } from '../execution/file-changes.ts';
import { EXPIRED_APPROVAL_MESSAGE } from '../execution/approval-window.ts';
import type { AgentTask, ChatMessageAction, Project, Run, RunSpec, User } from '../contracts.ts';
import { acquireWorkspace, agentCommandRecipes, execute, executeTool } from '../execution/index.ts';
import type { ExecutionResult, ExecutionTarget } from '../execution/types.ts';
import { sha256 } from '../execution/workspace.ts';
import { workbenchProtectedPath } from '../execution/workbench-fs.ts';
import type { WorkspaceTerminalRequest } from '../shared/terminal-request.ts';
import { AppError, assert, id, safeError } from '../util.ts';
import { proposedCommand, workspaceActionResult } from './workspace-tool-trace.ts';
import { currentActor } from './authority.ts';
import type { Orchestrator } from '../orchestrator.ts';
import type { DirectoryListing, WorkbenchEntryIdentity, WorkbenchTrashResult } from '../workbench-types.ts';
import { uncertainCodes } from './policy.ts';

type TerminalSpec = NonNullable<RunSpec['terminal']>;

export function resolveTerminalRequest(request: WorkspaceTerminalRequest, target: ExecutionTarget, project: Project, editorRoot: boolean): TerminalSpec {
    if (request.kind === 'inspect') return request;
    if (request.kind === 'trash') {
        const directory = target.editorPath ?? path.posix.resolve(target.workspaceRoot, project.workspace ?? '.');
        const paths = /^[a-z]:\\/iu.test(directory) ? path.win32 : path.posix;
        const relative = paths.relative(directory, paths.resolve(directory, request.path)).split(paths.sep).join('/');
        assert(relative && relative !== '..' && !relative.startsWith('../') && !paths.isAbsolute(relative) &&
            !request.path.split(/[\\/]/u).includes('..') && !workbenchProtectedPath(relative),
            403,'WORKSPACE_PATH','Scegli un file o una sottocartella nella destinazione di lavoro corrente.');
        return {...request,path:relative};
    }
    const recipes = editorRoot || target.kind === 'editor' ? [] : agentCommandRecipes(target);
    const isTest = /(?:^|[-_ \t])(?:test|tests|pytest|vitest|jest)(?=$|[-_ \t])/iu;
    let matches = request.tests
        ? recipes.filter(recipe => recipe.verification && isTest.test(recipe.argv.join(' ')))
        : recipes.filter(recipe => recipe.id === request.command || recipe.argv.join(' ') === request.command);
    if (request.tests && matches.length > 1) {
        const configured = matches.filter(recipe => project.verifyRecipeIds.includes(recipe.id));
        if (configured.length) matches = configured;
    }
    assert(matches.length > 0, 409, 'TERMINAL_COMMAND_UNAVAILABLE', target.kind==='editor'
        ? 'Per eseguire comandi su Questo PC verifica l’estensione aggiornata, la finestra attendibile e la cartella della chat. Ricollega VS Code e controlla i permessi di esecuzione.'
        : recipes.length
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
        const actor = currentActor(this.store, user.id, { projectId: run.projectId, trustedExecution: terminal.kind !== 'inspect' });
        const liveProject = this.assertRunScope(actor,this.store.projectFor(actor,run.projectId),run);
        if (terminal.kind === 'trash') assert(actor.role === 'admin' || liveProject.ownerId === actor.id,
            403,'PROJECT_OWNER','Il cestino è disponibile al proprietario del progetto e agli amministratori.');
        if (!run.spec?.editorWorkspace?.windowRoot) assert(liveProject.targetId === project.targetId && liveProject.workspace === project.workspace,
            409,'WORKSPACE_CHANGED','La cartella del progetto è cambiata dopo l’invio.');
        await this.assertEditorWorkspace(actor, project, run, signal);
        if (terminal.kind !== 'inspect') {
            assert(run.spec?.definitionDigest === this.definitionDigest(project), 409,'CONFIG_CHANGED','La configurazione del terminale è cambiata. Invia di nuovo il comando.');
            await this.assertWorkspaceWritable(project);
        }
    };
    const progressOffset = task.reasoningSummary?.text.length ?? 0;
    const start = (action: ChatMessageAction) => {
        (task.actions ??= []).push(action);
        this.save(run);
    };
    const record = (action: ChatMessageAction, result: ExecutionResult, label: string, operationId?: string, expired=false) => {
        if (expired) result = {...result,output:EXPIRED_APPROVAL_MESSAGE};
        const trace = workspaceActionResult('run_command', result);
        const receipt = trace.terminal;
        if (result.ok) assert(receipt, 502, 'TERMINAL_RECEIPT_MISSING', 'Il runner non ha restituito una prova verificabile del comando.');
        const output = receipt?.output ?? (result.denied && !expired ? 'Comando non approvato. Nessun comando è stato eseguito.' : result.output);
        const uncertain = result.evidence.some(entry => entry.cancelled || entry.timedOut);
        action.status = uncertain ? 'uncertain' : expired ? 'expired' : result.denied ? 'denied' : result.ok ? 'succeeded' : 'failed';
        action.title = receipt?.command ?? label;
        Object.assign(action, trace);
        if (receipt) delete action.proposedCommand;
        const changes = result.data as { fileChanges?:unknown; fileChangesTruncated?:boolean } | undefined;
        const missingChanges = terminal.kind === 'recipe' && !result.denied && !Array.isArray(changes?.fileChanges);
        const proof = this.evidence(run, task, 'tool', label, result.ok, output, {
            ...(missingChanges ? {fileChangesUnavailable:true} : {}),
            ...(Array.isArray(changes?.fileChanges) ? {fileChanges:changes.fileChanges.filter(isFileObservation),fileChangesTruncated:changes.fileChangesTruncated} : {}),
            terminal:true, execution:result.evidence, operationId, denied:result.denied, ...(expired && {approvalExpired:true}), exitCode:receipt?.exitCode
        });
        action.evidenceId = proof.id;
        return {ok:result.ok, denied:result.denied, output, proof};
    };
    run.phase = terminal.kind === 'inspect' ? 'Lettura del terminale' : terminal.kind === 'trash' ? 'Sposta nel cestino' : 'Esecuzione comando';
    this.save(run);
    await authorize();
    if (terminal.kind === 'inspect') {
        const label = terminal.inspection === 'entries' ? 'Elenco cartella (filesystem)'
            : terminal.inspection === 'directory' ? 'Cartella di lavoro (pwd)' : 'Spazio disponibile (df -h .)';
        const action: ChatMessageAction = {id:id('act'), title:label, kind:'command', progressOffset, status:'running',
            invocation:terminal.inspection === 'entries' ? workspaceInvocation('browse-directory',{path:'.'})
                : workspaceInvocation('inspect-terminal',{inspection:terminal.inspection})};
        start(action);
        try {
            if (terminal.inspection === 'entries') {
                const result = await execute({target,workspace,signal,operation:{kind:'browse-directory',path:'.'},
                    assertReadable:authorize,approve:async()=>false});
                await authorize();
                if (!result.ok) return record(action, result, label);
                const listing = result.data as DirectoryListing | undefined;
                assert(listing && typeof listing.path === 'string' && Array.isArray(listing.entries),
                    502,'TERMINAL_RECEIPT_MISSING','Il runner non ha restituito le voci della cartella.');
                const visible = project.serverConversationHome ? this.workbench.filterPrivateEntries(user,target,listing) : listing;
                const output = visible.entries.filter(item => !item.name.startsWith('.')).map(item =>
                    (/[\x00-\x1f\x7f]/u.test(item.name) ? JSON.stringify(item.name) : item.name) + (item.kind === 'directory' ? '/' : '')).join('\n');
                const receipt = terminalReceipt(label,listing.path,output,!!listing.nextCursor);
                const observation = result.evidence.find(entry => entry.kind === 'browse-directory');
                assert(observation,502,'TERMINAL_RECEIPT_MISSING','Manca la ricevuta della lettura della cartella.');
                return record(action, {...result,output,evidence:[{...observation,terminal:receipt}]},label);
            }
            const result = await execute({ target, workspace, operation:{kind:'inspect-terminal',inspection:terminal.inspection},
                signal, approve:async()=>false, assertReadable:authorize });
            await authorize();
            return record(action, result, label);
        } catch (error) {
            action.status = signal.aborted ? 'cancelled' : 'failed';
            throw error;
        }
    }

    const release = await acquireWorkspace(target, workspace, signal);
    try {
        await authorize();
        await this.captureResource(project, run);
        if (terminal.kind === 'trash') {
            const observed = await execute({target,workspace,signal,operation:{kind:'inspect-workbench-entry',path:terminal.path},
                assertReadable:authorize,approve:async()=>false});
            const item = observed.data as WorkbenchEntryIdentity | undefined;
            assert(observed.ok && item?.kind === terminal.entryKind && /^[a-f0-9]{64}$/u.test(item.identity),
                409,'WORKSPACE_ENTRY','Il runner non ha trovato una voce del tipo richiesto nella cartella di lavoro.');
            await authorize();
            const label = 'Sposta nel cestino';
            const operation = this.beginOperation(run,task,'write',label,sha256(JSON.stringify([run.spec?.definitionDigest,item.identity])),undefined,'trash');
            const action: ChatMessageAction = {id:operation.id,title:label,kind:'file',detail:item.path,progressOffset,
                invocation:workspaceInvocation('trash-workbench-entry',{path:terminal.path}),status:'dispatched'};
            start(action);
            try {
                const result = await execute({target,workspace,signal,operation:{kind:'trash-workbench-entry',path:terminal.path,identity:item.identity},
                    operationId:operation.id,assertWritable:authorize,approve:async (proposed,wait)=>{
                        assert(proposed.kind === 'write' && proposed.targetId === target.id && proposed.workspace === workspace &&
                            proposed.digest === item.identity && proposed.detail === item.path,
                            409,'WORKSPACE_CHANGED','La voce da spostare nel cestino è cambiata.');
                        return this.approval(run,task,'write',label,`Destinazione ${target.id}\n${item.path}`,signal,operation,item.identity,wait);
                    }});
                const receipt = result.data as WorkbenchTrashResult | undefined;
                if (result.ok) assert(receipt?.path === item.path && typeof receipt.trashPath === 'string',
                    502,'TERMINAL_RECEIPT_MISSING','Il runner non ha restituito una ricevuta verificabile.');
                const expired = operation.approvalExpired && result.denied;
                const output = expired ? EXPIRED_APPROVAL_MESSAGE : result.ok ? `Spostato nel cestino su ${target.id}: ${item.path}` : result.output;
                const proof = this.evidence(run,task,'tool',label,result.ok,output,{execution:result.evidence,operationId:operation.id,trash:receipt,...(expired && {approvalExpired:true})});
                Object.assign(action,{evidenceId:proof.id,status:expired?'expired':result.denied?'denied':result.ok?'succeeded':'failed', ...toolExcerpt(output)});
                this.finishOperation(run,operation,result.denied?'denied':result.ok?'succeeded':'failed',proof.id);
                return {ok:result.ok,denied:result.denied,output,proof};
            } catch (error) {
                const uncertain = operation.state === 'running' || uncertainCodes.has(String((error as {code?:string})?.code));
                action.status = uncertain ? 'uncertain' : 'failed';
                this.finishOperation(run,operation,uncertain?'uncertain':'failed');
                if (uncertain && !uncertainCodes.has(String((error as {code?:string})?.code)))
                    throw new AppError(409,'EXECUTION_UNCERTAIN','Verifica se la voce è stata spostata nel cestino prima di riprovare.');
                throw error;
            }
        }
        const recipe = agentCommandRecipes(target).find(item => item.id === terminal.recipeId);
        assert(recipe, 409, 'TERMINAL_COMMAND_UNAVAILABLE', 'Il comando configurato è stato rimosso.');
        const label = recipe.label;
        const call = { id:task.id + '-terminal', name:'run_command', arguments:JSON.stringify({recipeId:recipe.id}) };
        const operation = this.beginOperation(run, task, 'command', label, sha256(JSON.stringify([run.spec?.definitionDigest, recipe.id])));
        const action: ChatMessageAction = {id:operation.id,title:label,kind:'command',status:'dispatched',progressOffset,
            proposedCommand:proposedCommand({recipeId:recipe.id},[recipe]),
            invocation:workspaceInvocation(call.name,{recipeId:recipe.id})};
        start(action);
        // The peer is the node that executes the command. An automatic grant
        // must never authorize argv or a working directory different from the
        // configured definition used to select the command.
        const expected = `Target: ${target.id}\nWorkspace: ${workspace}\nRecipe: ${recipe.id}\nArgv: ${JSON.stringify(recipe.argv)}\nDirectory: ${recipe.cwd ?? '.'}`;
        try {
            const result = await executeTool(call, { target, workspace, signal, observeChanges:true, operationId:operation.id, assertWritable:async()=>{
                    await authorize();
                    if(operation.fullAccessApproved)assertFullAccess(this.store,run);
                },
                approve: async (proposed,wait) => {
                    if (proposed.kind !== 'command' || proposed.detail !== expected || proposed.digest !== sha256(expected))
                        throw new AppError(409, 'TERMINAL_RECIPE_CHANGED', 'Il comando configurato sul runner è diverso da quello richiesto.');
                    return this.approveExecution(run, task, proposed, signal, operation, call, false, wait);
                },
                onEvent: event => this.emit(run, 'tool.status', event.message, {operationId:operation.id}, task.id) });
            const recorded = record(action, result, label, operation.id,operation.approvalExpired && result.denied);
            const uncertain = result.evidence.some(entry => entry.cancelled || entry.timedOut);
            this.finishOperation(run, operation, uncertain ? 'uncertain' : result.denied ? 'denied' : result.ok ? 'succeeded' : 'failed', recorded.proof.id);
            if (uncertain) throw new AppError(409, 'EXECUTION_UNCERTAIN', 'Il terminale è stato interrotto. Verifica l’esito prima di ripetere il comando.');
            return recorded;
        } catch (error) {
            if (operation.finishedAt) throw error;
            const uncertain = operation.state === 'running' || uncertainCodes.has(String((error as {code?:string})?.code));
            action.status = uncertain ? 'uncertain' : 'failed';
            Object.assign(action, toolExcerpt(safeError(error)));
            this.finishOperation(run, operation, uncertain ? 'uncertain' : 'failed');
            if (uncertain && !uncertainCodes.has(String((error as {code?:string})?.code)))
                throw new AppError(409, 'EXECUTION_UNCERTAIN', 'L’esito del comando non è confermato. Verifica la cartella prima di ripetere il comando.');
            throw error;
        }
    } finally { release(); }
}
