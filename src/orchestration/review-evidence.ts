import type { Evidence, Run } from '../contracts.ts';
import type { Store } from '../store.ts';
import { assert } from '../util.ts';

export function reviewEvidence(store: Store, run: Run, expected: Map<string,string>): string[] {
    if(!expected.size) return [];
    const task=run.tasks.find(t=>t.id===run.checkpoint?.reviewTaskId && t.role==='reviewer' && t.status==='succeeded');
    assert(task,409,'REVIEW_SOURCE_REQUIRED','Serve la revisione dei sorgenti del candidato.');
    const evidenceIds: string[]=[];
    const reads = deliveredReviewReads(store,run,task);
    for(const [path,sha] of expected){
        const coverage=reviewReadCoverage(reads,path,sha);
        assert(coverage.complete,409,'REVIEW_SOURCE_REQUIRED','Il revisore deve leggere le righe del candidato con read_file: '+path);
        evidenceIds.push(...coverage.evidenceIds);
    }
    return [...new Set(evidenceIds)];
}
interface ObservedRead { path:string;sha256:string;first:number;last:number;lines:number;delivered:boolean; }
export function deliveredReviewReads(store: Store, run: Run, task: Run['tasks'][number]) {
    const attemptId = task.attempts?.at(-1)?.id;
    return task.evidenceIds.flatMap(id=>{
        const e=store.get<Evidence>('evidence',id);
        if(!e?.ok || e.kind!=='tool' || e.runId!==run.id || e.projectId!==run.projectId || e.taskId!==task.id ||
            e.title!=='read_file' || (attemptId && e.details?.attemptId!==attemptId)) return [];
        const r=e.details?.sourceRead as ObservedRead|undefined;
        if(!r || !(r.delivered || store.get('review-input','ri_'+id))) return [];
        return [{...r,evidenceId:id}];
    });
}
export function reviewReadCoverage(reads:ReturnType<typeof deliveredReviewReads>,path:string,sha:string) {
    const ranges=reads.filter(r=>r.path===path && r.sha256===sha).sort((a,b)=>a.first-b.first);
    const evidenceIds:string[]=[];
    let covered=0,total=0;
    for(const r of ranges) {
        if(r.first>covered+1 || r.last<=covered)continue;
        total=r.lines;covered=r.last;evidenceIds.push(r.evidenceId);
    }
    return {complete:total>0 && covered===total, evidenceIds, inspected:ranges.length>0};
}
export function observedRead(tool: string, args: unknown, result: {ok:boolean;data?:unknown}, delivered=false): {sourceRead?:ObservedRead} {
    if(tool!=='read_file'||!result.ok||!args||typeof args!=='object'||!result.data||typeof result.data!=='object')return {};
    const a=args as Record<string,unknown>,r=result.data as Record<string,unknown>;
    if(typeof a.path!=='string'||typeof r.sha256!=='string'||!r.completeLines||!Number.isSafeInteger(r.firstLine)||!Number.isSafeInteger(r.lastLine)||
        !Number.isSafeInteger(r.totalLines)||Number(r.firstLine)<1||Number(r.lastLine)<Number(r.firstLine)||Number(r.lastLine)>Number(r.totalLines))return {};
    return {sourceRead:{path:a.path,sha256:r.sha256,first:Number(r.firstLine),last:Number(r.lastLine),lines:Number(r.totalLines),delivered}};
}
/** Record only complete information actually supplied to a successful provider call. */
export function confirmReviewReads(store:Store,run:Run,taskId:string,messages:ReadonlyArray<{role:string;content:string}>) {
    const receipts = new Set<string>();
    for (const message of messages) {
        if(message.role!=='tool') continue;
        const body=JSON.parse(message.content) as {evidenceId?:string;contextExcerpt?:unknown;id?:string;runId?:string;outputHashScope?:string};
        if(!body.contextExcerpt && body.runId===run.id && body.outputHashScope==='recorded-output' && body.id) receipts.add(body.id);
        if(!body.evidenceId || body.contextExcerpt)continue;
        const evidence=store.get<Evidence>('evidence',body.evidenceId), read=evidence?.details?.sourceRead as ObservedRead|undefined;
        if(!evidence || evidence.runId!==run.id || evidence.projectId!==run.projectId || evidence.taskId!==taskId || !read || read.delivered)continue;
        if(!store.get('review-input','ri_'+evidence.id))store.put('review-input',{id:'ri_'+evidence.id,projectId:run.projectId,runId:run.id,taskId,evidenceId:evidence.id});
    }
    return receipts;
}
