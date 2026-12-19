import { softwareItems } from './delivery.ts';
import type { AgentTask, Evidence, Run } from '../contracts.ts';
import path from 'node:path';
import { splitRequestSteps } from '../shared/request-steps.ts';
import { requestedFileCounts, requestedFolders, requestedNames } from '../shared/requested-outputs.ts';
import { requestsWorkspaceChange, simpleDirectoryRequest } from '../shared/intent.ts';

const writes = new Set(['write_file', 'apply_patch', 'create_directory', 'export_asset', 'download_file']);

export function workspacePaths(run:Run) {
    const root = run.spec?.serverScope?.path ?? run.spec?.serverDirectory?.path ?? run.spec?.editorWorkspace?.path;
    const fsPath = root && /^[A-Z]:[\\/]/iu.test(root) ? path.win32 : path.posix;
    const relative = (name:string) => {
        const key = root && fsPath.isAbsolute(name) ? fsPath.relative(root,name) : fsPath.normalize(name);
        return fsPath === path.win32 ? key.replaceAll('\\','/') : key;
    };
    return {relative,fsPath};
}

/** Reconcile the requested outputs with observed effects, not the number of tool calls.
 * The last observation wins if an output was subsequently removed or reverted. */
export function assessWorkspaceDelivery(run:Run, state:ReturnType<typeof workspaceCompletion>) {
    const {relative,fsPath} = workspacePaths(run);
    const steps = splitRequestSteps(run.goal).filter(requestsWorkspaceChange);
    const requested = steps.length ? steps.join('\n') : run.goal;
    const names = new Set<string>(), folders = new Set<string>();
    let previousFolder:string|undefined;
    for (const step of steps.length ? steps : [requested]) {
        const directory = simpleDirectoryRequest(step);
        if (directory) folders.add(directory);
        for (const folder of requestedFolders(step)) folders.add(folder);
        const within = previousFolder && /\b(?:al suo interno|dentro di essa|inside it|in that folder)\b/iu.test(step);
        for (const name of requestedNames(step)) names.add(relative(within ? fsPath.join(previousFolder!,name) : name));
        previousFolder = directory;
    }
    const counts = requestedFileCounts(requested);
    const minimum = Math.max(counts.minimum,names.size);
    const files = new Set<string>(), directories = new Set<string>();
    const initial = new Map<string,unknown>();
    const refused = new Set<string>(), expired = new Set<string>(), failed = new Set<string>();
    const verified = new Set(state.completed);
    for (const receipt of state.mutations) {
        const details = receipt.details!;
        const target = typeof details.requestedPath === 'string' ? relative(details.requestedPath) : undefined;
        if (!verified.has(receipt.id)) {
            if (target) (details.approvalExpired ? expired : details.denied ? refused : failed).add(target);
            // A nonzero exit can still remove or replace a previously written file.
            if (receipt.title === 'run_command' && Array.isArray(details.fileChanges)) {
                for (const change of details.fileChanges) {
                    if (typeof change?.path !== 'string') continue;
                    const name = relative(change.path);
                    files.delete(name);
                    failed.add(name);
                }
            }
            continue;
        }
        const directory = details.directory as {path?:string;created?:boolean}|undefined;
        if (directory?.path && directory.created) directories.add(relative(directory.path));
        if (Array.isArray(details.fileChanges)) for (const change of details.fileChanges) {
            if (typeof change?.path !== 'string') continue;
            const name = relative(change.path);
            if (!initial.has(name)) initial.set(name,change.beforeSha256);
            if (change.kind === 'deleted' || change.sha256 === null ||
                change.sha256 !== undefined && change.sha256 === initial.get(name)) files.delete(name);
            else {
                files.add(name);
                failed.delete(name);
            }
        }
        if (target && (files.has(target) || directories.has(target))) {
            failed.delete(target);
            refused.delete(target);
            expired.delete(target);
        }
    }
    const missing = [...names].filter(name=>!files.has(name));
    for (const name of folders) if (!directories.has(name)) missing.push(name);
    for (const [folder,count] of counts.folders) {
        const prefix = relative(folder)+'/';
        const found = [...files].filter(name=>name.startsWith(prefix)).length;
        if (found < count) missing.push(prefix+' ('+found+'/'+count+')');
    }
    for (const requirement of softwareItems(run.goal,state.current ?? state.mutations,verified,[...files]))
        if(requirement.status!=='verified') missing.push(requirement.label);
    const missingCount = Math.max(0,minimum-files.size);
    const complete = !missing.length && !missingCount && !refused.size && !expired.size && !failed.size && (files.size+directories.size)>0;
    return {complete, applied:[...files,...directories], missing, missingCount, denied:[...refused], ...(expired.size && {expired:[...expired]}), failed:[...failed]};
}

export function partialDeliveryMessage(result:ReturnType<typeof assessWorkspaceDelivery>) {
    const list = (paths:string[]) => paths.slice(0,8).map(name=>name.replace(/[\x00-\x1f\x60]/gu,' ')).join(', ').slice(0,340)
        + (paths.length>8 ? ' …' : '');
    return ['Consegna parziale.',
        result.missing.length ? 'Senza conferma per '+list(result.missing)+'.' : '',
        result.missingCount && !result.missing.length ? 'File mancanti rispetto alla quantità richiesta '+result.missingCount+'.' : '',
        result.denied.length ? 'Modifiche rifiutate per '+list(result.denied)+'.' : '',
        result.expired?.length ? 'Approvazione scaduta per '+list(result.expired)+'.' : '',
        result.failed.length ? 'Operazioni non riuscite su '+list(result.failed)+'.' : '',
        result.applied.length ? 'Modifiche confermate su '+list(result.applied)+'.' : 'Nessuna modifica finale confermata.',
        'Controlla le ricevute prima di completare il lavoro mancante.'].filter(Boolean).join(' ');
}

/** Completion is an observation of the coordinator ledger, never a model claim. */
export function workspaceCompletion(run: Run, task: AgentTask, receipts: readonly Evidence[], resumed?:ReadonlyMap<string,Evidence>) {
    const attemptId = task.attempts?.at(-1)?.id;
    // Explicit continuation creates a fresh inference attempt, not a fresh
    // delivery. Only the coordinator's revalidated checkpoint can bridge it.
    const attempts = new Set(task.attempts?.map(a=>a.id));
    const current = receipts.filter(receipt => {
        const action = receipt.details?.action as Record<string, unknown> | undefined;
        const fromCheckpoint = run.mode==='chat' && task.chatResume && resumed?.get(receipt.id)===receipt &&
            typeof action?.attemptId==='string' && attempts.has(action.attemptId);
        return receipt.kind === 'tool' && receipt.runId === run.id && receipt.projectId === run.projectId && receipt.taskId === task.id &&
            action?.runId === run.id && action.taskId === task.id && action.ownerId === run.ownerId && (action.attemptId === attemptId || fromCheckpoint) &&
            action.serverId === run.spec?.serverId && action.targetId === run.spec?.targetId &&
            (action.workspace ?? '.') === (run.spec?.workspace ?? '.');
    });
    const mutations = current.filter(receipt => writes.has(receipt.title) || receipt.title === 'run_command');
    const effects = (run.operations ?? []).filter(operation => operation.taskId === task.id && ['write','command','native'].includes(operation.kind));
    const completed = mutations.filter(receipt => {
        if (!receipt.ok || receipt.details?.denied || receipt.details?.actionRejected) return false;
        const operationId = receipt.details?.operationId ?? receipt.details?.confirmedOperationId;
        const operation = effects.find(item => item.id === operationId);
        const origin=receipt.details?.action as {attemptId?:string};
        return !!operation && (origin.attemptId===attemptId || origin.attemptId===operation.attemptId) &&
            (operation.state === 'succeeded' || operation.reconciliation?.outcome === 'applied') &&
            (writes.has(receipt.title) || Array.isArray(receipt.details?.fileChanges) && receipt.details.fileChanges.length > 0);
    });
    return {
        current, mutations,
        completed: completed.map(receipt => receipt.id),
        observations: current.map(receipt => ({evidenceId:receipt.id,tool:receipt.title,ok:receipt.ok,
            denied:receipt.details?.denied === true})),
        // A missing-final-answer repair must never re-enter a mutation after
        // dispatch, denial, uncertainty, or an observed write in this task.
        mayRepair: effects.length === 0 && mutations.length === 0,
    };
}

/** Opaque receipt references in operational prose must exist in its supplied ledger. */
export function unknownReceiptReferences(text: string, known: ReadonlySet<string>): string[] {
    // Code examples are inert content, not completion claims.
    const prose = text.replace(/(^|\n)( {0,3})(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\2\3[^\n]*(?=\n|$)/gu, '$1');
    return [...new Set(prose.match(/\bev_[a-f0-9]{32}\b/gu) ?? [])].filter(id => !known.has(id));
}
