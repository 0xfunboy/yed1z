import { downloadTool } from '../execution/download.ts';
import { isDeepStrictEqual } from 'node:util';
import type { ToolDefinition } from '../adapters/types.ts';
import { toolDefinitions } from '../execution/index.ts';
import { infrastructureReads } from '../execution/infrastructure-policy.ts';
import { consultAgentsTool } from '../orchestration/consult-agents.ts';
import { modelListTool } from '../orchestration/chat-models.ts';
import { workspaceProposalSchema } from '../orchestration/text-workspace-tools.ts';
import { searchWebTool, webSourceTool } from '../orchestration/route-web-research.ts';
import { historicalEvidenceTool } from '../turn-evidence.ts';
import { AppError } from '../util.ts';

const invalid = ():never => { throw new AppError(400,'HARNESS_FORMAT','Formato della proposta YED1Z non valido.'); };
const record = (value:unknown):Record<string,unknown> =>
    value && typeof value==='object' && !Array.isArray(value) ? value as Record<string,unknown> : invalid();
function labels(value:unknown):string[] {
    if (!Array.isArray(value) || !value.length || value.length>64 ||
        !value.every(id=>typeof id==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/.test(id))) return invalid();
    return value;
}

// Only the argument contracts are used. No target, authority or executor
// from the calling coordinator is ever registered by this endpoint.
function fileContracts(recipes:string[]=[],proposals=true,editor=false) {
    return toolDefinitions({id:'schema',kind:'local',nodeId:'schema',workspaceRoot:'.',
        commandSandbox:'linux-bwrap-v1',commands:recipes.map(id=>({id,label:id,argv:[]}))},
        false,editor,true,false,proposals);
}
const known=[downloadTool,consultAgentsTool,modelListTool,...fileContracts(),...fileContracts([],false,true),searchWebTool,historicalEvidenceTool,...webSourceTool(undefined,[],true)];
const infra=new Set<string>([...infrastructureReads,'service_restart']);

function parameters(name:string, input:unknown):Record<string,unknown> {
    const fixed=known.find(tool=>tool.name===name && isDeepStrictEqual(input,tool.parameters));
    if (fixed) return fixed.parameters;
    const args=record(input), props=record(args.properties);
    if (name==='run_command') {
        const ids=labels(record(props.recipeId).enum);
        const tool=fileContracts(ids,!!props.executable).find(item=>item.name===name);
        return tool?.parameters ?? invalid();
    }
    if (infra.has(name)) {
        const resource=['service_status','service_logs','rpc_health','infra_read_file','service_restart'].includes(name);
        return {type:'object',additionalProperties:false,required:resource?['resource']:[],
            properties:resource?{resource:{type:'string',enum:labels(record(props.resource).enum)}}:{}};
    }
    if (name==='open_web_source') {
        const base=webSourceTool(undefined)[0].parameters;
        if (!args.anyOf) return {type:'object',properties:{source:{type:'integer',enum:indices(record(props.source).enum)}},required:['source'],additionalProperties:false};
        if (!Array.isArray(args.anyOf) || !args.anyOf.length || args.anyOf.length>24) return invalid();
        const selectors=args.anyOf.slice(0,-1).map(branch=>{
            const fields=record(record(branch).properties);
            const source={enum:indices(record(fields.source).enum)};
            if (!fields.evidenceId) return {required:['source'],properties:{source},not:{anyOf:[{required:['url']},{required:['evidenceId']}]}};
            const [id]=labels([record(fields.evidenceId).const]);
            return {required:['source','evidenceId'],properties:{evidenceId:{const:id},source},not:{required:['url']}};
        });
        return {...base,anyOf:[...selectors,...base.anyOf as unknown[]]};
    }
    return invalid();
}

function indices(value:unknown):number[] {
    if (!Array.isArray(value) || !value.length || value.length>20 || !value.every(i=>Number.isInteger(i) && i>=1 && i<=20)) return invalid();
    return value;
}

/** Rebuild the named chat format from bounded data and compare every field.
 * Never compile, fetch references from, or forward an arbitrary client schema. */
export function harnessFormat(input:unknown):Record<string,unknown>|undefined {
    if ((input as {json_schema?:{name?:unknown}} | null)?.json_schema?.name!=='yed1z_harness_action') return;
    try {
        if (Buffer.byteLength(JSON.stringify(input))>32*1024) return invalid();
        const branches=record(record(record(input).json_schema).schema).anyOf;
        if (!Array.isArray(branches) || !branches.length || branches.length>33) return invalid();
        // Keep accepting single-call clients and cap each inventory at the
        // original 31 tools. Only the exact coordinator batch branch is valid.
        const hasBatch=branches.length>1 && Object.hasOwn(record(record(branches.at(-2)).properties),'batch');
        if (!hasBatch && branches.length>32) return invalid();
        const seen=new Set<string>();
        const tools:ToolDefinition[]=branches.slice(0,hasBatch ? -2 : -1).map(branch=>{
            const properties=record(record(branch).properties);
            const [name]=labels(record(properties.tool).enum);
            if (seen.has(name)) return invalid();
            seen.add(name);
            return {name,description:'',parameters:parameters(name,properties.arguments)};
        });
        const schema=workspaceProposalSchema(tools,false,hasBatch);
        if (!isDeepStrictEqual(input,{type:'json_schema',json_schema:{name:'yed1z_harness_action',strict:true,schema}})) return invalid();
        return schema;
    } catch { return invalid(); }
}
