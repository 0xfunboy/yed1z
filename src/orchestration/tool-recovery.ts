import type { ToolDefinition } from '../adapters/types.ts';
import type { ExecutionResult } from '../execution/types.ts';
import { projectGit } from '../execution/project-git.ts';
import { dependencyLinkCounts } from '../shared/turn-trace.ts';
import { AppError } from '../util.ts';

/** Common to every route, including text-only turns. No model or error message
 * can authorize a different execution target, a dependency or a new effect. */
const recoveryGuidance = [
    'If blocked, finish independent work first. Check the current target, exact arguments and prerequisites. Try a different permitted method that can verify the same fact, not a bypass. Do not retry denied, uncertain or unchanged failed actions.',
    'Distinguish unavailable here from absent on the machine. Check existing equivalents before suggesting software. If still blocked, say what was verified and ask one specific question for the missing input, permission or setup. Never request secrets.',
].join(' ');
export const unattendedRecoveryPolicy = recoveryGuidance +
    ' For a missing dependency use existing tools first. If indispensable to the request, use the authorized environment to install it within the current account permissions and verify it. Never install for an optional check or request credentials.';
export const recoveryPolicy = recoveryGuidance +
    ' For a necessary new system dependency explain its purpose and destination, ask before installing and wait for approval. Never install to resolve an optional check. After a fix verify the prerequisite and resume only the outstanding work.';

export function unavailableToolHint(tools: readonly ToolDefinition[]) {
    return 'No proposal in the rejected batch ran. Use only a different authorized method from ' +
        JSON.stringify(tools.map(t=>t.name)) +
        '. Do not recreate an unavailable or denied effect via a shell. If no equivalent exists, report the gap and ask for the smallest missing prerequisite.';
}

const reasons: Record<string,string> = {
    docker_cli_missing: 'Il comando Docker di sistema non è disponibile al runner.',
    docker_socket_missing: 'Il socket Docker di sistema non è disponibile al runner.',
    systemctl_missing: 'Il comando systemctl non è disponibile al runner.',
    journalctl_missing: 'Il comando journalctl non è disponibile al runner.',
    ps_missing: 'Il comando ps non è disponibile al runner.',
};
export function hostLimitation(reason:string) {
    return Object.hasOwn(reasons,reason) ? reasons[reason] : 'Controllo non disponibile sul server.';
}

// Recognize ordinary system installers, including commands passed to the
// native shell. This selects *stricter* approval, never grants execution.
// An opaque script is not something a command-name check can sandbox.
export function needsInstallationApproval(args: Record<string,unknown>): boolean {
    if (typeof args.executable !== 'string' || !Array.isArray(args.args)) return false;
    const binary = args.executable.split(/[\\/]/u).at(-1)?.replace(/\.(exe|cmd)$/iu,'') ?? '';
    // A literal search for an installation instruction is data. The command
    // policy independently checks Git's options, directory and pathspecs.
    if(args.args.every(arg=>typeof arg==='string')) {
        if(/^git$/iu.test(binary) && projectGit(args.args)?.verb==='grep')return false;
        if(/^(?:grep|rg)$/iu.test(binary) && !args.args.some(arg=>arg.startsWith('--pre')))return false;
    }
    const shell = /^(?:sh|bash|dash|zsh|fish|pwsh|powershell|cmd|env|sudo)$/iu.test(binary);
    const command = (shell ? args.args.join(' ') : [binary,...args.args].join(' ')).replace(/["']/gu,' ');
    const prefix = shell ? /(?:^|[\s\\/;|&])/u : /^/u;
    // Keep ordinary project dependency restores (npm ci, npm install, etc.)
    // on the user's existing approval policy.
    const action = /(?:apt(?:-get)?|yum|dnf|zypper|apk|pacman|snap|flatpak|brew|port|winget|choco(?:latey)?|scoop|pipx)(?:\.exe)?\s+(?:--?[\w=-]+\s+){0,8}(?:install|add|i|-S\w*)\b|msiexec(?:\.exe)?\s+\/(?:i|package)\b|(?:Install-(?:Module|Package|Script)|Add-AppxPackage)\b/iu;
    if (new RegExp(prefix.source+'(?:'+action.source+')','iu').test(command)) return true;
    return command.split(/[;&|\n]/u).some(part=>
        /(?:^|[\s\\/])(?:npm|pnpm|yarn)(?:\.cmd)?\s/iu.test(part) &&
        /\s(?:i|install|add)\b/iu.test(part) && /\s(?:--global|-g)\b/u.test(part));

}

export function executableUnavailable(result:ExecutionResult):boolean {
    const data = result.data as {notStarted?:unknown;reason?:unknown} | undefined;
    return !result.ok && !result.denied && !result.evidence.length && !result.changedFiles?.length &&
        data?.notStarted===true && data.reason==='executable_unavailable';
}

export function missingProgramMessage(executable:unknown, native:boolean, unattended=false):string {
    const name=typeof executable==='string' ? executable.split(/[\\/]/u).at(-1) : '';
    const subject=name && /^[\w.+-]{1,80}$/u.test(name) ? '«'+name+'»' : 'Il programma richiesto';
    if(unattended)return subject+' non è disponibile nell’ambiente autorizzato. Il comando non è partito.';
    return subject+' non è disponibile '+(native?'nella sessione di VS Code. Puoi indicarmi il percorso o confermare che vuoi installarlo su questo PC?'
        :'nell’ambiente di esecuzione della chat. Puoi indicarmi un percorso autorizzato o un ambiente che lo includa?');
}

/** Only an admission error can describe a blocked workspace. A terminal's
 * output and exit status cannot attest to the state of the operation journal. */
export function quarantineFeedback(error:unknown,tools:readonly Pick<ToolDefinition,'name'>[]) {
    if (!(error instanceof Error) || !('code' in error) || error.code!=='RESOURCE_QUARANTINED') return;
    if (!(error instanceof AppError && error.status===409) &&
        !('effectDispatched' in error && error.effectDispatched===false)) return;
    const reads=['list_files','find_files','search_files','read_file','inspect_file','query_typescript']
        .filter(name=>tools.some(tool=>tool.name===name));
    return {code:error.code,instruction:[
        'An earlier operation is unresolved in an overlapping workspace. Full Access cannot clear it.',
        'Do not retry commands (even for reads), writes or alternate shells there until reconciliation.',
        'Continue independent authorized work and use existing evidence.',
        reads.length && 'Available read tools include '+reads.join(', ')+'.',
        reads.includes('inspect_file') && 'inspect_file verifies size and hash only. It cannot show archive contents.',
        'Report verified findings and identify the specific checks still blocked.'
    ].filter(Boolean).join(' ')};
}

export function recoveryFeedback(name:string,result:ExecutionResult,native:boolean,directServer=false,unattended=false) {
    if (result.denied) return {instruction:'Respect the denial. Do not retry or use another tool to bypass it. Continue independent work only.'};
    if (name==='run_command' && executableUnavailable(result)) return {
        notStarted:true, reason:'executable_unavailable',
        instruction:'No process started. Check for an existing equivalent or a verified executable path before asking for setup. '+
            (unattended && (directServer || native) ? 'If indispensable to the requested task, install it with the current account permissions and verify the result.' :
                directServer ? 'Only if indispensable, propose a system installation for separate approval.' : native ? 'Only if indispensable, ask for approval to install on this PC.' :
                'This isolated runner cannot install on the host. Ask for a configured runtime only if indispensable.')
    };
    if (name==='container_status' && (result.data as {available?:unknown}|undefined)?.available===false)
        return {instruction:'Container count is unknown. Do not repeat this check. For service health use an offered direct diagnostic such as rpc_health or service_status instead.'};
    const preparation=result.data as {notStarted?:unknown;reason?:unknown} | undefined;
    if (name==='run_command' && !native && !result.ok && !result.evidence.length && !result.changedFiles?.length &&
        preparation?.notStarted===true && ['preparation_failed','runner_stopped'].includes(String(preparation.reason))) return {
        notStarted:true,reason:preparation.reason,
        instruction:'The runner confirmed no process started. Inspect the error, use a suitable file tool or correct the cause before trying another command. Respect all approval requirements.'
    };
    if (name==='run_command' && !native && !result.ok && !result.evidence.length && !result.changedFiles?.length &&
        preparation?.notStarted===true && preparation.reason==='workspace_limit') return {
        notStarted:true,reason:'workspace_limit',
        instruction:'No process started. Use file tools in separate folders or a narrower working directory. Do not repeat the broad scan.'
    };
    // The verified process receipt preserves literal stdout. Even exit 0 does
    // not turn a masked folder or a separate PID namespace into a host check.
    const data=result.data as {sandbox?:unknown;visibility?:{hostProcessesVisible?:unknown;homeDirectories?:unknown;maskedReferences?:unknown}} | undefined;
    if (name==='run_command' && directServer && data?.visibility?.hostProcessesVisible===true)
        return {serverExecution:'native-v1',hostProcessesVisible:true,...(!result.ok &&
            {instruction:'This process ran as the server user. Inspect the error and possible side effects before further work.'})};
    if (name==='run_command' && !native && data?.sandbox==='linux-bwrap-v1' && data.visibility?.hostProcessesVisible===false) {
        const {homeDirectories,maskedReferences}=data.visibility;
        const paths=(values:unknown)=>Array.isArray(values) ? values.filter(name=>typeof name==='string' && name.length<=256).slice(0,16) : undefined;
        const masked=paths(maskedReferences);
        const home=paths(homeDirectories);
        const terminal=result.evidence.find(entry=>entry.terminal)?.terminal;
        const dependencyLinks=dependencyLinkCounts(terminal);
        const pipeline=terminal?.command && /(?:^|\/)(?:ba|da|z)?sh\s/u.test(terminal.command) &&
            /(?:^|[^|])\|[^|]/u.test(terminal.command) && !/\bpipefail\b/u.test(terminal.command);
        return {
            sandboxView:{hostProcessesVisible:false,network:false,homeDirectories:home,maskedReferences:masked,...(dependencyLinks && {dependencyLinks})},
            instruction:[
                !result.ok && 'This command failed. Check possible side effects before further work.',
                pipeline && 'A pipeline can report only the last stage. Check the actual build or test result before claiming success. For future checks prefer direct argv or Bash with pipefail.',
                dependencyLinks?.readOnly && 'Verified internal dependency links are isolated read-only copies during this command.',
                dependencyLinks?.masked && 'Some dependency links are protected. Device files, missing types or access errors here may reflect the sandbox. Never change host permissions or edit code to work around this. If blocked, request a trusted install with copied dependencies.',
                masked?.length && 'The command referred to masked directories. Disregard negative results about their contents even on exit 0.',
                home && 'Only selected home subtrees are visible. Verify apparent absences with file tools. For another independent check use a narrow cwd or pass each path in a separate argv item.',
                'Host processes are invisible. Do not infer a stopped download from ps or /proc. Check transfer status or file growth.'
            ].filter(Boolean).join(' ')
        };
    }
    if (result.ok) return {};
    return {instruction:name==='run_command' ?
        'Inspect the receipt. A failure can still have side effects. Check the current state before further work. Never infer that software is absent solely from an exit code.' :
        'This check failed. Use an independent authorized observation when possible. Keep verified results and explain any remaining gap.'};
}
