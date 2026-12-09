import type { RunWorktree } from '../contracts.ts';
import type { ReleaseProfile } from '../release-candidates.ts';
import type { TaskWorktree } from '../team-contracts.ts';
import { AppError, assert } from '../util.ts';
import { captureTaskCandidate, integrateTaskCandidate, prepareTaskWorktree } from './task-worktree.ts';
import { isWorkspaceMutation, type ExecutionRequest, type ExecutionResult } from './types.ts';
import { createCandidate, ensureWorktree, identifyWorktree, inspectReleaseTree, inspectWorktreeEffect, promoteCandidate, promotedSource, removeWorktree, worktreePath } from './worktree.ts';
import { gitProcessRecorder } from './worktree-process.ts';

export type WorktreeOperation =
    | { kind: 'worktree-identify'; runId: string }
    | { kind: 'worktree-prepare'|'worktree-promote'|'worktree-remove'|'worktree-promoted-source'; runId: string; info: RunWorktree }
    | { kind: 'worktree-inspect-effect'; runId: string; info: RunWorktree; effect: 'promotion' | 'cleanup' }
    | { kind: 'worktree-candidate'; runId: string; info: RunWorktree }
    | { kind: 'worktree-release-tree'; runId: string; info: RunWorktree; profile: ReleaseProfile }
    | { kind: 'worktree-prepare-writer'; runId: string; common: RunWorktree; taskId: string }
    | { kind: 'worktree-capture-writer'; info: TaskWorktree }
    | { kind: 'worktree-integrate-writer'; runId: string; common: RunWorktree; task: TaskWorktree; taskId: string };

export const isWorktreeOperation = (operation:ExecutionRequest['operation']):operation is WorktreeOperation => operation.kind.startsWith('worktree-');

export async function executeWorktreeOperation(request:ExecutionRequest, operation:WorktreeOperation):Promise<ExecutionResult> {
    const {target, signal}=request;
    const workspace=request.workspace ?? '.';
    const idPattern=/^run_[a-f0-9]{32}$/u;
    const commit=/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u;
    const validate = (info:RunWorktree, runId:string, source?:string) => {
        assert(info && typeof info.workspace==='string' && commit.test(info.baseCommit) && (!info.candidateCommit || commit.test(info.candidateCommit)) &&
            /^[a-f0-9]{64}$/u.test(info.sourceRepository) && idPattern.test(runId),400,'WORKTREE','Identità del worktree non valida.');
        if (source !== undefined) assert(worktreePath(source,runId)===info.workspace,409,'WORKTREE','Worktree esterno al repository della missione.');
        else assert(info.workspace===workspace && (workspace===worktreePath('.',runId) || workspace.endsWith('/'+worktreePath('.',runId))),409,'WORKTREE','Worktree esterno al perimetro del runner.');
    };
    const dispatch = async ():Promise<unknown> => {
        switch (operation.kind) {
        case 'worktree-identify': return identifyWorktree(target,workspace,operation.runId,signal);
        case 'worktree-prepare':
        case 'worktree-promote':
        case 'worktree-remove':
        case 'worktree-promoted-source':
        case 'worktree-inspect-effect': {
            const {info,runId}=operation;
            validate(info,runId,workspace);
            if (operation.kind==='worktree-prepare') return ensureWorktree(target,workspace,info,runId,signal);
            if (operation.kind==='worktree-promote') return promoteCandidate(target,workspace,info,runId,signal);
            if (operation.kind==='worktree-remove') return removeWorktree(target,workspace,info,runId,signal);
            if (operation.kind==='worktree-promoted-source') return promotedSource(target,workspace,info,signal);
            assert(operation.kind==='worktree-inspect-effect' && ['promotion','cleanup'].includes(operation.effect),400,'WORKTREE','Tipo di verifica del worktree non valido.');
            return inspectWorktreeEffect(target,workspace,info,runId,operation.effect,signal);
        }
        case 'worktree-candidate':
        case 'worktree-release-tree': {
            validate(operation.info,operation.runId);
            if (operation.kind==='worktree-candidate') return createCandidate(target,operation.info,operation.runId,signal);
            assert(Array.isArray(operation.profile?.reviewPaths) && operation.profile.reviewPaths.length<=64 && Array.isArray(operation.profile?.modules) && operation.profile.modules.length<=64,400,'WORKTREE','Profilo di revisione non valido.');
            const observed=await inspectReleaseTree(target,operation.info,operation.profile,signal);
            return {...observed,critical:[...observed.critical]};
        }
        case 'worktree-prepare-writer':
            validate(operation.common,operation.runId,workspace);
            return prepareTaskWorktree(target,workspace,operation.common,operation.taskId,signal);
        case 'worktree-capture-writer':
            validate(operation.info,operation.info?.managedId);
            return captureTaskCandidate(target,operation.info,signal);
        case 'worktree-integrate-writer': {
            validate(operation.common,operation.runId);
            assert(/^task_[a-f0-9]{32}$/u.test(operation.taskId) && operation.task?.managedId==='run_'+operation.taskId.slice(5) && commit.test(operation.task.baseCommit),400,'WORKTREE','Identità del writer non valida.');
            return integrateTaskCandidate(target,operation.common,operation.task,operation.taskId,signal);
        }
        default: throw new AppError(400,'WORKTREE','Operazione Git del workspace sconosciuta.');
        }
    };
    if(isWorkspaceMutation(operation.kind)) await request.assertWritable?.();
    const data=await gitProcessRecorder.run(request.recordProcess,dispatch);
    return {ok:true,output:'Operazione Git del workspace completata.',data,evidence:[]};
}
