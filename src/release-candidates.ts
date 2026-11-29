import type { Evidence, Project, Run, User, VerificationReceipt } from './contracts.ts';
import type { Store } from './store.ts';
import { assert, hash, now, object, str } from './util.ts';
import { relativePath } from './execution/workspace.ts';

export interface ReleaseModule { name: string; path: string; originProjectId: string; }
export interface ReleaseProfile { label: string; modules: ReleaseModule[]; reviewPaths: string[]; }
export interface ModuleVersion extends ReleaseModule { objectId: string; objectType: 'blob' | 'tree' | 'commit'; mode: string; }
export interface CandidateBill {
    schema: 1; label: string; projectId: string; runId: string; repositoryId: string; baseCommit: string; candidateCommit: string;
    modules: ModuleVersion[]; integrationTests: Array<{recipeId: string; evidenceId: string}>;
    artifactDigest: string; workspaceDigest: string; reviewEvidenceIds: string[]; digest: string;
}
export interface ModulePromotion {
    id: string; projectId: string; module: string; revision: number; version: ModuleVersion;
    runId: string; billDigest: string; actorId: string; promotedAt: string;
}
export interface CandidateSummary {
    bill: CandidateBill; verifiedAt: string; promotedRef?: string; releasedAt?: string;
    moduleStates: Array<{module: string; state: 'tested'|'update-available'|'origin-inaccessible'; currentRevision?: number; availableVersion?: string}>;
}

function safePath(value: unknown): string {
    const s = str(value,'Percorso relativo',300);
    assert(!s.startsWith('-') && !s.includes(':') && !/[\x00-\x1f\x7f]/u.test(s) &&
        s.split('/').every(part=>part && part!=='.' && part!=='..'),400,'MODULE_PATH','Percorso relativo non valido.');
    try { relativePath(s); } catch { assert(false,400,'MODULE_PATH','Percorso del modulo protetto o non valido.'); }
    return s;
}
export function releaseProfile(store: Store, user: User, project: Project, input: unknown): ReleaseProfile | undefined {
    if (input === null) return undefined;
    const p=object(input);
    assert(Array.isArray(p.modules) && p.modules.length<=24 && Array.isArray(p.reviewPaths) && p.reviewPaths.length<=24,
        400,'RELEASE_PROFILE','Max 24 moduli e 24 percorsi di revisione.');
    const modules: ReleaseModule[]=p.modules.map(raw=>{
        const m=object(raw),name=str(m.name,'Nome modulo',80),originProjectId=m.originProjectId?str(m.originProjectId,'Progetto origine',100):project.id;
        assert(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u.test(name),400,'MODULE_NAME','Il nome del modulo ammette lettere, cifre, punti, trattini e underscore.');
        if(originProjectId!==project.id) store.projectFor(user,originProjectId);
        return {name,path:safePath(m.path),originProjectId};
    });
    assert(new Set(modules.map(m=>m.name)).size===modules.length,400,'MODULE_NAME','Ogni modulo deve avere un nome distinto nella RC.');
    return {label:str(p.label,'RC',100),modules,reviewPaths:[...new Set(p.reviewPaths.map(safePath))]};
}
export { reviewEvidence, observedRead, confirmReviewReads } from './orchestration/review-evidence.ts';
export function candidateBill(store: Store, run: Run, receipt: VerificationReceipt, versions:ModuleVersion[], reads:string[]): CandidateBill {
    const profile=run.spec?.releaseProfile,w=run.worktree;
    assert(profile && w?.candidateCommit && receipt.gitCommit===w.candidateCommit && receipt.artifactDigest,409,'RC_WORKTREE','Serve la verifica del worktree candidato.');
    const integrationTests=(run.spec?.verifyRecipeIds??[]).map(recipeId=>{
        const evidenceId=receipt.evidenceIds.find(id=>{
            const e=store.get<Evidence>('evidence',id);
            return e?.kind==='test'&&e.ok&&e.runId===run.id&&e.projectId===run.projectId&&e.title===recipeId;
        });
        assert(evidenceId,409,'RC_TEST_REQUIRED','Manca la prova della ricetta '+recipeId+' sul candidato.');
        return {recipeId,evidenceId};
    });
    assert(integrationTests.length,409,'RC_TEST_REQUIRED','La RC richiede almeno una verifica di integrazione.');
    const content={schema:1 as const,label:profile.label,projectId:run.projectId,runId:run.id,repositoryId:w.sourceRepository,baseCommit:w.baseCommit,
        candidateCommit:w.candidateCommit,modules:versions,integrationTests,artifactDigest:receipt.artifactDigest,workspaceDigest:receipt.workspaceDigest,reviewEvidenceIds:reads};
    return {...content,digest:hash(JSON.stringify(content))};
}
function visibleProject(store: Store,user: User,id:string): boolean {
    const p=store.get<Project>('project',id);
    return !!p && (p.ownerId===user.id || p.memberIds.includes(user.id) || user.role==='admin');
}
function promotionKey(projectId:string,name:string):string{return 'mod_'+hash(JSON.stringify([projectId,name]));}
function summary(store:Store,user:User,run:Run):CandidateSummary {
    const bill=run.verification!.deliveryBill!;
    return {bill,verifiedAt:run.verification!.verifiedAt,promotedRef:run.worktree?.promotedRef,releasedAt:run.releasedAt,
        moduleStates:bill.modules.map(m=>{
            if(!visibleProject(store,user,m.originProjectId))return {module:m.name,state:'origin-inaccessible'};
            const current=store.get<ModulePromotion>('module-promotion',promotionKey(m.originProjectId,m.name));
            return {module:m.name,state:current && (current.version.objectId!==m.objectId||current.version.mode!==m.mode)?'update-available':'tested',
                currentRevision:current?.revision??0,availableVersion:current?.version.objectId};
        })};
}
export function candidates(store:Store,user:User,projectId:string,before=0):{items:CandidateSummary[];nextCursor:number|null} {
    store.projectFor(user,projectId);
    assert(Number.isSafeInteger(before)&&before>=0,400,'CURSOR','Cursore RC non valido.');
    const rows=store.db.prepare(`SELECT rowid AS sequence,data FROM entities WHERE kind='run' AND project=?
        AND json_extract(data,'$.verification.deliveryBill.schema')=1 AND (?=0 OR rowid<?) ORDER BY rowid DESC LIMIT 21`).all(projectId,before,before);
    const page=rows.slice(0,20);
    return {items:page.map(row=>summary(store,user,JSON.parse(String(row.data)))),nextCursor:rows.length>20?Number(page.at(-1)!.sequence):null};
}
export function publishModule(store:Store,user:User,projectId:string,input:Record<string,unknown>) {
    const project=store.projectFor(user,projectId);
    assert((user.role==='operator'||user.role==='admin') && (project.ownerId===user.id||user.role==='admin'),403,'FORBIDDEN','La pubblicazione richiede il responsabile operatore o un amministratore.');
    const run=store.get<Run>('run',str(input.runId,'RC',100)),bill=run?.verification?.deliveryBill;
    assert(run?.projectId===projectId&&bill&&run.verificationPassed&&run.worktree?.promotedRef&&run.worktree.promotedDigest===run.verification?.digest,409,'RC_UNPROMOTED','Promuovi prima il candidato Git verificato.');
    assert(input.billDigest===bill.digest,409,'RC_CHANGED','La distinta selezionata è cambiata.');
    const version=bill.modules.find(m=>m.name===input.module&&m.originProjectId===projectId);
    assert(version,400,'MODULE_ORIGIN','La pubblicazione spetta al progetto origine del modulo.');
    const key=promotionKey(projectId,version.name);
    const promoted=store.transaction(()=>{
        const prev=store.get<ModulePromotion>('module-promotion',key);
        if(prev?.billDigest===bill.digest)return prev;
        assert(input.expectedRevision===(prev?.revision??0),409,'MODULE_CHANGED','Una nuova versione è stata già pubblicata. Ricarica le RC.');
        const promotion={id:key,projectId,module:version.name,revision:(prev?.revision??0)+1,version,runId:run.id,billDigest:bill.digest,actorId:user.id,promotedAt:now()};
        store.put('module-promotion-log',{...promotion,id:key+'_'+promotion.revision});
        return store.put('module-promotion',promotion);
    });
    const impacted=store.db.prepare("SELECT id,data FROM entities WHERE kind='project' AND json_type(data,'$.releaseProfile')='object'").all()
        .filter(row=>visibleProject(store,user,String(row.id))).flatMap(row=>{
            const other=JSON.parse(String(row.data)) as Project,profile=other.releaseProfile!;
            const dep=profile.modules.find(m=>m.originProjectId===projectId&&m.name===version.name);
            if(!dep)return [];
            const previous=store.db.prepare(`SELECT data FROM entities WHERE kind='run' AND project=?
                AND json_extract(data,'$.verification.deliveryBill.label')=? ORDER BY rowid DESC LIMIT 1`).get(other.id,profile.label);
            const previousRun=previous?JSON.parse(String(previous.data)) as Run:undefined,verified=previousRun?.verification?.deliveryBill;
            const spec=previousRun?.spec;
            const sameConfiguration=spec && spec.targetId===other.targetId && spec.workspace===other.workspace &&
                JSON.stringify(spec.releaseProfile)===JSON.stringify(profile) && JSON.stringify(spec.verifyRecipeIds)===JSON.stringify(other.verifyRecipeIds);
            const current=verified?.modules.find(m=>m.name===version.name&&m.originProjectId===projectId&&m.path===dep.path);
            return [{projectId:other.id,label:profile.label,verifiedBill:verified?.digest,
                candidateCommit:verified?.candidateCommit, integrationTests:verified?.integrationTests,
                state:sameConfiguration&&current?.objectId===version.objectId&&current?.mode===version.mode?'tested' as const:'pending' as const}];
        });
    return {promotion:promoted,impacted};
}
