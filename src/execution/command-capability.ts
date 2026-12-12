import { executeLocal } from './local.ts';
import { executeRemote } from './remote.ts';
import type { ExecutionTarget } from './types.ts';

export interface CommandCapability { commandSandbox?:'linux-bwrap-v1'; reason?:string }
/** Probe the actual execution host before advertising a tool. Never persist this observation as a grant. */
export async function getCommandCapability(target:ExecutionTarget,signal:AbortSignal):Promise<CommandCapability> {
    signal.throwIfAborted();
    if(target.kind==='editor')return target.commandSandbox==='linux-bwrap-v1'?{commandSandbox:target.commandSandbox}:
        {reason:'Puoi eseguire i comandi manualmente in Terminale su Questo PC. I comandi automatici della chat richiedono un ambiente Linux con bwrap e systemd utente attivi o un server compatibile.'};
    try {
        const request={target,operation:{kind:'command-capability' as const},signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),approve:async()=>false};
        const result=await (target.kind==='ssh'?executeRemote(request):executeLocal(request));
        const data=result.data as CommandCapability|undefined;
        if(result.ok && data?.commandSandbox==='linux-bwrap-v1')return {commandSandbox:data.commandSandbox};
        return {reason:'Il runner richiede bwrap senza setuid e uno scope systemd utente con limiti memoria/processi/CPU verificabili.'};
    }catch{signal.throwIfAborted();return {reason:'Impossibile verificare il terminale confinato. Controlla la connessione e aggiorna il runner al protocollo command-capability-v1.'};}
}
