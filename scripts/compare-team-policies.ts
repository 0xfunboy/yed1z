import assert from 'node:assert/strict';
import { readFile,writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';

const {values}=parseArgs({options:{report:{type:'string'},policies:{type:'string'},output:{type:'string'}}});
assert(values.report,'Provide --report from evaluate-team-tasks.ts');
const policyBytes=await readFile(values.policies??new URL('../qa/team-tasks/canary-policies.json',import.meta.url));
const corpus=await readFile(new URL('../qa/team-tasks/corpus.json',import.meta.url));
const sha=(d:Buffer)=>createHash('sha256').update(d).digest('hex');
const profile: {fixed:string;authorized:string[];byCategory:Record<string,string[]>;estimatedInputTokens:number;estimatedOutputTokens:number}=JSON.parse(policyBytes.toString());
assert(profile.authorized.includes(profile.fixed));
const taskCategories=new Map<string,string>(JSON.parse(corpus.toString()).cases.map((c:{id:string;category:string})=>[c.id,c.category]));
interface Trial{model:string;task:string;repeat:number;attempt:number;ok:boolean;totalMs:number;inputTokens:number|null;outputTokens:number|null;costUsd:number|null}
interface Sample{task:string;repeat:number;calls:Trial[]}
type Rate={inputPerMillionUSD:number;outputPerMillionUSD:number};
const data:{schema:number;corpusSha256:string;conditions:{rates:Record<string,Rate>};calls:Trial[]}=JSON.parse(await readFile(values.report,'utf8'));
assert(data.schema===1 && data.corpusSha256===sha(corpus),'Corpus mismatch');
const samples=new Map<string,Sample>();
for(const call of data.calls){
    const key=JSON.stringify([call.task,call.repeat]);
    const sample=samples.get(key)??{task:call.task,repeat:call.repeat,calls:[]};
    sample.calls.push(call);samples.set(key,sample);
}
const rates=data.conditions.rates;
function choose(policy:string,category:string) {
    if(policy==='fixed')return profile.fixed;
    if(policy==='declared-skill')return (profile.byCategory[category]??[]).find(m=>profile.authorized.includes(m))??profile.fixed;
    if(!profile.authorized.every(m=>rates[m]))return;
    const estimate=(model:string)=>profile.estimatedInputTokens*rates[model].inputPerMillionUSD+profile.estimatedOutputTokens*rates[model].outputPerMillionUSD;
    return [...profile.authorized].sort((a,b)=>estimate(a)-estimate(b))[0];
}
function total(values:Array<number|null>){return values.length&&values.every(n=>n!==null)?values.reduce<number>((sum,n)=>sum+n!,0):null;}
const policies=['fixed','least-cost','declared-skill'].map(policy=>{
    const trials=[...samples.values()].map(sample=>{
        const model=choose(policy,taskCategories.get(sample.task)!);
        if(!model)return {task:sample.task,repeat:sample.repeat,reason:'missing-comparable-rate'} as const;
        const calls=sample.calls.filter(r=>r.model===model);
        if(!profile.authorized.every(m=>sample.calls.some(x=>x.model===m))||!calls.length)return {task:sample.task,repeat:sample.repeat,model,reason:'missing-matched-sample'} as const;
        return {task:sample.task,repeat:sample.repeat,model,success:calls.some(r=>r.ok),attempts:calls.length,totalMs:Math.round(calls.reduce((s,r)=>s+r.totalMs,0)),inputTokens:total(calls.map(c=>c.inputTokens)),outputTokens:total(calls.map(c=>c.outputTokens)),costUsd:total(calls.map(c=>c.costUsd))} as const;
    });
    const measured=trials.filter(row=>'success' in row && row.success!==undefined);
    const successes=measured.filter(r=>r.success).length;
    const cost=total(measured.map(r=>r.costUsd??null));
    return {policy,samples:measured.length,successes,attempts:measured.reduce((s,r)=>s+(r.attempts??0),0),costPerSuccessfulDeliveryUsd:cost!==null&&successes?cost/successes:null,trials};
});
const result={schema:1,method:'Matched replay on measured model outcomes; no new calls or inferred missing prices.',profilesSha256:sha(policyBytes),corpusSha256:sha(corpus),policies};
const serialized=JSON.stringify(result,null,2)+'\n';
if(values.output)await writeFile(values.output,serialized,{mode:0o600});
else process.stdout.write(serialized);
