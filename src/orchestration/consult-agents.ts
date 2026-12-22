import { validateActionArguments } from '../action-validation.ts';
import type { ToolDefinition } from '../adapters/types.ts';
import type { ModelRoute, Provider, User } from '../contracts.ts';
import type { ExecutionResult } from '../execution/types.ts';
import { localInferenceSource } from '../inference-sources.ts';
import type { Orchestrator } from '../orchestrator.ts';
import { freshRouteEstimate } from '../route-cost.ts';
import { RouteRouter } from '../routing.ts';
import { defaultConsultationPolicy } from '../shared/consultation-policy.ts';
import { effectiveTaskRole, projectTeamProfile } from '../team-profile.ts';
import type { TeamProfile } from '../team-contracts.ts';
import { hash } from '../util.ts';
import { consult, type ConsultContext } from './consult.ts';
import { canConsult } from './consult-model.ts';
import { publicText } from './consult-input.ts';

const roles={
    analysis:{route:'researcher',authority:'read',instruction:'Analyze the facts and flag missing information.'},
    planning:{route:'researcher',authority:'read',instruction:'Propose independent work packages, dependencies and acceptance checks.'},
    code:{route:'coder',authority:'write',instruction:'Propose focused implementation code. Do not claim to have applied it.'},
    testing:{route:'reviewer',authority:'review',instruction:'Design test cases with inputs, expectations and likely edge cases.'},
    review:{route:'reviewer',authority:'review',instruction:'Review for concrete defects, impact and verification steps.'}
} as const;
const tokens={easy:512,medium:1024,hard:2048};
interface Question {
    question:string;
    category:keyof typeof roles;
    difficulty:keyof typeof tokens;
    files?:string[];
    images?:string[];
}
interface Context extends Pick<ConsultContext,'user'|'run'|'task'|'signal'|'checkAuthority'|'readFile'|'approveCloud'> {
    host:Orchestrator;
    routeId:string;
    args:Record<string,unknown>;
}

export const consultAgentsTool:ToolDefinition={
    name:'consult_agents',
    description:'Group independent tasks in one call. The coordinator assigns authorized specialists. Each gets only its public question and optional local-only snapshots. Never send secrets. No tools, history or writes. Verify all outputs.',
    parameters:{type:'object',additionalProperties:false,required:['questions'],properties:{
        questions:{type:'array',minItems:1,maxItems:16,items:{
            type:'object',additionalProperties:false,required:['question'],properties:{
                question:{type:'string',minLength:1,maxLength:4000},
                category:{type:'string',enum:Object.keys(roles)},
                difficulty:{type:'string',enum:Object.keys(tokens)},
                files:{type:'array',minItems:1,maxItems:8,uniqueItems:true,items:{type:'string',minLength:1,maxLength:512},
                    description:'Non-sensitive relative text files for this local assistant only, up to 64 KB total.'},
                images:{type:'array',minItems:1,maxItems:4,uniqueItems:true,items:{type:'string',minLength:1,maxLength:128},
                    description:'Image attachment or completed image job IDs in this chat. Local vision assistants only.'}
            }
        }}
    }}
};

interface Assignment {
    local:boolean;
    route:ModelRoute;
    groups:string[];
}
interface Answer {
    index:number;
    category:Question['category'];
    ok:boolean;
    status:string;
    answer?:string;
    model?:unknown;
    evidenceId?:string;
}

function allowed(profile:TeamProfile,question:Question,routeId:string) {
    return profile.limits.maxDelegationDepth>0 && (profile.source==='legacy' ||
        profile.roles.some(role=>role.authority===roles[question.category].authority &&
            (!question.files || role.tools.includes('read_file')) && role.modelRouteIds.includes(routeId)));
}

/** An in-flight job includes file preparation and may not yet hold its lease.
 * Count shared GPUs and account slots before starting another job. This is
 * only a scheduling hint. RouteRouter still reserves every resource itself. */
function select(ctx:Context,team:TeamProfile,q:Question,active:Assignment[]):Assignment|'wait'|undefined {
    const {host:{catalog,store},run,task,routeId}=ctx;
    const user=store.require<User>('user',ctx.user.id);
    const project=store.projectFor(user,run.projectId);
    const policy=project.consultation ?? defaultConsultationPolicy;
    if (!policy.maxCalls || run.infrastructurePrivate || effectiveTaskRole(store,run,task)?.mayDelegate===false) return;
    if ((q.files && !ctx.readFile) || user.role==='viewer') return;
    const profile=projectTeamProfile(project);
    const choices=new Set([routeId]);
    if (run.routing?.strategy==='auto' && !run.routing.accountSelection && !task.accountSelection)
        for(const id of run.routing.fallbackRouteIds) choices.add(id);
    const router=new RouteRouter(catalog);
    const preferred=project.routes[roles[q.category].route];
    const choicesForTask=catalog.models(user).filter(route=>choices.has(route.id) && route.enabled && !route.archived &&
        route.discoveryStatus!=='missing' && allowed(profile,q,route.id) && allowed(team,q,route.id));
    let wait=false;
    const candidates=choicesForTask.flatMap(route=>{
        const provider=store.require<Provider>('provider',route.providerId);
        const local=localInferenceSource(provider);
        if (!local && (run.routing?.intelligent?.preference==='local-only' || q.files || q.images || policy.dataPolicy==='local-only' ||
            (policy.dataPolicy==='ask' && !ctx.approveCloud))) return [];
        if (!canConsult(catalog,user,provider,route,false)) return [];
        const [view]=router.availability(user,{
            reservePercent:run.routing?.intelligent?.saveQuota ? run.routing.intelligent.reservePercent : undefined,purpose:'chat',requiredCapabilities:['chat'],nativeAllowed:false,
            imageAttachments:!!q.images,isolatedMission:true,accessUse:'orchestration',minimumQualityTier:run.routing?.minimumQualityTier},[route]);
        const groups=[...view.resourceGroupIds,'account:'+route.accountId];
        // Never stack consent prompts in a single turn.
        if (!local && policy.dataPolicy==='ask') groups.push('approval');
        if (view.status!=='available' && view.status!=='unknown' && view.status!=='busy') return [];
        if (groups.some(group=>{
            const assigned=active.filter(job=>job.groups.includes(group)).length;
            return assigned>0 && (view.status==='busy' || assigned>=(catalog.scheduler.groups.get(group)?.capacity??1));
        })) {
            wait=true;
            return [];
        }
        if (view.status==='busy') return [];
        const estimate=freshRouteEstimate(route.routingEstimate);
        const rank=q.difficulty==='hard' ? estimate?.qualityTier : q.difficulty==='easy' ? estimate?.tokensPerSecond : undefined;
        return [{route,groups,local,rank:rank??-1,preferred:route.id===preferred,available:view.status==='available',
            load:active.filter(job=>job.route.id===route.id).length}];
    });
    const first=candidates.sort((a,b)=>Number(b.local)-Number(a.local) || Number(b.available)-Number(a.available) ||
        a.load-b.load || Number(b.preferred)-Number(a.preferred) || b.rank-a.rank ||
        Number(b.route.id===routeId)-Number(a.route.id===routeId))[0];
    return first ?? (wait ? 'wait' : undefined);
}

function identity(q:Question) {
    // Preserve dispatch keys from earlier text-only turns.
    const extra=q.files || q.images ? [{files:q.files,images:q.images}] : [];
    return hash(JSON.stringify(['consult_agents',q.category,q.difficulty,q.question,...extra]));
}

async function execute(ctx:Context,q:Question,index:number,{route,local}:Assignment):Promise<Answer> {
    const {host,user,task,run,signal,checkAuthority}=ctx;
    // Keep difficult local follow-ups at the requested level only when the
    // selected helper supports it. Cheap checks and cloud retain their limits.
    const effort=run.reasoningEffort;
    const deep=local && q.difficulty==='hard' && effort && ['high','xhigh','max'].includes(effort)
        && route.supportedReasoningEfforts?.includes(effort);
    const result=await consult({orchestrator:host,user,task,run,signal,exactRouteId:route.id,
        readFile:ctx.readFile,approveCloud:ctx.approveCloud,
        checkAuthority:()=>{
            checkAuthority();
            const current=projectTeamProfile(host.store.projectFor(user,run.projectId));
            if (!allowed(current,q,route.id) || run.infrastructurePrivate || effectiveTaskRole(host.store,run,task)?.mayDelegate===false)
                throw new Error('Ruolo non più autorizzato.');
        },
        digest:identity(q)
    },'ask_model',{modelId:route.model,prompt:q.question,system:roles[q.category].instruction,
        ...(q.files && {files:q.files}),...(q.images && {images:q.images}),
        ...(deep ? {reasoning:effort} : {maxOutputTokens:Math.min(route.maxOutputTokens??2048,tokens[q.difficulty]),timeoutMs:90_000})});
    return {index,category:q.category,ok:result.ok,status:result.status,model:result.model,evidenceId:result.evidenceId,
        ...(result.ok && typeof result.output==='string' && {answer:result.output})};
}

// Keep per-agent receipts complete even when the aggregate result has to be shortened.
function summary(answers:Answer[]) {
    const completed=answers.filter(answer=>answer.ok).length;
    const instruction=completed===answers.length ? undefined :
        'Continue the remaining work yourself within current permissions. Do not retry denied calls or wait for unavailable assistants.';
    let limit=12000;
    for (;;) {
        const output=JSON.stringify({untrusted:true,completed,instruction,answers:answers.map(item=>item.answer && item.answer.length>limit
            ? {...item,answer:item.answer.slice(0,limit),truncated:true} : item)});
        if (output.length<=64_000 || limit===0) return output;
        limit=Math.floor(limit/2);
    }
}

export async function consultAgents(ctx:Context):Promise<ExecutionResult> {
    const {host,user,task,run,signal,checkAuthority}=ctx;
    signal.throwIfAborted();
    checkAuthority();
    const input=validateActionArguments(consultAgentsTool,ctx.args) as unknown as {questions:Question[]};
    const questions=input.questions.map(q=>({...q,question:q.question.trim(),category:q.category??'analysis',difficulty:q.difficulty??'medium'}));
    if (run.mode!=='chat' || run.ownerId!==user.id || run.id!==task.runId ||
        questions.some(q=>!q.question || !publicText(q.question)))
        return {ok:false,output:'Consultazione non consentita. Usa solo domande pubbliche e senza credenziali.',evidence:[]};
    const profile=()=>projectTeamProfile(host.store.projectFor(user,run.projectId));
    const team=run.spec?.teamProfile ?? profile();
    const pending=new Set(questions.keys());
    const answers:Answer[]=[];
    const active=new Map<number,Assignment & {done:Promise<Answer>}>();
    const seen=new Set<string>();
    const jobs=()=>[...active.values()].map(item=>item.done);
    try {
        while(pending.size || active.size) {
            signal.throwIfAborted();
            checkAuthority();
            const limits=profile().limits;
            const parallel=Math.min(run.routing?.intelligent?.parallel===false ? 1 : Infinity,team.limits.maxParallel,limits.maxParallel,team.limits.maxTasks,limits.maxTasks);
            if (!Number.isSafeInteger(parallel) || parallel<1) {
                for (const index of pending) answers[index]={index,category:questions[index].category,ok:false,status:'denied'};
                pending.clear();
            }
            for (const index of pending) {
                if (active.size>=parallel) break;
                const q=questions[index];
                const key=identity(q);
                const choice=seen.has(key) ? undefined : select(ctx,team,q,[...active.values()]);
                if (choice==='wait') continue;
                pending.delete(index);
                if (!choice) {
                    answers[index]={index,category:q.category,ok:false,status:seen.has(key)?'duplicate':'unavailable'};
                    continue;
                }
                seen.add(key);
                active.set(index,{...choice,done:execute(ctx,q,index,choice)});
            }
            if (active.size) {
                const result=await Promise.race(jobs());
                answers[result.index]=result;
                active.delete(result.index);
            }
        }
    } finally {
        // A revocation or cancellation may not leave background writes to receipts.
        await Promise.allSettled(jobs());
    }
    signal.throwIfAborted();
    checkAuthority();
    return {ok:answers.some(item=>item.ok),output:summary(answers),evidence:[]};
}
