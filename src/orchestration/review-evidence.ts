import type { Evidence, Run } from '../contracts.ts';
import type { Store } from '../store.ts';
import { assert } from '../util.ts';

export function reviewEvidence(store: Store, run: Run, expected: Map<string,string>): string[] {
    if(!expected.size) return [];
    const task=run.tasks.find(t=>t.id===run.checkpoint?.reviewTaskId && t.role==='reviewer' && t.status==='succeeded');
    assert(task,409,'REVIEW_SOURCE_REQUIRED','Serve la revisione dei sorgenti del candidato.');
    const evidenceIds: string[]=[];
    const attemptId = task.attempts?.at(-1)?.id;
    const reads=task.evidenceIds.map(id=>store.get<Evidence>('evidence',id)).filter(e=>e?.ok && e.kind==='tool' && e.runId===run.id && e.projectId===run.projectId && e.taskId===task.id && e.title==='read_file' && (!attemptId || e.details?.attemptId===attemptId));
    for(const [path,sha] of expected){
        const ranges=reads.flatMap(e=>{
            const r=e?.details?.sourceRead as ObservedRead|undefined;
            const received=r?.delivered || (e && store.get<{id:string;runId:string;taskId:string}>('review-input','ri_'+e.id));
            return received && r?.path===path && r.sha256===sha ? [{...r,evidenceId:e!.id}] : [];
        }).sort((a,b)=>a.first-b.first);
        let covered=0,total=0;
        for(const r of ranges) {
            if(r.first>covered+1 || r.last<=covered)continue;
            total=r.lines;covered=r.last;evidenceIds.push(r.evidenceId);
        }
        assert(total>0 && covered===total,409,'REVIEW_SOURCE_REQUIRED','Il revisore deve leggere le righe del candidato con read_file: '+path);
    }
    return [...new Set(evidenceIds)];
}
interface ObservedRead { path:string;sha256:string;first:number;last:number;lines:number;delivered:boolean; }
export function observedRead(tool: string, args: unknown, result: {ok:boolean;data?:unknown}, delivered=false): {sourceRead?:ObservedRead} {
    if(tool!=='read_file'||!result.ok||!args||typeof args!=='object'||!result.data||typeof result.data!=='object')return {};
    const a=args as Record<string,unknown>,r=result.data as Record<string,unknown>;
    if(typeof a.path!=='string'||typeof r.sha256!=='string'||!r.completeLines||!Number.isSafeInteger(r.firstLine)||!Number.isSafeInteger(r.lastLine)||
        !Number.isSafeInteger(r.totalLines)||Number(r.firstLine)<1||Number(r.lastLine)<Number(r.firstLine)||Number(r.lastLine)>Number(r.totalLines))return {};
    return {sourceRead:{path:a.path,sha256:r.sha256,first:Number(r.firstLine),last:Number(r.lastLine),lines:Number(r.totalLines),delivered}};
}
/** Record only complete information actually supplied to a successful provider call. */
export function confirmReviewReads(store:Store,run:Run,taskId:string,messages:ReadonlyArray<{role:string;content:string}>) {
    for (const message of messages) {
        if(message.role!=='tool') continue;
        const body=JSON.parse(message.content) as {evidenceId?:string;contextExcerpt?:unknown};
        if(!body.evidenceId || body.contextExcerpt)continue;
        const evidence=store.get<Evidence>('evidence',body.evidenceId), read=evidence?.details?.sourceRead as ObservedRead|undefined;
        if(!evidence || evidence.runId!==run.id || evidence.projectId!==run.projectId || evidence.taskId!==taskId || !read || read.delivered)continue;
        if(!store.get('review-input','ri_'+evidence.id))store.put('review-input',{id:'ri_'+evidence.id,projectId:run.projectId,runId:run.id,taskId,evidenceId:evidence.id});
    }
}
