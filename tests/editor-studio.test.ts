import assert from 'node:assert/strict';
import test from 'node:test';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { prepareActionBatch, type ActionScope } from '../src/orchestration/action-kernel.ts';
import { mediaTools } from '../src/orchestration/chat-media.ts';
import { exportAssetTool } from '../src/orchestration/export-asset.ts';
import { studioFileTool, studioWrite } from '../src/studio/gateway.ts';
import { blueprint } from '../src/studio/recipes.ts';
import { toolDefinitions, type ExecutionTarget } from '../src/execution/index.ts';
import { editorChatDirectory, executeEditorJob, selectedDirectory } from '../src/execution/editor-files.ts';
import type { EditorJob, EditorMount } from '../src/editor-workspace-protocol.ts';
import { describeFile } from '../src/media/files.ts';
import { sha256 } from '../src/execution/workspace.ts';
import { apiPath } from '../vscode/src/client.ts';
import { isDeliveryDownload } from '../web/download.ts';

const directory='C:\\Users\\Me\\Source files';
const target:ExecutionTarget={kind:'editor',id:'editor:game',nodeId:'pc',commands:[],workspaceRoot:'.',
    editorPath:directory,editorPlatform:'win32',editorShell:'C:\\Program Files\\PowerShell\\7\\pwsh.exe'};
const scope:ActionScope={runId:'run',taskId:'task',ownerId:'owner',routeId:'dual-strix',providerId:'linux',
    accountId:'local',targetId:target.id,transport:'native-tools',editorPlatform:'win32',editorDirectory:directory};
const tools=[...toolDefinitions(target,false,true,false,false,true),studioFileTool,exportAssetTool,
    ...mediaTools([{id:'flux',types:['image.generate']}] as Parameters<typeof mediaTools>[0],undefined,[],true)];
const prepare=(name:string,args:unknown,context=scope)=>prepareActionBatch([
    {name,id:'call',arguments:JSON.stringify(args)}
],tools,context)[0]!;
const jobId='media_'+'d'.repeat(64);

test('Linux coordinator canonicalizes only Windows editor selectors before approval and receipt identity',()=>{
    const path='Isola/scene/Main.gd', content='var p = "D:\\\\tmp"';
    const portable=prepare('write_file',{path,content});
    for (const transport of ['native-tools','json-proposals','approved-proposal'] as const) {
        const action=prepare('write_file',{path:'c:\\Users\\Me\\Source files\\Isola\\scene\\Main.gd',content},{...scope,transport});
        assert.deepEqual(action.arguments,{path,content});
        assert.equal(action.digest,portable.digest);
        assert.equal(action.call.arguments,portable.call.arguments);
        assert.ok(!JSON.stringify(action.provenance).includes('Source files'));
    }
    const args=['-Command',"Get-Content 'C:\\Users\\Me\\note.txt'"];
    const command=prepare('run_command',{executable:target.editorShell,args,cwd:'.\\Isola\\scene\\'});
    assert.deepEqual(command.arguments,{executable:target.editorShell,args,cwd:'Isola/scene'});
    assert.equal(prepare('list_files',{directory}).arguments.directory,'.');
    assert.equal(prepare('search_files',{query:'x',path:'Isola\\scene\\Main.gd'}).arguments.directory,path);
    assert.equal(prepare('read_file',{path:'dir\\file.gd'},{...scope,editorPlatform:'linux'}).arguments.path,'dir\\file.gd');
    for (const recipe of ['godot','rpg','platformer','puzzle'])
        assert.ok(isDeliveryDownload(apiPath('/api/studio/'+recipe+'/download')));
});

test('Windows editor proposals never remap other roots, parents, shares, streams or ambiguous names',()=>{
    for (const file of [directory+'2\\one.png','D:\\other.png','..\\test.png','game\\..\\a.png','\\root.png',
        '\\\\host\\share\\one.png','\\\\?\\C:\\one.png','C:one.png','game\\x:one.png','game\\nul.png','bad.\\a.png']) {
        assert.throws(()=>prepare('export_asset',{jobId,path:file}),{code:'ACTION_ARGUMENTS_INVALID'});
        assert.ok(prepare('read_file',{path:file}).readPathError);
    }
    assert.throws(()=>prepare('studio_file',{recipe:'godot',file:'project.godot',directory},
        {...scope,editorDirectory:undefined}),{code:'ACTION_ARGUMENTS_INVALID'});
    assert.throws(()=>prepare('generate_asset',{prompt:'x',type:'image.generate',savePath:'..\\asset.png'}),
        {code:'ACTION_ARGUMENTS_INVALID'});
});

test('Studio template and generated PNG reach the approved editor chat folder with verified bytes',async t=>{
    const root=await mkdtemp(path.join(process.platform==='win32'?await realpath(homedir()):tmpdir(),'YED1Z Studio '));
    t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
    const mount:EditorMount={...await selectedDirectory(root),platform:process.platform as EditorMount['platform'],
        host:'pc',device:'a'.repeat(64),keyDigest:'b'.repeat(64)};
    const chat=path.join(root,'Source files');
    await mkdir(path.join(chat,'Giochi','Isola'),{recursive:true});
    const folder=await editorChatDirectory(mount,chat);
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
    let downloads=0, confirmations=0;
    async function apply(operation:EditorJob['operation'],id:string) {
        const job:EditorJob={id:'prepare',operationId:'op_'+id.repeat(32),folder,expiresAt:Date.now()+30000,operation};
        const run=(request:EditorJob)=>executeEditorJob(mount,'game',request,AbortSignal.timeout(10000),
            async (_proposal,recheck)=>{await recheck();confirmations++;}, undefined,async()=>{downloads++;return png;});
        const proposed=await run(job);
        assert.ok('result' in proposed && proposed.approval,JSON.stringify(proposed));
        assert.equal(proposed.approval.workspace,folder.workspace);
        assert.equal(downloads,0);
        const result=await run({...job,id:'apply',approvalDigest:proposed.approval.digest});
        assert.ok('result' in result && result.result.ok,JSON.stringify(result));
    }
    const studio=prepare('studio_file',{recipe:'godot',file:'project.godot',directory:directory+'\\Giochi\\Isola'});
    const write=prepare('write_file',studioWrite(studio.arguments));
    await apply({kind:'write',path:String(write.arguments.path),content:String(write.arguments.content)},'1');
    const project=await readFile(path.join(chat,'Giochi','Isola','project.godot'));
    assert.equal(sha256(project),sha256(blueprint('godot').files['project.godot']));
    const savePath='Giochi\\Isola\\assets\\wave.png';
    const generation=prepare('generate_asset',{prompt:'waves',type:'image.generate',savePath});
    const output=prepare('export_asset',{jobId,path:directory+'\\'+savePath});
    assert.equal(output.arguments.path,generation.arguments.savePath);
    await apply({kind:'export-asset',path:String(output.arguments.path),file:describeFile('wave.png',png,false),jobId},'2');
    assert.deepEqual(await readFile(path.join(chat,'Giochi','Isola','assets','wave.png')),png);
    assert.equal(downloads,1);
    assert.equal(confirmations,2);
});
