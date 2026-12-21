import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import type { InferenceRequest } from '../src/adapters/types.ts';
import { defaultConfig } from '../src/config.ts';
import type { Approval, Conversation, Evidence, Project, Run } from '../src/contracts.ts';
import { commandSandboxAvailable } from '../src/execution/controlled-command.ts';
import { quoteRemote } from '../src/execution/index.ts';
import type { ExecutionTarget } from '../src/execution/types.ts';
import { Application } from '../src/server.ts';
import { conversationDestination } from '../src/shared/conversation-destination.ts';
import { now } from '../src/util.ts';

const cwd = 'BOT/example';
for (const scenario of ['full', 'json', 'deny', 'replace', 'root', 'missing'] as const) {
    test('HTTP chat at an SSH browsing root confines Bash to an explicit project — '+scenario, {timeout:45_000}, async t=>{
        if (!await commandSandboxAvailable(AbortSignal.timeout(8000))) {
            t.skip('Requires the Linux runner sandbox and user systemd scopes');
            return;
        }
        const json=scenario==='json';
        const dir=await mkdtemp(path.join(tmpdir(),'yed1z-server-child-'));
        const root=path.join(dir,'home'), child=path.join(root,cwd);
        const oldPath=process.env.PATH;
        const target:ExecutionTarget={
            kind:'ssh',id:'fixture',sshHost:'fixture',nodeId:'strix01',commands:[],
            workspaceRoot:root,workspaceSubdirectoriesOnly:true,runnerStateDirectory:path.join(dir,'journal')
        };
        // Only SSH is substituted. Use the actual runner, protocol, journal and sandbox.
        const config=path.join(dir,'runner.json');
        const runner=path.resolve(import.meta.dirname,'../src/execution/runner-entry.ts');
        await writeFile(config,JSON.stringify({targets:[target]}));
        await writeFile(path.join(dir,'ssh'),'#!/bin/sh\nexec '+[process.execPath,runner,'--config',config,'--target',target.id].map(quoteRemote).join(' ')+'\n',{mode:0o700});
        await mkdir(child,{recursive:true});
        await writeFile(path.join(root,'BOT','sibling.txt'),'outside the project');
        process.env.PATH=dir+path.delimiter+oldPath;
        const calls:InferenceRequest[]=[];
        const args={executable:'/bin/bash',args:['-c','test ! -e ../sibling.txt && pwd >> proof.txt && echo project-only'],
            cwd:scenario==='missing' ? undefined : scenario==='root' ? '.' : cwd};
        const app=new Application({directory:path.join(dir,'state'),config:{
            ...defaultConfig(),port:0,telemetryIntervalMs:300000,targets:[],
            providers:[{id:'http-model',label:'Fixture',kind:'openai-compatible',enabled:true,nodeIds:[],resourceGroupIds:[],
                baseUrl:'http://127.0.0.1:1/v1',models:[{model:'chat',label:'Chat',contextWindow:32000,
                    capabilities:json?['chat']:['chat','tools'],...(json && {harnessToolTransport:'json-proposals' as const})}]}]
        },complete:async request=>{
            calls.push(request);
            const first=calls.length===1;
            const answer='Esito della verifica registrato.';
            return {
                text:json ? JSON.stringify(first ? {tool:'run_command',arguments:args} : {answer}) : first?'':answer,
                toolCalls:!json && first?[{id:'bash',name:'run_command',arguments:JSON.stringify(args)}]:[],
                usage:{inputTokens:10,outputTokens:10},quota:{state:'unknown',source:'unknown',observedAt:now()},
                metrics:{totalMs:1,sources:{usage:'provider',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}}
            };
        }});
        t.after(async()=>{
            await app.close();
            process.env.PATH=oldPath;
            await rm(dir,{recursive:true,force:true});
        });
        const owner=app.store.createUser('Operator','admin');
        app.catalog.seed(owner.user);
        const routeId=app.catalog.models(owner.user)[0]!.id;
        const port=await app.listen();
        app.config.targets.push(target);
        async function post<T>(endpoint:string,body:unknown,status:number):Promise<T> {
            const response=await fetch('http://127.0.0.1:'+port+'/api/'+endpoint,{method:'POST',
                headers:{Authorization:'Bearer '+owner.token,'Content-Type':'application/json'},body:JSON.stringify(body)});
            const data=await response.json();
            assert.equal(response.status,status,JSON.stringify(data));
            return data as T;
        }
        const {conversation,project}=await post<{conversation:Conversation;project:Project}>(
            'workbench/servers/configured%3Afixture/conversations',{routeId,serverPath:root},201);
        assert.equal(project.workspace,'.');
        const expectedWorkspace=conversationDestination(project,conversation);
        const base='conversations/'+conversation.id;
        const full=scenario!=='deny' && scenario!=='replace';
        const issued=full ? await post<{grant:{id:string}}>(base+'/full-access',{expectedWorkspace,confirm:true,durationMinutes:60},200) : undefined;
        const accepted=await post<Run>(base+'/messages',{
            text:'Esegui Bash nella cartella BOT/example e registra il percorso in proof.txt.',mode:'chat',routeId,
            expectedWorkspace,permissions:{write:full,commands:full,deploy:false},fullAccessGrantId:issued?.grant.id,webSearch:false,
            routing:{strategy:'pinned',fallbackRouteIds:[],automaticFallback:false}
        },202);
        const current=()=>app.store.require<Run>('run',accepted.id);
        const approvals=()=>app.store.all<Approval>('approval').filter(item=>item.runId===accepted.id);
        const deadline=Date.now()+25_000;
        while (!approvals().length && !['succeeded','failed','cancelled','interrupted'].includes(current().status)) {
            assert.ok(Date.now()<deadline,current().status);
            await wait(20);
        }
        assert.ok(calls.length,current().error);
        const prompt=JSON.stringify(calls[0].messages);
        assert.doesNotMatch(prompt,/Do not retry commands here by changing cwd/);
        if (json) assert.match(prompt,/run_command/);
        else {
            const tool=calls[0]?.tools?.find(item=>item.name==='run_command');
            assert.ok(tool,current().error ?? 'Missing project command tool');
            assert.deepEqual(new Set(tool.parameters.required as string[]),new Set(['executable','args','cwd']));
            assert.ok(!Object.hasOwn(tool.parameters.properties as object,'recipeId'));
        }
        const proof=path.join(child,'proof.txt');
        if (full) assert.deepEqual(approvals(),[]);
        else {
            const [pending]=approvals();
            assert.equal(pending?.kind,'command',current().error);
            assert.ok(pending.detail.includes('Workspace: '+child+'\n'),pending.detail);
            assert.equal(pending.status,'pending');
            await assert.rejects(readFile(proof),{code:'ENOENT'});
            if (scenario==='replace') {
                await rename(child,child+'-old');
                await mkdir(child);
            }
            await post('approvals/'+pending.id,{approved:scenario==='replace'},200);
        }
        await app.orchestrator.idle(accepted.id);
        const finished=current();
        assert.equal(finished.spec?.workspace,'.');
        assert.equal(finished.spec?.serverDirectory?.path,root);
        await assert.rejects(readFile(path.join(root,'proof.txt')),{code:'ENOENT'});
        if (scenario==='missing' || scenario==='root') {
            assert.equal(finished.operations?.length ?? 0,0);
            const rejected=finished.tasks[0].actions?.[0];
            assert.equal(rejected?.status,'failed');
            assert.match(rejected.output ?? '',/cwd/);
            assert.equal(rejected.terminal,undefined);
            await assert.rejects(readFile(proof),{code:'ENOENT'});
            return;
        }
        assert.equal(finished.operations?.length,1,JSON.stringify(finished.tasks[0].actions));
        const operation=finished.operations![0];
        assert.equal(operation.resource?.path,child);
        assert.equal(operation.executionWorkspace,cwd);
        const receipts=app.store.all<Evidence>('evidence').filter(item=>item.runId===accepted.id && item.title==='run_command');
        if (full) {
            assert.equal(finished.status,'succeeded',finished.error);
            assert.equal(operation.fullAccessApproved,true);
            assert.equal(operation.state,'succeeded');
            assert.equal(await readFile(proof,'utf8'),child+'\n');
            assert.equal(finished.tasks[0].actions?.[0]?.terminal?.cwd,child);
            assert.deepEqual(operation.fileChanges,[{path:cwd+'/proof.txt',kind:'created'}]);
            assert.equal(receipts.length,1);
            assert.equal(receipts[0].ok,true);
            assert.match(receipts[0].output,/project-only/);
            assert.deepEqual(receipts[0].details?.changedFiles,[cwd+'/proof.txt']);
        } else {
            assert.equal(approvals().length,1);
            assert.equal(operation.state,'denied');
            assert.equal(receipts.length,1);
            assert.equal(receipts[0].ok,false);
            await assert.rejects(readFile(proof),{code:'ENOENT'});
            if (scenario==='replace') {
                assert.match(receipts[0].output,/cartella.*cambiata/i);
                await assert.rejects(readFile(path.join(child+'-old','proof.txt')),{code:'ENOENT'});
            }
        }
    });
}
