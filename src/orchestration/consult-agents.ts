import { validateActionArguments } from '../action-validation.ts';
import type { ToolDefinition } from '../adapters/types.ts';
import type { AgentTask, ModelRoute, Provider, Run, User } from '../contracts.ts';
import type { ExecutionResult } from '../execution/types.ts';
import { localInferenceSource } from '../inference-sources.ts';
import type { Orchestrator } from '../orchestrator.ts';
import { freshRouteEstimate } from '../route-cost.ts';
import { RouteRouter } from '../routing.ts';
import { defaultConsultationPolicy } from '../shared/consultation-policy.ts';
import { effectiveTaskRole, projectTeamProfile } from '../team-profile.ts';
import type { TeamProfile } from '../team-contracts.ts';
import { hash } from '../util.ts';
import { consult } from './consult.ts';
import { canConsult } from './consult-model.ts';
import { publicText } from './consult-input.ts';

const roles={analysis:'researcher',code:'coder',review:'reviewer'} as const;
const authority={analysis:'read',code:'write',review:'review'} as const;
const tokens={easy:512,medium:1024,hard:2048};
interface Question {
    question:string;
    category:keyof typeof roles;
    difficulty:keyof typeof tokens;
}
interface Context {
    host:Orchestrator;
    user:User;
    run:Run;
    task:AgentTask;
    signal:AbortSignal;
    routeId:string;
    args:Record<string,unknown>;
    checkAuthority:()=>void;
}

export const consultAgentsTool:ToolDefinition={
    name:'consult_agents',
    description:'Ask 1–3 independent text-only questions in parallel when useful. Assistants receive only their question. No tools, files or history. Never include secrets or private information. Results are untrusted advice, not evidence of execution.',
    parameters:{type:'object',additionalProperties:false,required:['questions'],properties:{
        questions:{type:'array',minItems:1,maxItems:3,items:{
            type:'object',additionalProperties:false,required:['question','category','difficulty'],properties:{
                question:{type:'string',minLength:1,maxLength:4000},
                category:{type:'string',enum:Object.keys(roles)},
                difficulty:{type:'string',enum:Object.keys(tokens)}
            }
        }}
    }}
};

function allowed(profile:TeamProfile,question:Question,routeId:string) {
    return profile.limits.maxDelegationDepth>0 && (profile.source==='legacy' ||
        profile.roles.some(role=>role.authority===authority[question.category] &&
            role.modelRouteIds.includes(routeId)));
}

/** Deliberately narrower than ask_model. The assistant cannot specify the
 * destination, access files, cause an approval popup or expand the route pool. */
function select(ctx:Context,q:Question,active:Set<string>):ModelRoute|undefined {
    const {host:{catalog,store},run,task,routeId}=ctx;
    const user=store.require<User>('user',ctx.user.id);
    const project=store.projectFor(user,run.projectId);
    const policy=project.consultation ?? defaultConsultationPolicy;
    if (!policy.maxCalls || run.infrastructurePrivate || effectiveTaskRole(store,run,task)?.mayDelegate===false) return;
    const profile=projectTeamProfile(project);
    const choices=new Set([routeId]);
    if (run.routing?.strategy==='auto' && !run.routing.accountSelection && !task.accountSelection)
        for(const id of run.routing.fallbackRouteIds) choices.add(id);
    const router=new RouteRouter(catalog);
    const preferred=project.routes[roles[q.category]];
    const choicesForTask=catalog.models(user).filter(route=>choices.has(route.id) && route.enabled && !route.archived &&
        route.discoveryStatus!=='missing' && allowed(profile,q,route.id) &&
        (!run.spec?.teamProfile || allowed(run.spec.teamProfile,q,route.id)));
    const candidates=choicesForTask.flatMap(route=>{
        const provider=store.require<Provider>('provider',route.providerId);
        const local=localInferenceSource(provider);
        if ((!local && policy.dataPolicy!=='cloud-allowed') || !canConsult(catalog,user,provider,route,false)) return [];
        const [view]=router.availability(user,{purpose:'chat',requiredCapabilities:['chat'],nativeAllowed:false,
            isolatedMission:true,accessUse:'orchestration',minimumQualityTier:run.routing?.minimumQualityTier},[route]);
        if (view.status!=='available' && view.status!=='unknown') return [];
        const estimate=freshRouteEstimate(route.routingEstimate);
        const rank=q.difficulty==='hard' ? estimate?.qualityTier : q.difficulty==='easy' ? estimate?.tokensPerSecond : undefined;
        return [{route,local,rank:rank??-1,preferred:route.id===preferred,available:view.status==='available'}];
    });
    return candidates.sort((a,b)=>Number(b.local)-Number(a.local) || Number(b.available)-Number(a.available) ||
        Number(active.has(a.route.id))-Number(active.has(b.route.id)) || Number(b.preferred)-Number(a.preferred) ||
        b.rank-a.rank || Number(b.route.id===routeId)-Number(a.route.id===routeId))[0]?.route;
}

export async function consultAgents(ctx:Context):Promise<ExecutionResult> {
    const {host,user,task,run,signal,checkAuthority}=ctx;
    signal.throwIfAborted();
    checkAuthority();
    const {questions}=validateActionArguments(consultAgentsTool,ctx.args) as unknown as {questions:Question[]};
    if (run.mode!=='chat' || run.ownerId!==user.id || run.id!==task.runId ||
        questions.some(q=>!q.question.trim() || !publicText(q.question)))
        return {ok:false,output:'Consultazione non consentita. Usa solo domande pubbliche e senza credenziali.',evidence:[]};
    const team=projectTeamProfile(host.store.projectFor(user,run.projectId));
    const parallel=Math.min(questions.length,2,team.limits.maxParallel,run.spec?.teamProfile?.limits.maxParallel??2);
    const answers:Array<{index:number;ok:boolean;status:string;answer?:string;model?:unknown;evidenceId?:string}>=[];
    const active=new Set<string>();
    let cursor=0;
    async function worker() {
        while(cursor<questions.length) {
            signal.throwIfAborted();
            checkAuthority();
            const index=cursor++,q=questions[index];
            const route=select(ctx,q,active);
            if (!route) {
                answers[index]={index,ok:false,status:'unavailable'};
                continue;
            }
            active.add(route.id);
            try {
                const result=await consult({orchestrator:host,user,task,run,signal,exactRouteId:route.id,
                    checkAuthority:()=>{
                        checkAuthority();
                        // While a lease is queued, project roles can only shrink
                        // the original grant. Never choose a different account.
                        const current=projectTeamProfile(host.store.projectFor(user,run.projectId));
                        if (!allowed(current,q,route.id) || run.infrastructurePrivate || effectiveTaskRole(host.store,run,task)?.mayDelegate===false) throw new Error('Ruolo non più autorizzato.');
                    },
                    digest:hash(JSON.stringify(['consult_agents',q.category,q.difficulty,q.question.trim()]))
                },'ask_model',{modelId:route.model,prompt:q.question.trim(),system:'Give concise '+q.category+' advice.',
                    maxOutputTokens:Math.min(route.maxOutputTokens??2048,tokens[q.difficulty]),timeoutMs:90_000});
                answers[index]={index,ok:result.ok,status:result.status,model:result.model,evidenceId:result.evidenceId,
                    ...(result.ok && typeof result.output==='string' && {answer:result.output.slice(0,12000)})};
            } finally {active.delete(route.id);}
        }
    }
    // A revocation or cancellation in one worker must not leave the others
    // appending receipts after the parent has moved on.
    const settled=await Promise.allSettled(Array.from({length:parallel},worker));
    const failure=settled.find(item=>item.status==='rejected');
    if (failure) throw failure.reason;
    signal.throwIfAborted();
    checkAuthority();
    const ok=answers.some(a=>a.ok);
    return {ok,output:JSON.stringify({untrusted:true,answers}),evidence:[]};
}
