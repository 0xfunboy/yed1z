import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdtemp, mkdir, writeFile, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import type { Conversation, GitSyncReceipt, Project, Provider, WorkspaceGitState } from '../src/contracts.ts';
import { conversationDestination } from '../src/shared/conversation-destination.ts';
import { canonicalWorkspaceResource } from '../src/resource-quarantine.ts';

const git=(cwd:string,...args:string[])=>execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid',...args],{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe'],env:{...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}}).trim();
test('conversation Git checks the bound checkout and never applies subfolder actions to the shared server root',async t=>{
    const root=await mkdtemp(path.join(tmpdir(),'yed1z-git-chat-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    const home=path.join(root,'home'),nested=path.join(home,'nested');
    await mkdir(nested,{recursive:true});
    for (const [dir,branch] of [[home,'top'],[nested,'inner']]) {
        git(dir,'init','--initial-branch='+branch);
        git(dir,'commit','--allow-empty','-m',branch);
    }
    const config=defaultConfig();
    config.port=0;config.providers=[];
    config.targets=[{id:'local',kind:'local',nodeId:'strix01',workspaceRoot:home,commands:[]}];
    const app=new Application({directory:path.join(root,'state'),config});
    const admin=app.store.createUser('qa','admin'),other=app.store.createUser('peer','operator');
    const address='http://127.0.0.1:'+await app.listen();
    t.after(()=>app.close());
    const post=async <T>(endpoint:string,data:object,token=admin.token)=>{
        const res=await fetch(address+endpoint,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data)});
        return {status:res.status,data:await res.json() as T};
    };
    async function open(title:string,serverPath?:string) {
        const response=await post<{project:Project;conversation:Conversation}>('/api/workbench/servers/configured%3Alocal/conversations',{title,serverPath});
        assert.equal(response.status,201,JSON.stringify(response.data));
        const {project,conversation}=response.data;
        return {project,endpoint:'/api/conversations/'+conversation.id+'/git/',expectedWorkspace:conversationDestination(project,conversation)};
    }
    const initial=await open('Initial'),sub=await open('Subfolder',nested);
    assert.equal(initial.project.id,sub.project.id);
    const account=await post<{id:string}>('/api/git-profiles',{label:'Personal',origin:'https://github.com',username:'fixture'});
    assert.equal(account.status,201);
    assert.equal((await post(initial.endpoint+'profile',{expectedWorkspace:initial.expectedWorkspace,profileId:account.data.id})).status,200);
    const expectedWorkspace=sub.expectedWorkspace;
    const selected=await post<WorkspaceGitState>(sub.endpoint+'state',{expectedWorkspace});
    assert.equal(selected.status,200,JSON.stringify(selected.data));
    assert.equal(selected.data.checkout.branch,'inner');
    assert.equal(selected.data.canSync,false);
    assert.deepEqual(selected.data.profiles,[]);assert.deepEqual(selected.data.operations,[]);
    assert.equal(selected.data.selectedProfileId,undefined);
    assert.equal((await post(sub.endpoint+'sync',{expectedWorkspace,action:'fetch'})).status,409);
    assert.equal((await post(sub.endpoint+'profile',{expectedWorkspace,profileId:''})).status,409);
    assert.equal((await post(sub.endpoint+'state',{})).status,428);
    assert.equal((await post(sub.endpoint+'state',{expectedWorkspace:initial.expectedWorkspace})).status,409);
    assert.equal((await post(initial.endpoint+'profile',{expectedWorkspace,profileId:''})).status,409);
    assert.ok([403,404].includes((await post(sub.endpoint+'state',{expectedWorkspace},other.token)).status));
    const top=await post<WorkspaceGitState>(initial.endpoint+'state',{expectedWorkspace:initial.expectedWorkspace});
    assert.equal(top.status,200,JSON.stringify(top.data));
    assert.equal(top.data.checkout.branch,'top');
    assert.equal(top.data.selectedProfileId,account.data.id);
    const rootState=()=>fetch(address+'/api/projects/'+initial.project.id+'/git',{headers:{Authorization:'Bearer '+admin.token}});
    const repository=await rootState();
    assert.equal(repository.status,200);
    assert.equal((await repository.json() as WorkspaceGitState).selectedProfileId,account.data.id);
    await rename(nested,nested+'-old');await mkdir(nested);
    assert.equal((await post(sub.endpoint+'state',{expectedWorkspace})).status,409);
    await rename(home,home+'-old');await mkdir(home);
    assert.equal((await rootState()).status,409);
    assert.equal((await post('/api/projects/'+initial.project.id+'/git/profile',{profileId:''})).status,409);
});

test('two private Git profiles clone, fast-forward and explicitly push via authenticated smart HTTP; receipts fence workspace mutations',async t=>{
    const root=await mkdtemp(path.join(tmpdir(),'yed1z-git-sync-test-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    // Run the real Git executable through a fixture that only records a boolean
    // failure if account credentials enter workspace children or command-line argv.
    const bin=path.join(root,'bin'), forbidden=path.join(root,'credential-boundary-failed');
    await mkdir(bin);
    const originalPath=process.env.PATH, realGit=execFileSync('which',['git'],{encoding:'utf8'}).trim();
    const wrapper = '#!/bin/sh\ncase "$PWD" in "'+root+'/workspaces"*) if [ -n "$YED1Z_GIT_HEADER" ]; then touch "'+forbidden+'"; exit 1; fi;; esac\ncase "$*" in *test-first*|*test-second*|*"Authorization: Basic"*) touch "'+forbidden+'"; exit 1;; esac\nexec "'+realGit+'" "$@"\n';
    await writeFile(path.join(bin,'git'),wrapper,{mode:0o700});process.env.PATH=bin+path.delimiter+originalPath;
    t.after(()=>{process.env.PATH=originalPath;});
    const remotes=path.join(root,'remotes'), seed=path.join(root,'seed'), projects=path.join(root,'workspaces');
    for (const p of [path.join(remotes,'org'),seed,path.join(projects,'demo'),path.join(projects,'disjoint')])await mkdir(p,{recursive:true});
    const bare=path.join(remotes,'org','demo.git');
    git(remotes,'init','--bare','--initial-branch=main',bare);
    git(bare,'config','http.receivepack','true');
    git(seed,'init','--initial-branch=main');await writeFile(path.join(seed,'readme'),'v1');
    git(seed,'add','.');git(seed,'commit','-m','first');git(seed,'push',bare,'main');
    const calls:string[]=[];
    let receivedRedirects=0, losePushReply=false;
    const pushAccepted=Promise.withResolvers<void>(), endPush=Promise.withResolvers<void>();
    const other=createServer((_q,r)=>{receivedRedirects++;r.writeHead(403);r.end();});
    await new Promise<void>(resolve=>other.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise<void>(r=>other.close(()=>r())));
    const otherAddr=other.address();assert.ok(otherAddr && typeof otherAddr==='object');
    const redirectOrigin='http://127.0.0.1:'+otherAddr.port;
    const server=createServer(async(req,res)=>{
        const user=Buffer.from((req.headers.authorization??'').slice(6),'base64').toString();
        if(!['alice:test-first','bob:test-second'].includes(user)){res.writeHead(401,{'WWW-Authenticate':'Basic realm="fixture"'});res.end();return;}
        calls.push(user.split(':')[0]);const url=new URL(req.url!,'http://localhost'), chunks=[];
        if(url.pathname.startsWith('/org/redirect.git/')){res.writeHead(302,{Location:redirectOrigin+url.pathname+url.search});res.end();return;}
        for await(const data of req)chunks.push(data);
        const cgi=spawnSync('git',['http-backend'],{input:Buffer.concat(chunks),maxBuffer:8_000_000,env:{PATH:process.env.PATH,GIT_PROJECT_ROOT:remotes,GIT_HTTP_EXPORT_ALL:'1',PATH_INFO:url.pathname,QUERY_STRING:url.search.slice(1),REQUEST_METHOD:req.method,CONTENT_TYPE:req.headers['content-type']??'',REMOTE_USER:user.split(':')[0],CONTENT_LENGTH:String(Buffer.concat(chunks).length)}});
        if(losePushReply && url.pathname.endsWith('/git-receive-pack') && req.method==='POST') {
            losePushReply=false;pushAccepted.resolve();await endPush.promise;res.destroy();return;
        }
        const split=cgi.stdout.indexOf('\r\n\r\n');
        if(split<0){res.writeHead(500);res.end();return;}
        let status=200;const headers:Record<string,string>={};
        for(const line of cgi.stdout.subarray(0,split).toString().split('\r\n')){const i=line.indexOf(':');const name=line.slice(0,i),value=line.slice(i+1).trim();if(name==='Status')status=Number(value.split(' ')[0]);else headers[name]=value;}
        res.writeHead(status,headers);res.end(cgi.stdout.subarray(split+4));
    });
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise<void>(r=>server.close(()=>r())));
    const address=server.address();assert.ok(address&&typeof address==='object');
    const origin='http://127.0.0.1:'+address.port, repository=origin+'/org/demo.git', target={id:'local',nodeId:'one',kind:'local' as const,workspaceRoot:projects,commands:[]};
    const app=new Application({directory:path.join(root,'state'),config:{...defaultConfig(),port:0,nodes:[],links:[],resourceGroups:[],providers:[],targets:[target],gitOrigins:[origin]}});
    const a=app.store.createUser('first','operator'),b=app.store.createUser('colleague','operator'),v=app.store.createUser('viewer','viewer');
    const project=app.store.put<Project>('project',{id:'prj_git',ownerId:a.user.id,memberIds:[b.user.id,v.user.id],targetId:target.id,workspace:'demo',name:'test',description:'',routes:{},verifyRecipeIds:[],createdAt:'2026',updatedAt:'2026'});
    const apiUrl='http://127.0.0.1:'+await app.listen();
    t.after(()=>app.close());
    const request=async(method:string,ep:string,data?:unknown,token=a.token)=>{
        const res=await fetch(apiUrl+ep,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});
        return {status:res.status,data:await res.json() as any};
    };
    const endpoint='/api/projects/'+project.id+'/git';
    const add=(label:string,username:string,token:string,owner=a.token)=>request('POST','/api/git-profiles',{label,username,token,origin},owner);
    const state=async(owner=a.token)=>(await request('GET',endpoint,undefined,owner)).data;
    const first=await add('Team','alice','test-first'),second=await add('Private','bob','test-second');
    assert.equal(first.status,201);assert.equal(second.status,201);
    assert.equal(JSON.stringify(await state()).includes('test-first'),false);
    assert.equal(app.store.secret(first.data.id),'test-first');
    assert.equal((await request('POST','/api/git-profiles',{label:'bad',origin:'https://unauthorized.invalid',username:'a'})).status,400);
    assert.equal((await add('No','alice','secret',v.token)).status,403);
    assert.equal((await state(b.token)).profiles.length,0);
    assert.equal((await request('POST',endpoint+'/profile',{profileId:first.data.id},b.token)).status,404);
    assert.equal((await request('PATCH','/api/git-profiles/'+first.data.id,{label:'hijack'},b.token)).status,404);
    const select=async(key:string)=>assert.equal((await request('POST',endpoint+'/profile',{profileId:key})).status,200);
    const sync=(action:string,profileId:string,extra={})=>request('POST',endpoint+'/sync',{action,profileId,...extra});
    await select(first.data.id);
    assert.equal((await state()).checkout.state,'empty');
    assert.equal((await sync('clone',first.data.id,{repository:redirectOrigin+'/org/repo.git',branch:'main'})).data.code,'GIT_URL');
    assert.equal((await sync('clone',first.data.id,{repository:origin+'/org/redirect.git',branch:'main'})).data.code,'GIT_COMMAND');
    assert.equal(receivedRedirects,0);
    const third=await add('Colleague','alice','test-first',b.token);
    assert.equal((await request('POST',endpoint+'/profile',{profileId:third.data.id},b.token)).status,200);
    assert.equal((await state(b.token)).selectedProfileId,third.data.id);
    assert.equal((await state()).selectedProfileId,first.data.id);
    // Real recipe subprocess and Git HTTP are deliberately overlapped.
    const engine = createServer((q,r)=>{
        const label=q.url?.split('/')[1] ?? '';
        r.writeHead(200,{'Content-Type':'application/json'});
        r.end(JSON.stringify({data:existsSync(path.join(root,label+'.release'))?[{id:label}]:[]}));
    });
    await new Promise<void>(r=>engine.listen(0,'127.0.0.1',r));t.after(()=>new Promise<void>(r=>engine.close(()=>r())));
    const engineAddress=engine.address();assert.ok(engineAddress && typeof engineAddress==='object');
    const disjointPath=path.join(root,'independent-target');await mkdir(disjointPath);
    app.config.targets.push({id:'independent',nodeId:'other',kind:'local',workspaceRoot:disjointPath,commands:[]});
    for(const [label,targetId] of [['overlap','local'],['separate','independent']]) {
        const target=app.config.targets.find(t=>t.id===targetId)!;
        target.commands.push({id:'launch',label:'Cold launch',controllerOnly:true,argv:[process.execPath,'-e',[
            "const fs = require('node:fs');",
            "fs.writeFileSync(process.argv[1], 'started');",
            "if (process.argv[3] === 'separate') fs.writeFileSync(process.argv[2], 'ready');",
            "const timer = setInterval(() => { if (fs.existsSync(process.argv[2])) clearInterval(timer); }, 10);"
        ].join(' '),path.join(root,label+'.started'),path.join(root,label+'.release'),label]});
        const p: Provider={id:label, label,kind:'openai-compatible',tag:'local',ownerId:a.user.id,createdAt:'2026',enabled:true,nodeIds:[target.nodeId],resourceGroupIds:[label+'-group']};
        app.store.put('provider',p);
        app.config.providers.push({...p,activation:{targetId,recipeId:'launch',expectedModel:label,modelsUrl:'http://127.0.0.1:'+engineAddress.port+'/'+label+'/v1/models',timeoutMs:8000}});
    }
    const launch=(label:string)=>app.catalog.activate(label,AbortSignal.timeout(10000));
    const launchActive=launch('overlap');
    try {
        const until=Date.now()+3500;
        while(!existsSync(path.join(root,'overlap.started')) && Date.now()<until)await delay(10);
        assert.ok(existsSync(path.join(root,'overlap.started')));
        assert.equal((await sync('clone',first.data.id,{repository,branch:'main'})).data.code,'GIT_LIFECYCLE_BUSY');
        assert.equal((await state()).checkout.state,'empty');
        assert.equal((await state()).operations.length,0);
    } finally { await writeFile(path.join(root,'overlap.release'),'ready'); await launchActive; }
    await rm(path.join(root,'overlap.started')); await rm(path.join(root,'overlap.release'));
    const clo=await sync('clone',first.data.id,{repository,branch:'main'});
    assert.equal(clo.status,200,JSON.stringify(clo.data));
    const workspace=path.join(projects,'demo');
    assert.equal(await readFile(path.join(workspace,'readme'),'utf8'),'v1');
    assert.equal(git(workspace,'remote','get-url','origin'),repository);
    assert.equal(calls.at(-1),'alice');
    await select(second.data.id);
    assert.equal((await state()).selectedProfileId,second.data.id);
    assert.equal((await sync('inspect',first.data.id)).status,409);
    const c=(await state()).checkout;
    await writeFile(path.join(seed,'readme'),'v2');git(seed,'commit','-am','update');git(seed,'push',bare,'main');
    const args={repository,branch:'main',expectedHead:c.head};
    await writeFile(path.join(workspace,'keep.txt'),'work in progress');
    assert.equal((await sync('pull',second.data.id,args)).data.code,'GIT_DIRTY');
    const fetched=await sync('fetch',second.data.id,args);assert.equal(fetched.status,200,JSON.stringify(fetched.data));
    assert.equal(git(workspace,'rev-parse','HEAD'),c.head);assert.equal(git(workspace,'rev-parse','refs/remotes/origin/main'),git(seed,'rev-parse','HEAD'));
    assert.equal(await readFile(path.join(workspace,'keep.txt'),'utf8'),'work in progress');
    await rm(path.join(workspace,'keep.txt'));
    // Even a repository-installed hook cannot observe an account secret or execute on pull.
    await mkdir(path.join(workspace,'.git/hooks'),{recursive:true});
    await writeFile(path.join(workspace,'.git/hooks/post-merge'),'#!/bin/sh\ntouch hook-executed\n',{mode:0o700});
    const pulled=await sync('pull',second.data.id,args);assert.equal(pulled.status,200,JSON.stringify(pulled.data));
    assert.equal(await readFile(path.join(workspace,'readme'),'utf8'),'v2');assert.equal(calls.at(-1),'bob');
    assert.equal(git(workspace,'status','--porcelain'),'');
    const upstream=git(bare,'rev-parse','refs/heads/main');
    await writeFile(path.join(workspace,'new'),'new');git(workspace,'add','new');git(workspace,'commit','-m','local');
    const local=git(workspace,'rev-parse','HEAD'), pushArgs={repository,branch:'main',expectedHead:local,expectedRemoteHead:upstream};
    assert.equal((await sync('push',second.data.id,pushArgs)).data.code,'GIT_CONFIRM');
    assert.equal(git(bare,'rev-parse','refs/heads/main'),upstream);
    git(workspace,'remote','set-url','--push','origin',origin+'/org/some-other-repo.git');
    assert.equal((await sync('push',second.data.id,{...pushArgs,confirm:true})).data.code,'GIT_PUSH_URL');
    git(workspace,'config','--unset','remote.origin.pushurl');
    losePushReply=true;
    const gitActive=sync('push',second.data.id,{...pushArgs,confirm:true});
    const nestedProject = { ...project, id: 'alias-prj', workspace: 'demo/subdirectory' };
    let preparationFinished = false;
    const preparation = pushAccepted.promise.then(() => app.prepareProject(nestedProject))
        .then(() => 'prepared', (error: {code?: string}) => error.code)
        .finally(() => { preparationFinished = true; });
    try {
        await pushAccepted.promise;
        const count=app.store.all('lifecycle-operation').length;
        await assert.rejects(launch('overlap'), {code:'GIT_LIFECYCLE_BUSY'});
        assert.equal(app.store.all('lifecycle-operation').length,count);
        assert.equal(existsSync(path.join(root,'overlap.started')),false);
        await launch('separate');
        assert.equal(existsSync(path.join(root,'separate.started')),true);
        await app.prepareProject({ ...project, workspace: 'independent' });
        assert.equal(existsSync(path.join(projects, 'independent')), true);
        assert.equal(preparationFinished, false, 'Overlapping preparation must wait for the active Git writer');
    } finally {endPush.resolve();}
    const push=await gitActive;assert.equal(push.data.code,'GIT_UNCERTAIN');
    assert.equal(await preparation, 'RESOURCE_QUARANTINED');
    assert.equal(existsSync(path.join(projects, nestedProject.workspace)), false);
    const uncertain=(await state()).operations.find((op:{status:string})=>op.status==='uncertain');assert.ok(uncertain);
    assert.ok(app.store.require<GitSyncReceipt>('git-operation',uncertain.id).pid);
    assert.equal((await sync('push',second.data.id,{...pushArgs,confirm:true})).data.code,'RESOURCE_QUARANTINED');
    assert.equal((await sync('reconcile',second.data.id,{operationId:uncertain.id,executorStopped:true,note:'Fixture CGI exited and ref observed'})).status,200);
    // Repeat a clean fast-forward to exercise the success path as well.
    await writeFile(path.join(workspace,'new'),'more');git(workspace,'commit','-am','local-again');
    const next=git(workspace,'rev-parse','HEAD');
    assert.equal((await sync('push',second.data.id,{...pushArgs,expectedHead:next,expectedRemoteHead:local,confirm:true})).status,200);
    assert.equal(git(bare,'rev-parse','refs/heads/main'),next);
    assert.equal((await state()).operations.filter((op:{status:string})=>op.status==='succeeded').length,4);
    git(workspace,'checkout','-b','feature');
    const absent=await sync('inspect',second.data.id);assert.equal(absent.data.remoteHead,'');
    const createArgs={...pushArgs,branch:'feature',expectedHead:next,expectedRemoteHead:'',confirm:true};
    assert.equal((await sync('push',second.data.id,{...createArgs,expectedRemoteHead:local})).status,409);
    assert.equal((await sync('push',second.data.id,createArgs)).status,200);
    assert.equal(git(bare,'rev-parse','refs/heads/feature'),next);
    git(workspace,'checkout','main');
    // A new local commit on each side cannot be merged or force-pushed by the panel.
    await writeFile(path.join(workspace,'left'),'left');git(workspace,'add','left');git(workspace,'commit','-m','local-only');
    git(seed,'fetch',bare,'main');git(seed,'merge','--ff-only','FETCH_HEAD');
    await writeFile(path.join(seed,'right'),'right');git(seed,'add','right');git(seed,'commit','-m','remote-only');git(seed,'push',bare,'main');
    const divergedRemote=git(bare,'rev-parse','main'), divergedLocal=git(workspace,'rev-parse','HEAD');
    const divergent={repository,branch:'main',expectedHead:divergedLocal,expectedRemoteHead:divergedRemote,confirm:true};
    assert.equal((await sync('pull',second.data.id,divergent)).data.code,'GIT_DIVERGED');
    assert.equal((await sync('push',second.data.id,divergent)).data.code,'GIT_DIVERGED');
    assert.equal(git(bare,'rev-parse','main'),divergedRemote);
    const op:GitSyncReceipt={id:'git_recovery',ownerId:a.user.id,projectId:project.id,action:'push',profileId:second.data.id,resource:await canonicalWorkspaceResource(target,'demo'),status:'running',createdAt:'2026',repository,branch:'main',before:upstream,expected:divergedRemote};
    app.store.put('git-operation',op);app.store.recover();
    await assert.rejects(app.orchestrator.assertWorkspaceWritable(project),{code:'RESOURCE_QUARANTINED'});
    await app.orchestrator.assertWorkspaceWritable({...project,workspace:'disjoint'});
    assert.equal((await sync('push',second.data.id,divergent)).data.code,'RESOURCE_QUARANTINED');
    assert.equal((await sync('inspect',second.data.id)).status,200);
    await assert.rejects(app.prepareProject(project), { code: 'RESOURCE_QUARANTINED' });
    await assert.rejects(app.prepareProject(nestedProject), { code: 'RESOURCE_QUARANTINED' });
    assert.equal((await request('DELETE','/api/git-profiles/'+second.data.id)).status,409);
    assert.equal((await sync('reconcile',second.data.id,{operationId:op.id,executorStopped:false,note:'Observed remote commit'})).status,409);
    assert.equal((await sync('reconcile',second.data.id,{operationId:op.id,executorStopped:true,note:'Observed remote commit'})).status,200);
    await app.orchestrator.assertWorkspaceWritable(project);
    assert.equal((await request('DELETE','/api/git-profiles/'+second.data.id)).status,200);
    assert.equal(app.store.secret(second.data.id),undefined);assert.equal((await state()).selectedProfileId,undefined);
    app.config.targets.push({id:'loopback-alias',nodeId:'different-label',kind:'ssh',sshHost:'admin@127.0.0.1',workspaceRoot:'/different-root',commands:[]});
    assert.equal((await state()).checkout.reason,'ambiguous-target');
    assert.equal((await sync('clone',first.data.id,{repository,branch:'main'})).data.code,'GIT_ALIASES');
    await assert.rejects(readFile(forbidden),{code:'ENOENT'});
});
