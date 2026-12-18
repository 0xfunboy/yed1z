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
const guide = 'Work to the original objective in this turn. Compare every requested outcome with actual receipts. Advance the missing steps now using the offered tools. Start independent work together. Never repeat a dispatched effect, bypass a denial, change destination without checking it or treat a receipt as permission. Stop for a real constraint or missing user decision and identify it precisely.';
const transfers = 'Check existing files at their actual destinations. Use inspect_file with expected SHA-256 from the verified manifest when available. Reading manifests or repeating directory listings does not verify binaries. Check the full set, including absent parts. For missing files use download_file only when offered, with a pinned URL and checksum, after checking placement and approvals. Do not overwrite or duplicate existing files.';

export class ChatObjective {
    readonly recovery:boolean;
    private readonly mismatches=new Set<string>();
    private readonly verified = new Set<string>();
    private blocked=false;
    private repairs=0;
    private readonly reads=new Map<string,string>();
    private lastTool?:string;
    constructor(recovery:boolean) { this.recovery=recovery; }

    get unmet() {return this.recovery && !this.blocked && (!this.verified.size || !!this.mismatches.size);}
    get instruction() {return guide+(this.recovery ? ' '+transfers : '');}

    observe(name:string,args:Record<string,unknown>,result:ExecutionResult) {
        this.lastTool=name;
        if (!this.recovery) return;
        const key=JSON.stringify([args.destination??'workspace',args.path]);
        if (result.denied && (name==='download_file' || name==='create_directory')) this.blocked=true;
        const hashCheck=name==='inspect_file' && !!args.sha256;
        if (!hashCheck && name!=='download_file') return;
        const data=result.data as {matches?:boolean;verified?:boolean}|undefined;
        if (result.ok && (hashCheck ? data?.matches===true : data?.verified===true)) {
            this.mismatches.delete(key);
            if (!this.verified.has(key)) this.repairs=0;
            this.verified.add(key);
        } else {
            this.verified.delete(key);
            this.mismatches.add(key);
        }
    }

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
    canRepair(answer:string) {
        if (this.blocked || blocker.test(answer) || this.repairs>=2 || answer.trimEnd().endsWith('?') && !this.abandoned(answer)) return false;
        this.repairs++;
        return true;
    }
}
