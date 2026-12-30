import type {ToolDefinition} from '../adapters/types.ts';
import {AppError} from '../util.ts';
import {validateActionArguments} from '../action-validation.ts';
import {blueprint,recipes} from './recipes.ts';

export const gameIntent=(goal:string)=>/\b(?:studio|game(?:s|play)?|videogio(?:co|chi)|gioc[oh]\w*|platformer|godot|unreal|ue5|rpg|puzzle|gamedev|gamepad|minigioco|videogames?|blender|mcp)\b/iu.test(goal);

const recipe={type:'string',enum:recipes.map(r=>r.id)};
export const manifestTool:ToolDefinition={
    name:'studio_manifest',
    description:'YED1Z Studio MCP. Read the original offline starter list with {} or inspect a recipe for files, SHA256 and QA gates. Godot 4 is the default RPG, rpg/platformer/puzzle are standalone web games. Read unreal for the offline UE5 source production route. These are source templates, never evidence of a build or playtest.',
    parameters:{type:'object',properties:{recipe:{...recipe,enum:[...recipe.enum,'unreal']}},required:[],additionalProperties:false}
};
export const studioFileTool:ToolDefinition={
    name:'studio_file',
    description:'Create one NEW starter file by exact name from studio_manifest inside an existing relative project directory. Use once per listed file including studio.json. Uses write_file approvals. Do not overwrite or repeat applied files.',
    parameters:{type:'object',properties:{recipe,file:{type:'string',minLength:1,maxLength:101},
        directory:{type:'string',minLength:1,maxLength:500}},required:['recipe','file','directory'],additionalProperties:false}
};

export const studioMcpTools=[manifestTool];
export function studioManifest(args:Record<string,unknown>) {
    const unreal={id:'unreal',engine:'5.8',operation:'scene.unreal',modelId:'studio-unreal',delivery:'source',
        tool:'generate_asset',steps:['mesh.prepare','character.animate','scene.unreal'],
        outputs:['unreal.zip','asset.glb','character.glb'],localChecks:['build','import','automation','cook','playtest']};
    if(args.recipe==='unreal')return unreal;
    return args.recipe===undefined?{recipes,defaultRecipe:'godot',productions:[unreal]}:blueprint(args.recipe).manifest;
}

// The model can select an immutable template entry, never supply code or
// choose the executor. The resulting write is revalidated by the normal kernel.
export function studioWrite(args:Record<string,unknown>) {
    const file=String(args.file);
    const directory=String(args.directory);
    const project=blueprint(args.recipe);
    if(!Object.hasOwn(project.files,file) || directory!=='.' &&
        directory.split('/').some(s=>!s || s==='.' || s==='..' || /[\\:\p{Cc}]|[ .]$/u.test(s)))
        throw new AppError(422,'ACTION_ARGUMENTS_INVALID','Controlla la cartella e il nome nel manifesto.');
    return {path:directory==='.'?file:directory+'/'+file,content:project.files[file]};
}

/** Isolated, read-only MCP session. No host paths, shell, external discovery,
 * account sessions or writes are available through this transport. */
export function studioSession() {
    let phase:'new'|'ready'|'active'='new';
    return (input:unknown)=>{
        const request=input as {jsonrpc?:string;id?:unknown;method?:unknown;params?:Record<string,unknown>};
        const id=typeof request?.id==='string'||Number.isSafeInteger(request?.id)?request.id:null;
        const fail=(code:number,message:string)=>({jsonrpc:'2.0',id,error:{code,message}});
        const ok=(result:unknown)=>({jsonrpc:'2.0',id,result});
        if(request?.jsonrpc!=='2.0'||typeof request.method!=='string') return fail(-32600,'Invalid request');
        if(request.id===undefined){
            if(request.method==='notifications/initialized' && phase==='ready') phase='active';
            return;
        }
        if(id===null)return fail(-32600,'Invalid request');
        if(request.method==='ping')return ok({});
        if(request.method==='initialize' && phase==='new'){
            phase='ready';
            return ok({protocolVersion:'2025-11-25',serverInfo:{name:'yed1z-studio',version:'1.0.0'},capabilities:{tools:{}}});
        }
        if(phase!=='active')return fail(-32600,'Initialize first');
        if(request.method==='tools/list')return ok({tools:studioMcpTools.map(({name,description,parameters})=>
            ({name,description,inputSchema:parameters,annotations:{readOnlyHint:true}}))});
        if(request.method!=='tools/call')return fail(-32601,'Method not found');
        const tool=studioMcpTools.find(t=>t.name===request.params?.name);
        if(!tool)return fail(-32602,'Unknown tool');
        try {
            const args=validateActionArguments(tool,request.params?.arguments??{});
            const data=studioManifest(args);
            return ok({content:[{type:'text',text:JSON.stringify(data)}],structuredContent:data});
        } catch {return fail(-32602,'Invalid arguments');}
    };
}

// Same protocol and registry in-process and over stdio. Only manifests are
// readable here. Writes must always go through the coordinator action kernel.
export function readStudioManifest(args:Record<string,unknown>) {
    const call=studioSession();
    call({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'YED1Z',version:'1'}}});
    call({jsonrpc:'2.0',method:'notifications/initialized'});
    const response=call({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:manifestTool.name,arguments:args}});
    if(!response||!('result' in response)) throw new AppError(422,'ACTION_ARGUMENTS_INVALID','Manifesto non disponibile.');
    return (response.result as {structuredContent:ReturnType<typeof studioManifest>}).structuredContent;
}
