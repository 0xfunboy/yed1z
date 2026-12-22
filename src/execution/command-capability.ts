import { executeLocal } from './local.ts';
import { executeRemote } from './remote.ts';
import type { ExecutionTarget } from './types.ts';

export interface CommandCapability { nativeServer?:true; commandSandbox?:'linux-bwrap-v1'; reason?:string }

/** Match only the system interpreters the host probes. Treat this as a display
 * and routing hint. The host resolves the executable again for every approval. */
export function validEditorShell(platform:ExecutionTarget['editorPlatform'], shell:unknown): shell is string {
    if(typeof shell!=='string' || shell.length>4096 || /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(shell)) return false;
    if(platform==='win32') return /^[a-z]:\\(?:[^<>:"/\\|?*]+\\)+(?:PowerShell\\7\\pwsh|System32\\WindowsPowerShell\\v1\.0\\powershell)\.exe$/iu.test(shell)
        && !shell.split('\\').some(segment=>/[. ]$/u.test(segment));
    if(platform==='darwin') return shell==='/bin/zsh';
    return platform==='linux' && (shell==='/bin/bash' || shell==='/usr/bin/bash');
}

export function editorNativeAvailable(target:ExecutionTarget): boolean {
    return target.kind==='editor' && !target.commandSandbox && validEditorShell(target.editorPlatform,target.editorShell);
}
/** Probe the actual execution host before advertising a tool. Never persist this observation as a grant. */
export async function getCommandCapability(target:ExecutionTarget,signal:AbortSignal, direct=false):Promise<CommandCapability> {
    signal.throwIfAborted();
    if(target.kind==='editor')return target.commandSandbox==='linux-bwrap-v1'?{commandSandbox:target.commandSandbox}:
        editorNativeAvailable(target)?{}:
        {reason:'La sessione di VS Code non offre comandi per questa cartella. Verifica di avere l’estensione aggiornata, una finestra attendibile e una cartella di lavoro selezionata, poi ricollega Questo PC.'};
    try {
        const request={target,operation:{kind:'command-capability' as const,...(direct && {direct:true as const})},signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),approve:async()=>false};
        const result=await (target.kind==='ssh'?executeRemote(request):executeLocal(request));
        const data=result.data as CommandCapability|undefined;
        if(direct)return result.ok && data?.nativeServer===true ? {nativeServer:true} :
            {reason:'Il terminale diretto richiede un runner Linux aggiornato e un account non root. Nessun comando avviato.'};
        if(result.ok && data?.commandSandbox==='linux-bwrap-v1')return {commandSandbox:data.commandSandbox};
        return {reason:'Il runner richiede bwrap senza setuid e uno scope systemd utente con limiti memoria/processi/CPU verificabili.'};
    }catch{signal.throwIfAborted();return {reason:direct?'Impossibile verificare il terminale diretto del server. Controlla la connessione e la versione del runner.':'Impossibile verificare il terminale confinato. Controlla la connessione e aggiorna il runner al protocollo command-capability-v1.'};}
}
