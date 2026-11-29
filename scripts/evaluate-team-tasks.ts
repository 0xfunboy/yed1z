import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual, parseArgs } from 'node:util';

interface Task {
    id:string; category:string; language:'c'|'js'; source:{kind:string;repository?:string;before?:string;after?:string;path?:string;beforeSha256?:string;afterSha256?:string};
    contract:string; baseline:string; reference:string; checks:Array<{input:unknown;expected:unknown}>;
}
const {values:opts}=parseArgs({options:{
    'check-sources':{type:'boolean'}, live:{type:'boolean'}, model:{type:'string',multiple:true},
    cases:{type:'string'}, repeat:{type:'string',default:'2'}, repairs:{type:'string',default:'0'},
    output:{type:'string'}, 'max-calls':{type:'string',default:'30'},
}});
const datasetBytes=await readFile(new URL('../qa/team-tasks/corpus.json',import.meta.url));
const digest=(s:Buffer|string)=>createHash('sha256').update(s).digest('hex');
const evaluatorSha256=digest(await readFile(new URL(import.meta.url)));
const cases:Task[]=JSON.parse(datasetBytes.toString()).cases;
const selected=opts.cases?.split(',');
const tasks=selected?selected.map(id=>{const t=cases.find(c=>c.id===id);assert(t,'Unknown case '+id);return t;}):cases;
const models=opts.model??[],repeats=Number(opts.repeat),repairs=Number(opts.repairs),maxCalls=Number(opts['max-calls']);
assert(Number.isSafeInteger(repeats)&&repeats>=1 && repeats<=20 && Number.isSafeInteger(repairs)&&repairs>=0&&repairs<=2);
const round=(n:number)=>Math.round(n*10)/10;
const jsSupervisor=`
  import {runInNewContext} from 'node:vm';
  let raw="";for await(const chunk of process.stdin) raw+=chunk;
  const {code,inputs}=JSON.parse(raw);
  const outputs=inputs.map(input=>JSON.parse(runInNewContext(code+"\\n;JSON.stringify(solve("+JSON.stringify(input)+"))",{URL},{timeout:150,contextCodeGeneration:{strings:false,wasm:false}})));
  console.log(JSON.stringify(outputs));`;

function check(task:Task,code:string) {
    const started=performance.now();
    const args=[
        '--unshare-all','--die-with-parent','--new-session','--clearenv','--ro-bind','/usr/bin','/usr/bin',
        '--ro-bind','/usr/lib','/usr/lib','--ro-bind-try','/usr/libexec','/usr/libexec','--ro-bind','/usr/include','/usr/include','--symlink','usr/lib','/lib',
        '--ro-bind','/lib64','/lib64','--symlink','usr/bin','/bin','--ro-bind',process.execPath,'/node',
        '--proc','/proc','--dev','/dev','--size','33554432','--tmpfs','/tmp','--chdir','/tmp','--setenv','PATH','/usr/bin','--setenv','LANG','C','--','/usr/bin/prlimit','--as=2147483648','--cpu=5','--nproc=128','--nofile=64','--fsize=4194304'];
    let stdin:string;
    const inputs=task.checks.map(x=>x.input);
    if(task.language==='c'){
        const fixtures=inputs.map((value,i)=>{
            assert(Array.isArray(value)&&value.every(Number.isSafeInteger));
            const initial=[31013,...value,-31847].join(',');
            return `{int a[]={${initial}};size_t k=compact(a+1,${value.length});if(a[0]!=31013||a[${value.length+1}]!=-31847)return 3;printf("${i?',':''}[%zu,[",k);for(size_t j=0;j<${value.length};j++)printf(j?",%d":"%d",a[j+1]);printf("]]");}`;
        }).join('\n');
        stdin='#include <stddef.h>\n#include <stdio.h>\n'+code+'\nint main(void){printf("[");'+fixtures+'puts("]");return 0;}';
        args.push('--','/bin/sh','-ec','cat >candidate.c; gcc -Wall -std=c11 -pedantic-errors -O1 candidate.c -o candidate; ./candidate');
    }else{
        stdin=JSON.stringify({code,inputs});
        args.push('--','/node','--jitless','--max-old-space-size=48','--no-addons','--permission','--input-type=module','-e',jsSupervisor);
    }
    const child=spawnSync('bwrap',args,{input:stdin,timeout:8000,maxBuffer:100000,encoding:'utf8',env:{PATH:'/usr/bin:/bin'}});
    if (code===task.reference && child.status!==0) console.error('Reference sandbox failed:',child.error?.message,child.stderr.slice(0,900));
    let actual:unknown;
    try{actual=JSON.parse(child.stdout);}catch{}
    const passed=task.checks.filter((c,i)=>Array.isArray(actual)&&isDeepStrictEqual(actual[i],c.expected)).length;
    return {passed,checks:task.checks.length,ok:child.status===0&&passed===task.checks.length,verifyMs:round(performance.now()-started)};
}
if(opts['check-sources']){
    for(const task of tasks.filter(c=>c.source.kind==='adapted-public-fix')){
        const s=task.source;
        for(const k of ['before','after'] as const){
            const res=await fetch(s.repository!.replace('https://github.com/','https://raw.githubusercontent.com/')+'/'+s[k]+'/'+s.path,{signal:AbortSignal.timeout(15000)});
            assert(res.ok,task.id+' source HTTP '+res.status);
            assert.equal(digest(Buffer.from(await res.arrayBuffer())),s[k==='before'?'beforeSha256':'afterSha256']);
        }
    }
}
const oracles=tasks.map(task=>{
    const before=check(task,task.baseline),after=check(task,task.reference);
    assert(!before.ok && after.ok,'Oracle or OS sandbox unavailable for '+task.id+' (before='+before.passed+' after='+after.passed+')');
    return {id:task.id,source:task.source.kind,baselinePassed:before.passed,referencePassed:after.passed,checks:after.checks};
});
type Call={model:string;task:string;repeat:number;attempt:number;status:number|null;error:string|null;candidateHash:string|null;passed:number;checks:number;ok:boolean;
    totalMs:number;serviceMs:number;verifyMs:number|null;queueMs:number|null;loadMs:number|null;ttftMs:number|null;decodeMs:number|null;inputTokens:number|null;outputTokens:number|null;costUsd:number|null};
const calls:Call[]=[];
if(opts.live){
    assert(models.length && new Set(models).size===models.length);
    assert(Number.isSafeInteger(maxCalls)&&maxCalls>0&&models.length*tasks.length*repeats*(repairs+1)<=maxCalls,'Set an explicit call budget');
}
const rates: Record<string,{inputPerMillionUSD:number;outputPerMillionUSD:number}>=process.env.YED1Z_EVAL_RATES?JSON.parse(process.env.YED1Z_EVAL_RATES):{};
for(const rate of Object.values(rates)) assert([rate.inputPerMillionUSD,rate.outputPerMillionUSD].every(x=>Number.isFinite(x)&&x>=0));
async function generate(model:string,task:Task,repeat:number,attempt:number,feedback?:string):Promise<Call>{
    const credential=process.env.YED1Z_EVAL_TOKEN??(process.env.YED1Z_EVAL_TOKEN_FILE?(await readFile(process.env.YED1Z_EVAL_TOKEN_FILE,'utf8')).trim():undefined);
    assert(credential,'Supply the gateway key using YED1Z_EVAL_TOKEN_FILE or YED1Z_EVAL_TOKEN');
    const url=process.env.YED1Z_EVAL_URL??'http://127.0.0.1:8081/v1/chat/completions';
    const endpoint=new URL(url);
    assert(endpoint.protocol==='https:' || endpoint.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(endpoint.hostname),'A remote gateway requires HTTPS');
    const prompt=task.contract+'\nCurrent reduced fixture:\n'+task.baseline+(feedback?'\nPrevious verification: '+feedback:'');
    const start=performance.now();
    const result:Call={model,task:task.id,repeat,attempt,status:null,error:null,candidateHash:null,passed:0,checks:task.checks.length,ok:false,totalMs:0,serviceMs:0,verifyMs:null,queueMs:null,loadMs:null,ttftMs:null,decodeMs:null,inputTokens:null,outputTokens:null,costUsd:null};
    let code='';
    try{
        const res=await fetch(url,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+credential,'Content-Type':'application/json'},signal:AbortSignal.timeout(85000),
            body:JSON.stringify({model,messages:[{role:'system',content:'Return only the complete requested function as source code. No tools, explanations, tests, or imports.'},{role:'user',content:prompt}],
                stream:true,stream_options:{include_usage:true},temperature:0,max_tokens:700})});
        result.status=res.status;
        if(res.headers.has('x-yed1z-queue-ms'))result.queueMs=Number(res.headers.get('x-yed1z-queue-ms'));
        if(!res.ok||!res.body){await res.body?.cancel();result.error='http-'+res.status;return result;}
        const reader=res.body.getReader(),decoder=new TextDecoder();let buffer='',done=false,lastContent:number|undefined;
        while(!done){
            const part=await reader.read();
            if(part.done)break;
            buffer+=decoder.decode(part.value,{stream:true});
            let eol;
            while((eol=buffer.indexOf('\n'))>=0){
                const line=buffer.slice(0,eol).trimEnd();buffer=buffer.slice(eol+1);
                if(!line.startsWith('data:'))continue;
                const data=line.slice(5).trim();
                if(data==='[DONE]'){done=true;break;}
                const event=JSON.parse(data);
                if(event.error){result.error=Number.isInteger(event.error.code)?'upstream-stream-'+event.error.code:'upstream-stream';done=true;break;}
                if(event.choices?.[0]?.finish_reason==='content_filter'||event.choices?.[0]?.delta?.refusal){result.error='provider-refusal';done=true;break;}
                const content=event.choices?.[0]?.delta?.content;
                if(typeof content==='string' && content.length){
                    const elapsed=performance.now()-start;
                    result.ttftMs??=round(elapsed);lastContent=elapsed;
                    code+=content;
                    if(code.length>60000)throw Error('Oversized candidate');
                }
                if(event.usage){result.inputTokens=event.usage.prompt_tokens??null;result.outputTokens=event.usage.completion_tokens??null;}
            }
        }
        await reader.cancel();
        if(lastContent!==undefined)result.decodeMs=round(lastContent-result.ttftMs!);
        if(!done || !code.trim()){result.error??='incomplete';return result;}
        if(result.error)return result;
        const candidate=(code.match(/^\s*`{3}[^\n]*\n([\s\S]*?)\n`{3}\s*$/)?.[1]??code).trim();
        const hasFunction=task.language==='js' ? /\b(?:function\s+solve|(?:const|let|var)\s+solve\s*=)/.test(candidate) : /\bcompact\s*\(/.test(candidate);
        if(!hasFunction){result.error='no-source';return result;}
        result.candidateHash=digest(candidate);
        const checked=check(task,candidate);result.ok=checked.ok;result.passed=checked.passed;result.verifyMs=checked.verifyMs;
        if(!result.ok)result.error='oracle';
    }catch(error){result.error=error instanceof Error?error.name:'request-error';}
    finally{
        result.totalMs=round(performance.now()-start);
        result.serviceMs=round(result.totalMs-(result.verifyMs??0));
        const rate=rates[model];
        if(rate&&result.inputTokens!==null&&result.outputTokens!==null)result.costUsd=(rate.inputPerMillionUSD*result.inputTokens+rate.outputPerMillionUSD*result.outputTokens)/1e6;
    }
    return result;
}
function stats(values:Array<number|null>){
    const all=values.filter((n):n is number=>n!==null).sort((a,b)=>a-b);
    return {n:all.length,p50:all.length?all[Math.ceil(.5*all.length)-1]:null,p95:all.length?all[Math.ceil(.95*all.length)-1]:null};
}
function report(){
    return {schema:1,capturedAt:new Date().toISOString(),evaluatorSha256,corpusSha256:digest(datasetBytes),runtime:process.version,oracles,
        conditions:{repeats,repairs,maxCalls,temperature:0,outputLimit:700,order:'repeat / task / model; serial',rates,sandbox:'Linux Bubblewrap private namespaces, temporary filesystem, read-only runtime, prlimit ceilings',scope:'Reduced public bug contracts and synthetic fixtures, pass only on executable checks. Model output stays inside the test sandbox.'},
        models:models.map(model=>{
            const rows=calls.filter(r=>r.model===model);
            const sessions = new Map<string,Call[]>();
            for (const row of rows) { const key=row.repeat+':'+row.task; const session=sessions.get(key)??[]; session.push(row); sessions.set(key,session); }
            const samples=[...sessions.values()];
            const costKnown=rows.length>0&&rows.every(x=>x.costUsd!==null);
            const successes=samples.filter(group=>group!.some(r=>r.ok)).length;
            return {model,calls:rows.length,deliveries:samples.length,successes,firstPass:rows.filter(r=>r.ok&&r.attempt===1).length,
                costPerSuccessfulDeliveryUsd:costKnown&&successes?rows.reduce((s,r)=>s+r.costUsd!,0)/successes:null,
                totalMs:stats(samples.map(group=>group!.reduce((s,r)=>s+r.totalMs,0))),queueMs:stats(rows.map(r=>r.queueMs)),ttftMs:stats(rows.map(r=>r.ttftMs)),decodeMs:stats(rows.map(r=>r.decodeMs))};
        }),calls};
}
async function save(){
    if (!opts.output) return;
    const temporary=opts.output+'.'+process.pid+'.tmp';
    await writeFile(temporary,JSON.stringify(report(),null,2)+'\n',{mode:0o600});
    await rename(temporary,opts.output);
}
if(opts.live)for(let repeat=1;repeat<=repeats;repeat++)for(const task of tasks)for(const model of models){
    let feedback;
    for(let attempt=1;attempt<=repairs+1;attempt++){
        const result=await generate(model,task,repeat,attempt,feedback);calls.push(result);await save();
        if(result.ok||result.error!=='oracle')break;
        feedback=result.passed+' of '+result.checks+' behavioral checks passed. Re-read the contract and return a corrected complete function.';
    }
}
await save();console.log(JSON.stringify(opts.output?{output:opts.output,oracles:oracles.length,models:report().models}:report(),null,2));
