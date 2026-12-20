import { infrastructureReads } from '../execution/infrastructure-policy.ts';
import type { PreparedAction } from './action-kernel.ts';

/** Scheduling metadata for a single task. Grant checks, authoritative leases
 * across tasks, approvals and journal entries still belong to the executor. */
export interface ToolFootprint {
    kind:'download'|'hash'|'read'|'write'|'command'|'consult'|'web'|'asset'|'host'|'metadata'|'exclusive';
    background:boolean;
    reads:string[];
    writes:string[];
}

const hostReads=new Set<string>(infrastructureReads);
const workspace='fs/workspace', models='fs/models';

// The execution host can be Windows or macOS even when this process is on
// Linux. Fold aliases only for ordering. Never change dispatched arguments.
// Unknown selectors conservatively fence the entire relevant filesystem.
function pathKey(value:unknown,base=workspace) {
    if (typeof value !== 'string' || value.length>4096 || /^[\\/]|[:\p{Cc}]/u.test(value)) return base;
    const parts=value.split(/[\\/]/u).filter(s=>s && s!=='.');
    if (!parts.length || parts.some(p=>/[. ]$|~\d/u.test(p))) return base;
    return base+'/'+parts.join('/').normalize('NFC').toUpperCase();
}

function fileInputs(files:unknown) {
    if (files===undefined) return [];
    return Array.isArray(files) ? files.map(value=>pathKey(value)) : [workspace];
}

function intersects(first:string[],second:string[]) {
    return first.some(a=>second.some(b=>a===b || a.startsWith(b+'/') || b.startsWith(a+'/')));
}

/** Compare in either order. Readers share a resource. A writer fences its
 * ancestors and descendants too (mkdir, directory walks, whole commands). */
export function conflicts(left:ToolFootprint,right:ToolFootprint):boolean {
    if (left.kind==='exclusive' || right.kind==='exclusive') return true;
    return intersects(left.writes,right.writes) || intersects(left.writes,right.reads) || intersects(right.writes,left.reads);
}

/** Only coordinator-known tools can overlap. An unrecognized MCP, command
 * wrapper, or mission-control operation has no inferred isolation contract. */
export function toolFootprint(action:PreparedAction):ToolFootprint {
    const {call:{name},arguments:args,effect}=action;
    const access=(kind:ToolFootprint['kind'],reads:string[]=[],writes:string[]=[],background=false):ToolFootprint=>
        ({kind,reads,writes,background});
    const base=args.destination==='models' ? models : workspace;
    const output=pathKey(args.path);
    // An asset export can create its parent directories. The exporter checks
    // the nearest existing parent again after approval. Keep simultaneous
    // parent creation from making this check fail for an independent sibling.
    const parent=(key:string)=>key.lastIndexOf('/')>workspace.length ? ['parents/'+key.slice(0,key.lastIndexOf('/'))] : [];
    const placement=(key:string)=>[key,...parent(key)];
    if (effect==='command') {
        // cwd is not a boundary on what a process can read or mutate.
        return name==='run_command' ? access('command',[],['fs','host'],true) : access('exclusive');
    }
    if (effect==='write') {
        switch (name) {
            case 'download_file': return access('download',[],[pathKey(args.path,base)],true);
            case 'create_directory': return access('write',[],[pathKey(args.path,base)]);
            case 'write_file': return access('write',args.expectedSha256 ? [] : parent(output),[output]);
            case 'apply_patch': return access('write',[],[output]);
            case 'export_asset': return access('write',[],[
                ...placement(output),...(args.writeManifest ? [output+'.MANIFEST.JSON'] : [])
            ]);
            default: return access('exclusive');
        }
    }
    if (hostReads.has(name)) {
        // Reading the infrastructure changes whether this run may consult
        // assistants. A registered file alias can refer to either file tree.
        return access('host',['host','privacy',...(name==='infra_read_file' ? ['fs'] : [])],
            name==='container_status' ? ['container-prerequisite'] : []);
    }
    switch (name) {
        case 'model_inventory': return access(args.mode==='verify'?'hash':'host',['host','privacy','fs/models'],[],args.mode==='verify');
        case 'inspect_file': return access('hash',[pathKey(args.path,base)],[],true);
        case 'read_file': return access('read',[output]);
        case 'query_typescript': return access('read',[output,...fileInputs(args.files)]);
        case 'list_files': return access('read',[pathKey(args.directory,base)]);
        case 'find_files':
        case 'search_files': return access('read',[pathKey(args.directory)]);
        case 'search_web': return access('web',[],['web-query']);
        case 'open_web_source': return access('web',['web-query']);
        case 'studio_manifest':
        case 'list_models':
        case 'read_turn_evidence': return access('metadata');
        case 'studio_assets': return access('metadata',['media']);
        case 'generate_asset': return access('asset',[],[
            'media/'+action.digest,...(args.savePath===undefined ? [] : placement(pathKey(args.savePath)))
        ],true);
        case 'delegate_task':
        case 'ask_model':
        case 'ask_models':
        case 'embed':
        case 'consult_agents': {
            // Mission delegation is an order-sensitive change to the task DAG.
            if (name==='delegate_task' && typeof args.modelId!=='string') return access('exclusive');
            const files=fileInputs(args.files);
            if (Array.isArray(args.questions)) for (const question of args.questions) files.push(...fileInputs(question?.files));
            // The planner may advance the next independent step while the
            // advisory group runs. Its files and privacy boundary remain fenced.
            return access('consult',files,['privacy'],name==='consult_agents');
        }
        case 'get_task': return access('metadata',['delegation/'+String(args.taskId)]);
        case 'cancel_task':
            if (typeof args.taskId==='string' && /^consult_[0-9a-f]{64}$/u.test(args.taskId))
                return access('metadata',[],['delegation/'+args.taskId]);
            return access('exclusive');
        default: return access('exclusive');
    }
}
