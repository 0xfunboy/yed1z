import test from 'node:test';
import assert from 'node:assert/strict';
import type { Run, User } from '../src/contracts.ts';
import type { ExecutionTarget } from '../src/execution/types.ts';
import type { WorkbenchServers } from '../src/workbench-servers.ts';
import { bindChildCommand, canSelectCommandFolder } from '../src/orchestration/child-command.ts';

const target = {id:'demo',kind:'ssh',sshHost:'demo',nodeId:'demo',workspaceRoot:'/home/operator',
    workspaceSubdirectoriesOnly:true,runnerStateDirectory:'/home/operator/runner/journal',
    commandSandbox:'linux-bwrap-v1',commands:[]} satisfies ExecutionTarget;
const run = {mode:'chat',ownerId:'owner',spec:{serverId:'registered',targetId:'demo',workspace:'.',workspaceActions:true,
    serverDirectory:{path:target.workspaceRoot,machineIdentity:'machine',directoryIdentity:'parent'}}} as Run;
const bind = (cwd:string, workbench = {} as WorkbenchServers) => {
    const args = {executable:'bash',args:['-c','pwd'],cwd};
    return bindChildCommand(workbench,run,target,{id:'check',name:'run_command',arguments:JSON.stringify(args)},args);
};

test('a project shell needs a matching SSH chat root, a role with actions and an explicit safe subdirectory',async()=>{
    assert.ok(canSelectCommandFolder(run,target));
    for (const spec of [{serverDirectory:undefined},{serverId:undefined},{workspace:'nested'},{workspaceActions:undefined},
        {workspaceActionRestriction:'private-descendants' as const},{targetId:'other'}])
        assert.equal(canSelectCommandFolder({...run,spec:{...run.spec!,...spec}},target),false);
    assert.equal(canSelectCommandFolder(run,{...target,kind:'local'}),false);
    for(const cwd of ['.','./','..','./../other','a/../project','/home/operator/project','C:/project','a\\b',
        '.ssh','project/.git','project/node_modules','project\n','runner','runner/journal/temp'])
        await assert.rejects(bind(cwd),/sottocartella|journal/u);
});

test('project shell verifies access and identity and only rebases file observations for the chat',async()=>{
    const signal=new AbortController().signal;
    const owner={id:run.ownerId,role:'operator'} as User;
    const relativePath='project/code',directory=target.workspaceRoot+'/'+relativePath;
    let machineIdentity='other';
    const workbench={
        assertDestination(actor:User,id:string,tid:string,dir:string,children:boolean) {
            assert.deepEqual([actor.id,id,tid,dir,children],[run.ownerId,run.spec!.serverId,target.id,directory,true]);
        },
        async verify(){return {machineIdentity,targetId:target.id,relativePath,path:directory,directoryIdentity:'project-id'};}
    } as unknown as WorkbenchServers;
    const child=await bind('./project/code/',workbench);
    assert.equal(child.workspace,relativePath);
    assert.equal(JSON.parse(child.call.arguments).cwd,'.');
    await assert.rejects(child.assertWritable(owner,signal),/cambiata/u);
    machineIdentity='machine';
    await child.assertWritable(owner,signal);
    await assert.rejects(child.assertWritable({...owner,role:'viewer'},signal),/revocato/u);
    const patch={path:'one.ts',text:'patch',truncated:false};
    const result=child.receipt({ok:true,output:'',changedFiles:[patch.path],data:{fileChanges:[{path:patch.path}]},
        evidence:[{workspace:relativePath,targetId:target.id,kind:'patch',patch,startedAt:'',finishedAt:''}]});
    assert.deepEqual(result.changedFiles,['project/code/one.ts']);
    assert.deepEqual(result.data,{fileChanges:[{path:'project/code/one.ts'}]});
    assert.equal(result.evidence[0]?.patch?.path,'project/code/one.ts');
    assert.equal(result.evidence[0]?.workspace,relativePath);
    assert.equal(patch.path,'one.ts');
});
