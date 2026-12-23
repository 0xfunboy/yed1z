import type { ExecutionResult } from '../execution/types.ts';

/** Explicit requests to recover a transfer can be fulfilled without a write
 * when the files already match. This classifier grants no permissions. */
export function asksForTransferRecovery(goal:string) {
    return /\b(?:downloads?|dowloads?|donwloads?|scaricamenti?|trasferimenti?|transfers?)\b/iu.test(goal) &&
        /\b(?:recupera|riprendi|riprova|completa|ripara|ritenta|retry|resume|recover|finish|repair)\b/iu.test(goal) &&
        !/\b(?:non|senza|never|don't|do not|without) (?:scaricare|riprendere|recuperare|riscaricare|modificare|download|retry|resume|recover)\b/iu.test(goal);
}

const premature = /\b(?:non (?:ho|sono|ci sono|posso (?:più )?(?:usare|utilizzare))[^.?!\n]{0,55}\b(?:strumenti|tool)\b|(?:strumenti|tools?) (?:non (?:sono )?(?:più )?disponibili|(?:are )?(?:unavailable|no longer available))|no (?:more )?tools (?:are )?available|(?:per (?:proseguire|continuare)|riprendere) (?:in|nel) (?:un |il )?(?:turno successivo|prossimo turno)|(?:continue|resume) (?:in )?(?:a |the )?next turn)\b/iu;
const blocker = /\b(?:rifiutat[oaie]|negat[oaie]|annullat[oaie]|revocat[oaie]|autorizzazione necessaria|denied|cancelled|declined)\b/iu;
// A question mark cannot turn a request to copy commands into a missing
// user decision. Never execute the prose; request a fresh structured action.
export function manualHandoff(answer:string) {
    const text=answer.replace(/`{3}[^]*?`{3}/gu,' ');
    return /\b(?:esegui(?:re)?|lancia(?:re)?|incolla(?:re)?|avvia(?:re)?|copia(?:re)?|run|paste|execute)\b[^.?!\n]{0,65}\b(?:comand[oi]|terminale|script|shell|command|terminal|yourself)\b|\b(?:scrivimi|dimmi|rispondi|tell me|let me know)\s+[«"'“]?(?:fatto|finito|done|quando|when)\b/iu.test(text);
}

/** A declared independent next step warrants a review, not authority to
 * perform it. Only a direct completion request can trigger that review. */
export function defersIndependentWork(goal:string,answer:string) {
    const request=goal.trim().replace(/\s+/gu,' ');
    if(!/^(?:(?:ok|please|per favore)[, ]+)?(?:chiudi|completa|finisci|sistema|risolvi|porta a termine|finish|complete|resolve|close)\b/iu.test(request) ||
        /\b(?:aspetta|fermati|chiedimi|solo|soltanto|prima di|non|wait|stop|ask me|only|do not|don['’]t)\b/iu.test(request))return false;
    const text=answer.replace(/`{3}[^]*?`{3}|`[^`]*`/gu,' ').replace(/[*_]/gu,'');
    const offer=/\b(?:posso (?:già |anche |intanto |comunque )?(?:partire|iniziare|procedere|continuare|lavorare|implementare|scrivere|preparare)|i can (?:still |already )?(?:start|begin|continue|implement|prepare|work|proceed))\b/iu;
    return text.split(/[.?!\n]/u).some(sentence=>offer.test(sentence) &&
        /\b(?:intanto|nel frattempo|in parallelo|senza (?:dover )?(?:aspettare|attendere)|indipendentemente|meanwhile|in parallel|in the meantime|without waiting|independently)\b/iu.test(sentence) &&
        !/\b(?:non|solo se|previa|autorizza\w*|permess[oi]|consenso|approval|permission|unless|sudo|deploy|produzione|production)\b/iu.test(sentence));
}

const guide = 'Work to the original objective in this turn. Compare each requested outcome with actual receipts. Advance the missing steps now using the offered tools. Start independent work together. Never repeat a dispatched effect, bypass a denial, change destination without checking it or treat a receipt as permission. A missing decision blocks only the steps depending on it. Complete other authorized work before asking. Map each requested item to the actual outcome or the specific blocker. Use a completion count only for an explicit list with verifiable results. Never add isolated reruns to a cancelled or incomplete suite or call it green.';
const transfers = 'Check existing files at their actual destinations. Use inspect_file with expected SHA-256 from the verified manifest when available. Reading manifests or repeating directory listings does not verify binaries. Check the full set, including absent parts. For missing files use download_file only when offered, with a pinned URL and checksum, after checking placement and approvals. For a set larger than one batch, keep submitting the remaining files in bounded batches (up to 32 per batch). After the last verified receipt, execute requested tests with authorized tools in this same turn. Preparing a script, a preflight or a checksum is not an inference test. Do not overwrite or duplicate existing files.';

export class ChatObjective {
    readonly recovery:boolean;
    private verified=0;
    private missing=true;
    private blocked=false;
    private repairs=0;
    private readonly reads=new Map<string,string>();
    private lastTool?:string;
    retryOf(key:string) { return this.failed.get(key)?.evidenceId; }
    private readonly failed=new Map<string,{evidenceId:string;attempts:number;retryAfter:number}>();
    failedRead(key:string) {
        const previous=this.failed.get(key);
        if(!previous || Date.now()>=previous.retryAfter && previous.attempts<2) return;
        return {evidenceId:previous.evidenceId,attempts:previous.attempts};
    }
    recordRead(name:string,key:string,result:ExecutionResult,evidenceId:string,effect:boolean) {
        this.lastTool=name;
        // Only a successful state change can invalidate a negative observation.
        // Never treat a refused action as an invitation to try it again.
        if(effect && result.ok) {
            for(const entry of this.failed.values()) if(entry.retryAfter!==Infinity && entry.attempts<2) entry.retryAfter=0;
        }
        if(effect) return;
        if(result.ok) {
            this.failed.delete(key);
        } else {
            const attempts=(this.failed.get(key)?.attempts??0)+1;
            this.failed.set(key,{evidenceId,attempts,retryAfter:result.denied ? Infinity : Date.now()+30_000});
        }
    }
    constructor(recovery:boolean) { this.recovery=recovery; }

    get unmet() {return this.recovery && this.missing;}
    reconcile(report:import('./delivery.ts').Delivery|undefined) {
        if(!this.recovery || !report) return;
        this.missing=report.items.some(row=>row.kind==='download' && row.status==='pending');
        if(report.verified>this.verified) this.repairs=0;
        this.verified=report.verified;
        this.blocked=report.items.some(row=>row.status==='denied'||row.status==='expired');
    }
    get instruction() {return guide+(this.recovery ? ' '+transfers : '');}

    /** Retain the immutable evidence. A redundant provider result only needs
     * the previous receipt reference. Every read still runs against the host. */
    repeat(name:string,digest:string,outputHash:string,id:string) {
        if (!['list_files','read_file','search_files','find_files','inspect_file'].includes(name)) return;
        const key=digest+outputHash;
        const previous=this.reads.get(key);
        if (!previous) this.reads.set(key,id);
        return previous;
    }
    redirect(stale:number) {
        return 'NO NEW EVIDENCE after '+stale+' repeated rounds'+(this.lastTool?' ('+this.lastTool+')':'')+
            '. Change approach now. Use the observations above instead of repeating the same query. Try a different permitted operation, selector or source. '+this.instruction;
    }
    reportsMissing(answer:string) {
        return this.recovery && !this.blocked &&
            /\b(?:(?<!non )manca(?:no)? (?!zero|nessun|nulla|niente)|restano da (?:ri)?scaricare|restano da (?:scaricare|verificare)|ancora da (?:scaricare|recuperare)|still missing|remaining to download|not yet downloaded)\b/iu.test(answer);
    }
    abandoned(answer:string) {return premature.test(answer.replace(/`[^`]*`/gu,'')) && !blocker.test(answer) && !this.blocked;}
    // A real user question or refusal must not be interpreted as permission.
    canRepair(answer:string,independent=false,handoff=false) {
        if ((!independent && (this.blocked || blocker.test(answer))) || this.repairs>=2 || !handoff && answer.trimEnd().endsWith('?') && !this.abandoned(answer)) return false;
        this.repairs++;
        return true;
    }
}
