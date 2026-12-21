import path from 'node:path';
import type { Run, User } from '../contracts.ts';
import type { ExecutionApproval, ExecutionResult, ExecutionTarget, ToolDefinition } from '../execution/types.ts';
import type { ToolCall } from '../adapters/types.ts';
import type { WorkbenchServers } from '../workbench-servers.ts';
import { workbenchProtectedPath } from '../execution/workbench-protection.ts';
import { assertNarrowWorkspace } from '../execution/workspace-scope.ts';
import { assert, safeError } from '../util.ts';

/** A chat attached to an attested SSH browsing root can select a narrower
 * process workspace. This never turns the root itself into a shell target. */
export function canSelectCommandFolder(run: Run, target: ExecutionTarget): boolean {
    const s = run.spec;
    return run.mode === 'chat' && !!s?.workspaceActions && !s.workspaceActionRestriction &&
        !s.editorWorkspace && !s.terminal && !!s.serverId && s.targetId === target.id &&
        target.kind === 'ssh' && !!target.workspaceSubdirectoriesOnly && s.workspace === '.' &&
        !!s.serverDirectory?.machineIdentity && !!s.serverDirectory.directoryIdentity &&
        s.serverDirectory.path === path.posix.resolve(target.workspaceRoot) &&
        (!s.serverScope || s.serverScope.serverId === s.serverId && s.serverScope.targetId === target.id &&
            s.serverScope.path === s.serverDirectory.path && s.serverScope.machineIdentity === s.serverDirectory.machineIdentity);
}

export const childCommandInstructions = 'This chat can run commands on the Linux server now. Use run_command with cwd set to the existing project subfolder relative to the chat root, e.g. {"executable":"bash","args":["-c","pwd"],"cwd":"apps/example"}. Choose the project from the task and file observations. Do not ask the user to switch folders when the project is clear. Only that subtree is mounted. Use paths relative to it in commands, and relative to the chat root in file tools. Use dedicated infrastructure tools for host diagnostics.';

export function childCommandTool(tool: ToolDefinition): ToolDefinition {
    const {executable,args,timeoutMs} = tool.parameters.properties as Record<string,unknown>;
    return {...tool,description:'Propose a process in a verified Linux project subfolder. Separate executable and arguments. Temporary home, no network or private files. Subject to turn approval. Never repeat denied or uncertain effects.',
        parameters:{type:'object',additionalProperties:false,required:['executable','args','cwd'],
            properties:{executable,args,timeoutMs,cwd:{type:'string',minLength:1,maxLength:2048,
                description:'Required existing project directory below the server root. Use a relative path, never "." or "..".'}}}};
}

export async function bindChildCommand(workbench: WorkbenchServers, run: Run, target: ExecutionTarget, call: ToolCall, args: Record<string,unknown>) {
    const s = run.spec;
    assert(canSelectCommandFolder(run,target) && s?.serverId && s.serverDirectory && target.commandSandbox === 'linux-bwrap-v1' &&
        call.name === 'run_command' && typeof args.executable === 'string' && Array.isArray(args.args) && !('recipeId' in args),
        403,'WORKSPACE_SCOPE','Comando non disponibile in questa cartella.');
    const {serverId, serverDirectory} = s;
    const cwd = args.cwd;
    assert(typeof cwd === 'string' && cwd.length <= 2048 && !/^(?:\/|[a-z]:)|[\\\p{Cc}]/iu.test(cwd) && !cwd.split('/').includes('..'),
        400,'ACTION_ARGUMENTS_INVALID','Indica in cwd il percorso relativo della sottocartella del progetto.');
    const workspace = path.posix.normalize(cwd).replace(/\/$/u,'');
    assert(workspace && workspace.split('/').every(part=>part && !part.startsWith('.')) &&
        !workbenchProtectedPath(workspace),400,'ACTION_ARGUMENTS_INVALID',
        'Indica in cwd una sottocartella di progetto accessibile. La cartella principale serve solo per la navigazione.');
    await assertNarrowWorkspace(target,workspace);
    const directory = path.posix.join(target.workspaceRoot,workspace);
    let identity: string | undefined;
    function access(actor: User) {
        assert(actor.id === run.ownerId && ['admin','operator'].includes(actor.role),403,'TRUSTED_EXECUTION','Accesso al terminale revocato.');
        workbench.assertDestination(actor,serverId,target.id,directory,true);
    }
    async function verify(actor: User, signal: AbortSignal) {
        access(actor);
        const proof = await workbench.verify(actor,serverId,directory,signal);
        assert(proof.targetId === target.id && proof.machineIdentity === serverDirectory.machineIdentity &&
            proof.path === directory && proof.relativePath === workspace && !!proof.directoryIdentity &&
            (!identity || identity === proof.directoryIdentity),409,'WORKSPACE_CHANGED','La cartella del comando è cambiata.');
        access(actor);
        identity = proof.directoryIdentity;
    }
    // A changed directory after a human approval must get a negative reply
    // on the live runner channel, not a lost connection and uncertain effect.
    let refusal: string | undefined;
    return {workspace, call:{...call,arguments:JSON.stringify({...args,cwd:'.'})},
        async assertWritable(actor: User, signal: AbortSignal) {
            if (!identity) await verify(actor,signal);
            else access(actor);
        },
        async approve(a: ExecutionApproval, actor: User, signal: AbortSignal, decide: ()=>Promise<boolean>) {
            if (!identity || a.kind !== 'command' || a.workspace !== workspace || a.targetId !== target.id ||
                !a.requiresExplicitApproval || !a.detail.includes('\nRoot identity: '+identity+'\nDirectory identity: '+identity+'\n')) {
                refusal = 'La proposta non corrisponde alla cartella verificata.';
                return false;
            }
            if (!await decide()) return false;
            try { await verify(actor,signal); return true; }
            catch (error) { refusal = safeError(error); return false; }
        },
        receipt(result: ExecutionResult): ExecutionResult {
            if (refusal && result.denied) return {...result,output:'Comando non avviato. '+refusal};
            const data = result.data as {fileChanges?:{path:string}[]} | undefined;
            const prefix = (file:string)=>workspace+'/'+file;
            return {...result,
                ...(result.changedFiles && {changedFiles:result.changedFiles.map(prefix)}),
                ...(Array.isArray(data?.fileChanges) && {data:{...data,fileChanges:data.fileChanges.map(f=>({...f,path:prefix(f.path)}))}}),
                evidence:result.evidence.map(e=>e.patch ? {...e,patch:{...e.patch,path:prefix(e.patch.path)}} : e)};
        }};
}
