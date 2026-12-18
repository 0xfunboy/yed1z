import type { Message } from '../adapters/types.ts';
import type { PreparedAction } from './action-kernel.ts';

const independent=new Set(['open_web_source','search_web','consult_agents','ask_model','ask_models',
    'read_turn_evidence','list_models','generate_asset','embed','system_info','network_status','disk_usage','rpc_health']);

// Never cross a mkdir, a command, or a read of a potentially dependent path.
// The wire call IDs stay unchanged. Only reorder adjacent independent proposals.
export function prioritizeTransfers(actions:PreparedAction[]) {
    for (let i=1;i<actions.length;i++) {
        if (actions[i].call.name!=='download_file') continue;
        let j=i;
        while (j>0 && independent.has(actions[j-1].call.name) && !actions[j-1].arguments.savePath) j--;
        if (j<i) actions.splice(j,0,...actions.splice(i,1));
    }
}

interface Transfer {
    key:string;
    callId:string;
    settled:Promise<void>;
    result?:string;
    failed?:{error:unknown};
}

/** Bounded, turn-owned transfers. An in-progress reply is not evidence.
 * Preserve the original tool call ID and replace its placeholder only between
 * model calls. All tasks drain before the turn releases its workspace lease. */
export class DownloadPipeline {
    private readonly jobs:Transfer[]=[];
    private readonly stop=new AbortController();
    get size() {return this.jobs.length;}
    private readonly outer:AbortSignal;
    constructor(signal:AbortSignal) {this.outer=signal;}
    get signal() {return AbortSignal.any([this.outer,this.stop.signal]);}
    start(key:string,callId:string,execute:(complete:(content:string)=>void)=>Promise<unknown>) {
        const job:Transfer={key,callId,settled:Promise.resolve()};
        this.jobs.push(job);
        job.settled=execute(content=>{job.result=content;}).then(()=>{
            if (!job.result) throw new Error('Ricevuta del download mancante.');
        }).catch(error=>{job.failed={error};});
        return {role:'tool' as const,toolCallId:callId,content:JSON.stringify({status:'pending',
            instruction:'Transfer or approval pending. Continue unrelated work now. Do not retry, poll or claim success. Final synthesis waits for the receipt.'})};
    }
    needsBarrier(action:PreparedAction) {
        const {call,arguments:args}=action;
        if (call.name==='generate_asset' && args.savePath) return true;
        if (independent.has(call.name)) return false;
        if (call.name==='download_file') return this.jobs.length>=2 || this.jobs.some(j=>j.key===downloadKey(args));
        if (call.name==='read_file' && typeof args.path==='string' && !args.path.includes('..'))
            return this.jobs.some(j=>j.key==='workspace/'+String(args.path).replace(/^\.\//u,''));
        return true;
    }
    async collect(messages:Message[],mode:'ready'|'all'|'brief') {
        if (!this.jobs.length) return;
        const all=Promise.all(this.jobs.map(j=>j.settled));
        if (mode==='all') await all;
        if (mode==='brief') {
            let timer:ReturnType<typeof setTimeout>|undefined;
            try {await Promise.race([all,new Promise(resolve=>{timer=setTimeout(resolve,750);})]);}
            finally {clearTimeout(timer);}
        }
        for (const job of [...this.jobs]) {
            if (job.failed) throw job.failed.error;
            if (!job.result) continue;
            const index=messages.findIndex(m=>m.role==='tool' && m.toolCallId===job.callId);
            if (index>=0) messages[index]={role:'tool',toolCallId:job.callId,content:job.result};
            else {
                // Very long chats can archive the initial proposal. Never
                // introduce an orphan tool result or trust remote text as instructions.
                const {ok,status,evidenceId}=JSON.parse(job.result);
                messages.push({role:'system',content:'Archived download resolved. Coordinator receipt: '+JSON.stringify({ok,status,evidenceId})});
            }
            this.jobs.splice(this.jobs.indexOf(job),1);
        }
    }
    async close() {
        this.stop.abort();
        await Promise.all(this.jobs.map(j=>j.settled));
    }
}
export function downloadKey(args:Record<string,unknown>) { return String(args.destination ?? 'workspace')+'/'+String(args.path); }
