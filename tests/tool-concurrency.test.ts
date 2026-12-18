import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareActionBatch, type ActionScope } from '../src/orchestration/action-kernel.ts';
import { conflicts, toolFootprint, type ToolFootprint } from '../src/orchestration/tool-concurrency.ts';

const scope:ActionScope={runId:'run',taskId:'task',ownerId:'owner',routeId:'route',providerId:'provider',accountId:'account',transport:'native-tools'};

// Use the real coordinator effect classification. These tests deliberately
// leave argument schema coverage to the registry and action kernel tests.
function tool(name:string,args:Record<string,unknown>={}) {
    const [action]=prepareActionBatch([{id:'call',name,arguments:JSON.stringify(args)}],
        [{name,description:name,parameters:{type:'object'}}],scope);
    return toolFootprint(action);
}
function expectConflict(a:ToolFootprint,b:ToolFootprint,expected:boolean) {
    const detail=JSON.stringify({a,b});
    assert.equal(conflicts(a,b),expected,detail);
    assert.equal(conflicts(b,a),expected,detail);
}

test('independent readers share paths, writers fence aliases, parent directories and every related source',()=>{
    const write=tool('write_file',{path:'src/Étude.ts'});
    const read=tool('read_file',{path:'./SRC/E\u0301tude.ts'});
    const search=tool('search_files',{directory:'src'});
    expectConflict(write,read,true);
    expectConflict(read,search,false);
    expectConflict(write,search,true);
    expectConflict(write,tool('find_files'),true);
    expectConflict(write,tool('list_files',{directory:'src2'}),false);
    expectConflict(write,tool('apply_patch',{path:'src/other.ts'}),false);
    expectConflict(write,tool('apply_patch',{path:'src\\étude.ts'}),true);
    expectConflict(write,tool('create_directory',{path:'src'}),true);
    expectConflict(write,tool('query_typescript',{path:'main.ts',files:['src/étude.ts']}),true);
    expectConflict(write,tool('write_file',{path:'../unexpected'}),true);
    expectConflict(write,tool('read_file',{path:'C:/code/src/Étude.ts'}),true);
});

test('scoped model files, exported manifests and generated asset placements participate in file ordering',()=>{
    const shard=tool('download_file',{path:'weights/part-01',destination:'models'});
    assert.equal(shard.background,true);
    expectConflict(shard,tool('download_file',{path:'weights/part-02',destination:'models'}),false);
    expectConflict(shard,tool('create_directory',{path:'weights',destination:'models'}),true);
    expectConflict(shard,tool('read_file',{path:'weights/part-01'}),false);
    const saved=tool('generate_asset',{savePath:'textures/grass.png'});
    const loose=tool('generate_asset',{prompt:'Stone'});
    assert.equal(loose.background,true);
    expectConflict(loose,tool('studio_assets'),true);
    expectConflict(loose,saved,false);
    expectConflict(saved,tool('list_files',{directory:'textures'}),true);
    expectConflict(saved,tool('read_file',{path:'textures/stone.png'}),false);
    expectConflict(saved,tool('write_file',{path:'textures/index.json'}),true);
    expectConflict(saved,tool('write_file',{path:'textures/index.json',expectedSha256:'a'.repeat(64)}),false);
    expectConflict(tool('generate_asset',{savePath:'icon.png'}),tool('write_file',{path:'src/game.ts'}),false);
    const manifest=tool('read_file',{path:'art/sky.png.manifest.json'});
    expectConflict(tool('export_asset',{path:'art/sky.png',writeManifest:true}),manifest,true);
    expectConflict(tool('export_asset',{path:'art/sky.png'}),manifest,false);
});

test('unknown tools and service changes stay exclusive, workspace commands allow isolated operations',()=>{
    const command=tool('run_command',{executable:'build',cwd:'other'});
    assert.equal(command.background,true);
    const studio=tool('studio_manifest');
    expectConflict(command,studio,false);
    expectConflict(command,tool('search_web'),false);
    expectConflict(command,tool('generate_asset'),false);
    expectConflict(command,tool('generate_asset',{savePath:'out/asset.png'}),true);
    expectConflict(command,tool('download_file',{path:'elsewhere',destination:'models'}),true);
    expectConflict(command,tool('read_file',{path:'unrelated'}),true);
    expectConflict(command,tool('process_list'),true);
    for(const name of ['service_restart','unknown_tool','mcp_custom_read','read_task_messages','delegate_task'])
        expectConflict(tool(name,{roleId:'coder'}),studio,true);
});

test('consultations track file inputs and privacy changes, web searches and simultaneous readers have distinct scopes',()=>{
    const consult=tool('consult_agents',{questions:[{files:['src/a.ts']},{files:['docs/b.md']}]});
    expectConflict(consult,tool('write_file',{path:'docs/b.md'}),true);
    expectConflict(consult,tool('write_file',{path:'docs/c.md'}),false);
    expectConflict(consult,tool('disk_usage'),true);
    expectConflict(tool('system_info'),tool('rpc_health'),false);
    expectConflict(tool('infra_read_file'),tool('write_file',{path:'project/note'}),true);
    for(const name of ['ask_model','ask_models','embed','delegate_task']) {
        expectConflict(tool(name,{modelId:'selected',files:['src/a.ts']}),tool('run_command'),true);
        expectConflict(tool(name,{modelId:'selected'}),tool('run_command'),false);
    }
    const taskId='consult_'+'a'.repeat(64);
    expectConflict(tool('get_task',{taskId}),tool('cancel_task',{taskId}),true);
    expectConflict(tool('get_task',{taskId:'another'}),tool('cancel_task',{taskId}),false);
    const search=tool('search_web'),openPage=tool('open_web_source',{source:1});
    expectConflict(search,search,true);
    expectConflict(search,openPage,true);
    expectConflict(openPage,tool('open_web_source',{source:2}),false);
});
