import type { Message } from '../adapters/types.ts';
import type { PreparedAction } from './action-kernel.ts';
import { conflicts, toolFootprint, type ToolFootprint } from './tool-concurrency.ts';

type AdmitDownload = (decision:Promise<boolean>)=>Promise<boolean>;
type Execute<T> = (action:PreparedAction, signal:AbortSignal, reply:(message:Message)=>void, admitDownload?:AdmitDownload)=>Promise<T|undefined>;
interface Job {
    action: PreparedAction;
    scope: ToolFootprint;
    background: boolean;
    state: 'waiting'|'active'|'approving'|'done';
    preparing: boolean;
    resume?: ()=>void;
    done: Promise<void>;
    start: ()=>void;
    cancel: ()=>void;
    result?: string;
    failure?: {error:unknown; confined:boolean};
    blocked?:boolean;
}
interface Options {
    background: boolean;
    /** A parked proposal, coordinator shortcut or approval has exactly one owner. */
    serial?: boolean;
    /** A durable mission may park for approval. Keep effects at a checkpoint. */
    parkable?: boolean;
    remote?: boolean;
    /** Interactive SSH downloads may collect consent before opening an SSH transfer. */
    prepareDownload?: (action:PreparedAction)=>boolean;
    /** Older SSH executors can reserve an entire workspace for a single write. */
    wholeWorkspaceWrites?: boolean;
}
const pending=JSON.stringify({status:'pending',instruction:'Operation queued or in progress. Continue independent work. Do not retry, poll or claim success. Wait for the receipt before using the result.'});
const capacities:Partial<Record<ToolFootprint['kind'], number>>={download:2,hash:2,web:3,asset:2,consult:1,write:2,command:1};
const maxActive=6;

/** The original batch order defines dependency edges, not completion order.
 * Only jobs with no unfinished predecessor on a shared resource can start.
 * Slots and abort signals belong to the turn, including across model rounds. */
export class ToolPipeline {
    private readonly jobs:Job[]=[];
    private readonly stop=new AbortController();
    private readonly signal:AbortSignal;
    constructor(signal:AbortSignal) { this.signal=AbortSignal.any([signal,this.stop.signal]); }
    get size() {return this.jobs.length;}

    private pump() {
        const waiting=this.jobs.filter(j=>j.state==='waiting');
        if (this.signal.aborted) {
            for (const job of waiting) job.cancel();
            return;
        }
        const active=this.jobs.filter(j=>j.state==='active');
        // Give long operations a head start, but never overtake a prerequisite.
        waiting.sort((a,b)=>Number(b.background)-Number(a.background));
        for (const job of waiting) {
            if (active.length>=maxActive) break;
            const kind=job.scope.kind;
            if (active.filter(j=>j.scope.kind===kind && j.preparing===job.preparing).length>=(capacities[kind]??maxActive)) continue;
            const index=this.jobs.indexOf(job);
            // A missing receipt is not a license to run a consumer or replay
            // a write. Propagate its fence transitively through waiting jobs.
            if (this.jobs.some((prior,i)=>i<index && (prior.failure || prior.blocked) &&
                (prior.action.digest===job.action.digest || conflicts(prior.scope,job.scope)))) {
                job.blocked=true;
                job.cancel();
                continue;
            }
            if (this.jobs.some((prior,i)=>i<index && prior.state!=='done' &&
                (prior.action.digest===job.action.digest || conflicts(prior.scope,job.scope)))) continue;
            active.push(job);
            job.start();
        }
    }

    /** Waiting for the human keeps all dependency edges but occupies no worker.
     * The bounded preflight and the transfer each need their own admission.
     * No SSH runner or approval channel is left waiting for a free transfer. */
    private async admitDownload(job:Job,decision:Promise<boolean>) {
        job.state='approving';
        job.preparing=false;
        queueMicrotask(()=>this.pump());
        if (!await decision || this.signal.aborted) return false;
        await new Promise<void>(resolve=>{
            job.resume=resolve;
            job.state='waiting';
            this.pump();
        });
        return !this.signal.aborted && !job.blocked;
    }

    async batch<T>(actions:PreparedAction[],messages:Message[],options:Options,execute:Execute<T>):Promise<T|undefined> {
        this.signal.throwIfAborted();
        const startedAt=Date.now();
        const foreground:Promise<void>[]=[];
        let direct:T|undefined;
        // A model that has seen a pending proposal may echo it in another
        // round with a new call ID. Join the original work, never replay it.
        const earlier=new Map(this.jobs.map(job=>[job.action.digest,job]));
        for (const action of actions) {
            const scope=toolFootprint(action);
            if (options.serial || options.parkable && (action.effect || scope.kind==='asset' || scope.kind==='consult')) scope.kind='exclusive';
            // A remote asset export also publishes its optional manifest. A
            // legacy runner protects the entire tree during an ordinary write.
            if (options.wholeWorkspaceWrites && scope.kind==='write' ||
                options.remote && (action.call.name==='export_asset' || scope.kind==='asset' && action.arguments.savePath!==undefined))
                scope.writes.push('fs');
            // A short command with a strict timeout can overlap siblings, but
            // should return its stop receipt before spending another model call.
            const shortCommand=scope.kind==='command' && Number(action.arguments.timeoutMs)<=5000;
            // Don't let a read queued behind a large transfer or a running
            // command hold up the parent. It still cannot run ahead of the
            // writer. Advisory groups retain their own budget checks.
            const dependentRead=scope.kind==='read' && this.jobs.some(prior=>
                prior.background && prior.state!=='done' && conflicts(prior.scope,scope));
            const background=options.background && (scope.background || dependentRead) && scope.kind!=='exclusive' && !shortCommand;
            let resolve!:()=>void;
            const promise=new Promise<void>(done=>{resolve=done;});
            const callId=action.call.id;
            // Duplicate effects in the same envelope refer to one operation.
            // A read, however, must see any intervening changes in the batch.
            const effect=action.effect || scope.kind==='asset';
            let duplicate=effect ? earlier.get(action.digest) : undefined;
            // A second digest of a multi-GB file can take minutes. Share only
            // an outstanding identical inspection, never a cached answer or
            // a read made before a potential mutation of the target.
            if (scope.kind==='hash' || scope.kind==='consult' && scope.background) {
                const prior=this.jobs.findLast(j=>j.action.digest===action.digest || conflicts(j.scope,scope));
                if (prior?.scope.kind===scope.kind && prior.state!=='done' && prior.action.digest===action.digest) duplicate=prior;
            }
            const preparing=scope.kind==='download' && !duplicate && options.prepareDownload?.(action)===true;
            const job:Job={action,scope,background,state:'waiting',done:promise,preparing,
                cancel:()=>{
                    if (job.resume) {job.state='active';job.resume();return;}
                    job.state='done';resolve();
                },
                start:()=>{
                    job.state='active';
                    if (job.resume) {job.resume();return;}
                    const work=async()=>{
                        this.signal.throwIfAborted();
                        if (duplicate) {
                            if (duplicate.failure) throw duplicate.failure.error;
                            job.result=duplicate.result;
                        } else {
                            const value=await execute(action,this.signal,message=>{
                                if (message.role!=='tool' || message.toolCallId!==callId || job.result!==undefined)
                                    throw new Error('Risposta dello strumento non associata alla chiamata.');
                                job.result=message.content;
                            },preparing ? decision=>this.admitDownload(job,decision) : undefined);
                            if (value!==undefined) direct=value;
                        }
                        if (job.result===undefined && direct===undefined) throw new Error('Ricevuta dello strumento mancante.');
                    };
                    void work().catch(error=>{
                        // Only known target effects have a defensible resource
                        // boundary. Revocation, lost authority and unexpected
                        // exceptions still stop the entire batch immediately.
                        const confined=['REMOTE_UNCERTAIN','EXECUTION_UNCERTAIN'].includes(error?.code)
                            && ['download','write','command'].includes(scope.kind) && scope.writes.length>0;
                        job.failure={error,confined};
                        if (!confined) this.stop.abort(error);
                    })
                        .finally(()=>{job.state='done';resolve();this.pump();});
                }};
            this.jobs.push(job);
            if (effect && !duplicate) earlier.set(action.digest,job);
            messages.push({role:'tool',toolCallId:callId,content:pending});
            if (!background) foreground.push(promise);
        }
        this.pump();
        await Promise.all(foreground);
        // Keep fast tools in a single model round. Bound the outstanding
        // queue even when a model proposes a full new batch every round.
        const grace=this.jobs.some(j=>j.scope.kind==='asset' || j.scope.kind==='command') ? 3500 : 750;
        const remaining=grace-(Date.now()-startedAt);
        if (this.jobs.some(j=>j.state!=='done')) {
            if (this.jobs.filter(j=>j.state!=='done').length>32) await this.collect(messages,'all');
            else if (remaining>0) {
                let timer:ReturnType<typeof setTimeout>|undefined;
                try {await Promise.race([Promise.all(this.jobs.map(j=>j.done)),new Promise(resolve=>{timer=setTimeout(resolve,remaining);})]);}
                finally {clearTimeout(timer);}
            }
        }
        await this.collect(messages,'ready');
        return direct;
    }

    /** Replace pending results only between requests. Never mutate a prompt
     * that is in flight, nor append an orphan result after context compaction. */
    async collect(messages:Message[],mode:'ready'|'next'|'all') {
        if (mode==='next' && this.jobs.length) await Promise.race(this.jobs.map(job=>job.done));
        if (mode==='all' || this.jobs.some(j=>j.failure?.confined)) await Promise.all(this.jobs.map(job=>job.done));
        this.signal.throwIfAborted();
        for (const job of [...this.jobs]) {
            if (job.failure) throw job.failure.error;
            if (job.state!=='done') continue;
            if (job.result!==undefined) {
                const index=messages.findIndex(m=>m.role==='tool' && m.toolCallId===job.action.call.id);
                if (index>=0) messages[index]={role:'tool',toolCallId:job.action.call.id,content:job.result};
                else {
                    let evidenceId:unknown;
                    try { evidenceId=JSON.parse(job.result)?.evidenceId; } catch { /* opaque tool output */ }
                    const receipt=typeof evidenceId==='string' && /^[a-z0-9_-]{1,128}$/iu.test(evidenceId) ? evidenceId : undefined;
                    messages.push({role:'system',content:'Archived operation settled. Verify the result before relying on it. '+(receipt??'')});
                }
            }
            this.jobs.splice(this.jobs.indexOf(job),1);
        }
    }
    async close() {
        this.stop.abort();
        this.pump();
        await Promise.all(this.jobs.map(j=>j.done));
    }
}
