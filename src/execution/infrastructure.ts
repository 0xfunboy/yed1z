import path from 'node:path';
import { realpath } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { collectInfrastructure } from './infra-probes.ts';
import { readInfrastructureFile } from './infrastructure-file.ts';
import { infrastructurePolicyDigest, requireInfrastructureOperation, type InfrastructureOperation } from './infrastructure-policy.ts';
import { runProcess, type ProcessResult } from './process.ts';
import { validOperationId, type ExecutionApproval, type ExecutionEvidence, type ExecutionRequest, type ExecutionResult, type ExecutionTarget } from './types.ts';
import { sha256, workspaceRoot } from './workspace.ts';

const maxOutput = 64_000;
type Restart = Extract<InfrastructureOperation, {kind:'restart-service'}>;
type Destination = Pick<ExecutionRequest,'target'|'workspace'|'operationId'>;
type Observation = Pick<ProcessResult,'exitCode'|'timedOut'|'cancelled'>;

/** The protocol exchanges a digest only. Both ends must already know the
 * configured target, node, root and exact operator-owned resource bindings. */
export function infrastructureAgreement(target:ExecutionTarget):string {
    const policy = infrastructurePolicyDigest(target.infrastructure);
    if (!policy || !target.id || !target.nodeId || !path.isAbsolute(target.workspaceRoot))
        throw Object.assign(new Error('Infrastructure policy unavailable on this target.'), {code:'INFRA_POLICY',effectDispatched:false});
    return sha256(JSON.stringify([target.id,target.nodeId,target.workspaceRoot,target.infrastructureServerId,policy]));
}

export function restartApproval({target,workspace='.'}: Destination, operation: Restart): ExecutionApproval {
    const service = requireInfrastructureOperation(operation,target.infrastructure).services![operation.resource]!;
    const detail = [
        `Target: ${target.id}`, `Workspace: ${JSON.stringify(workspace)}`, `Service: ${operation.resource}`,
        `Restart: ${service.unit} (${service.user ? 'user' : 'system'})`
    ].join('\n');
    return {kind:'command', title:`Riavvia servizio · ${operation.resource}`, detail, digest:sha256(detail),
        targetId:target.id, workspace, ...(service.automatic === true ? {} : {requiresExplicitApproval:true})};
}

function receipt({target,workspace='.',operationId}:Destination, operation:InfrastructureOperation, startedAt:string,
    finishedAt:string, observation:unknown, process?:Observation): ExecutionResult {
    const restart = operation.kind === 'restart-service';
    const denied = restart && !process;
    const uncertain = process && (process.exitCode !== 0 || process.timedOut || process.cancelled);
    const data = restart ? {service:operation.resource,status:denied ? 'denied' : uncertain ? 'uncertain' : 'restarted'} : observation;
    const output = JSON.stringify(data);
    if (!data || typeof data !== 'object' || Array.isArray(data) || Buffer.byteLength(output) > maxOutput)
        throw new Error('Invalid or oversized infrastructure observation.');
    if (!restart && operation.tool === 'infra_read_file') {
        const {text} = data as {text?:unknown};
        const file = target.infrastructure?.files?.[operation.resource!];
        if (typeof text !== 'string' || sha256(text) !== file?.sha256 ||
            !isDeepStrictEqual(data,{resource:operation.resource,text,verified:true}))
            throw new Error('Infrastructure file receipt does not match the authorized version.');
    }
    const evidence:ExecutionEvidence = {
        kind:restart ? 'command' : operation.tool, targetId:target.id, workspace, startedAt, finishedAt,
        infrastructure:operation, outputSha256:sha256(output), ...(operationId && {operationId}),
        ...(process && {exitCode:process.exitCode,timedOut:process.timedOut,cancelled:process.cancelled}),
        ...(uncertain && {uncertain:true})
    };
    return {ok:!uncertain && !denied, output, data, evidence:[evidence], ...(denied && {denied:true}), ...(process && {exitCode:process.exitCode})};
}

/** Treat the SSH result as data. Accept only the envelope for this operation,
 * including exactly one matching receipt and the correlated approval outcome. */
export function validateInfrastructureResult(destination:Destination, operation:InfrastructureOperation,
    result:ExecutionResult, approved?:boolean):void {
    const evidence = result.evidence[0];
    const validTime = (time:string) => typeof time === 'string' && Number.isFinite(Date.parse(time)) && new Date(time).toISOString() === time;
    const invalid = new Error('Invalid infrastructure receipt.');
    if (!evidence || !validTime(evidence.startedAt) || !validTime(evidence.finishedAt) || evidence.startedAt > evidence.finishedAt) throw invalid;
    let process:Observation|undefined;
    if (operation.kind === 'restart-service') {
        if (approved === undefined) throw invalid;
        if (approved) {
            const {exitCode,timedOut,cancelled} = evidence;
            if (!(exitCode === null || typeof exitCode === 'number' && Number.isInteger(exitCode) && exitCode >= 0 && exitCode <= 255) ||
                typeof timedOut !== 'boolean' || typeof cancelled !== 'boolean') throw invalid;
            process = {exitCode,timedOut,cancelled};
        }
    }
    const expected = receipt(destination,operation,evidence.startedAt,evidence.finishedAt,result.data,process);
    if (!isDeepStrictEqual(result,expected)) throw invalid;
}

async function verifiedWorkspace({target,workspace}:Destination) {
    try {
        const root = await workspaceRoot(target.workspaceRoot,workspace);
        if (target.runnerStateDirectory) {
            const journal = await realpath(target.runnerStateDirectory).catch(() => path.resolve(target.runnerStateDirectory!));
            if (root === journal || root.startsWith(journal + path.sep)) throw new Error();
        }
        return root;
    } catch { throw new Error('Infrastructure workspace unavailable.'); }
}

export async function executeInfrastructure(request:ExecutionRequest, operation:InfrastructureOperation):Promise<ExecutionResult> {
    const {target, signal} = request;
    signal.throwIfAborted();
    const policy = requireInfrastructureOperation(operation,target.infrastructure);
    const binding = infrastructureAgreement(target);
    const startedAt = new Date().toISOString();
    if (operation.kind === 'inspect-infrastructure') {
        await request.assertReadable?.();
        const root = await verifiedWorkspace(request);
        const deadline = AbortSignal.any([signal,AbortSignal.timeout(15_000)]);
        let data:unknown;
        try {
            data = operation.tool === 'infra_read_file'
                ? await readInfrastructureFile(operation.resource!,policy,deadline)
                : await collectInfrastructure(operation.tool,operation.resource,policy,root,deadline);
            deadline.throwIfAborted();
        } catch {
            signal.throwIfAborted();
            throw new Error(deadline.aborted ? 'Infrastructure observation timed out.' : 'Infrastructure observation unavailable.');
        }
        await request.assertReadable?.();
        signal.throwIfAborted();
        if (binding !== infrastructureAgreement(target)) throw new Error('Infrastructure policy changed during observation.');
        return receipt(request,operation,startedAt,new Date().toISOString(),data);
    }

    // Only the journalled runner supplies the process gate. A direct local
    // request cannot turn an ordinary command grant into a service restart.
    if (!request.recordProcess || !request.assertWritable || !validOperationId(request.operationId))
        throw new Error('Service restart requires a durable runner operation.');
    await request.assertWritable();
    const root = await verifiedWorkspace(request);
    const approval = restartApproval(request,operation);
    const allowed = await request.approve(approval);
    signal.throwIfAborted();
    if (allowed !== true) return receipt(request,operation,startedAt,new Date().toISOString(),undefined);
    await request.assertWritable();
    if (root !== await verifiedWorkspace(request) || binding !== infrastructureAgreement(target) ||
        !isDeepStrictEqual(approval,restartApproval(request,operation))) throw new Error('Service restart authorization changed.');
    signal.throwIfAborted();
    const service = policy.services![operation.resource]!;
    const argv = ['/usr/bin/systemctl', ...(service.user ? ['--user'] : []), '--no-ask-password', '--no-pager', 'restart', '--', service.unit];
    try {
        const observed = await runProcess(argv,{cwd:'/',signal,timeoutMs:30_000,userSystemd:service.user,onProcess:request.recordProcess});
        return receipt(request,operation,observed.startedAt,observed.finishedAt,undefined,observed);
    } catch {
        throw Object.assign(new Error('Service restart outcome uncertain. Check the original receipt.'), {code:'EXECUTION_UNCERTAIN'});
    }
}
