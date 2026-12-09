import type { RunWorktree } from '../contracts.ts';
import type { ReleaseProfile } from '../release-candidates.ts';
import type { TaskWorktree } from '../team-contracts.ts';
import { execute } from '../execution/index.ts';
import type { ExecutionTarget } from '../execution/types.ts';
import type { WorktreeOperation } from '../execution/worktree-operation.ts';
import * as local from '../execution/worktree.ts';
import * as writers from '../execution/task-worktree.ts';
import { assert } from '../util.ts';

async function remote<Result>(target:ExecutionTarget,workspace:string|undefined,operation:WorktreeOperation,signal:AbortSignal,operationId?:string):Promise<Result> {
    const result=await execute({target,workspace,operation,operationId,signal,approve:async()=>false});
    assert(result.ok,409,'WORKTREE',result.output);
    return result.data as Result;
}
const isRemote = (target:ExecutionTarget) => target.kind==='ssh';
const worktreeId = (info:RunWorktree) => info.workspace.split('/').at(-1)!;
export function identifyWorktree(target:ExecutionTarget,workspace:string|undefined,runId:string,signal:AbortSignal) {
    return isRemote(target) ? remote<RunWorktree>(target,workspace,{kind:'worktree-identify',runId},signal) : local.identifyWorktree(target,workspace,runId,signal);
}
export function ensureWorktree(target:ExecutionTarget,workspace:string|undefined,info:RunWorktree,runId:string,signal:AbortSignal,operationId?:string) {
    return isRemote(target) ? remote<void>(target,workspace,{kind:'worktree-prepare',runId,info},signal,operationId) : local.ensureWorktree(target,workspace,info,runId,signal);
}
export function createCandidate(target:ExecutionTarget,info:RunWorktree,runId:string,signal:AbortSignal,operationId?:string) {
    return isRemote(target) ? remote<Awaited<ReturnType<typeof local.createCandidate>>>(target,info.workspace,{kind:'worktree-candidate',runId,info},signal,operationId) : local.createCandidate(target,info,runId,signal);
}
export function promoteCandidate(target:ExecutionTarget,workspace:string|undefined,info:RunWorktree,runId:string,signal:AbortSignal,operationId?:string) {
    return isRemote(target) ? remote<string>(target,workspace,{kind:'worktree-promote',runId,info},signal,operationId) : local.promoteCandidate(target,workspace,info,runId,signal);
}
export function removeWorktree(target:ExecutionTarget,workspace:string|undefined,info:RunWorktree,runId:string,signal:AbortSignal,operationId?:string) {
    return isRemote(target) ? remote<void>(target,workspace,{kind:'worktree-remove',runId,info},signal,operationId) : local.removeWorktree(target,workspace,info,runId,signal);
}
export function promotedSource(target:ExecutionTarget,workspace:string|undefined,info:RunWorktree,signal:AbortSignal) {
    return isRemote(target) ? remote<string>(target,workspace,{kind:'worktree-promoted-source',runId:worktreeId(info),info},signal) : local.promotedSource(target,workspace,info,signal);
}
export function inspectWorktreeEffect(target:ExecutionTarget,workspace:string|undefined,info:RunWorktree,runId:string,effect:'promotion'|'cleanup',signal:AbortSignal) {
    return isRemote(target) ? remote<Awaited<ReturnType<typeof local.inspectWorktreeEffect>>>(target,workspace,{kind:'worktree-inspect-effect',runId,info,effect},signal) : local.inspectWorktreeEffect(target,workspace,info,runId,effect,signal);
}
export async function inspectReleaseTree(target:ExecutionTarget,info:RunWorktree,profile:ReleaseProfile,signal:AbortSignal) {
    if (!isRemote(target)) return local.inspectReleaseTree(target,info,profile,signal);
    const observed=await remote<{modules:Awaited<ReturnType<typeof local.inspectReleaseTree>>['modules'];critical:Array<[string,string]>}>(target,info.workspace,{kind:'worktree-release-tree',runId:worktreeId(info),info,profile},signal);
    return {...observed,critical:new Map(observed.critical)};
}
export function prepareTaskWorktree(target:ExecutionTarget,workspace:string|undefined,common:RunWorktree,taskId:string,signal:AbortSignal,operationId?:string) {
    return isRemote(target) ? remote<TaskWorktree>(target,workspace,{kind:'worktree-prepare-writer',runId:worktreeId(common),common,taskId},signal,operationId) : writers.prepareTaskWorktree(target,workspace,common,taskId,signal);
}
export function captureTaskCandidate(target:ExecutionTarget,info:TaskWorktree,signal:AbortSignal,operationId?:string) {
    return isRemote(target) ? remote<TaskWorktree>(target,info.workspace,{kind:'worktree-capture-writer',info},signal,operationId) : writers.captureTaskCandidate(target,info,signal);
}
export function integrateTaskCandidate(target:ExecutionTarget,common:RunWorktree,task:TaskWorktree,taskId:string,signal:AbortSignal,operationId?:string) {
    return isRemote(target) ? remote<Awaited<ReturnType<typeof writers.integrateTaskCandidate>>>(target,common.workspace,{kind:'worktree-integrate-writer',runId:worktreeId(common),common,task,taskId},signal,operationId) : writers.integrateTaskCandidate(target,common,task,taskId,signal);
}
