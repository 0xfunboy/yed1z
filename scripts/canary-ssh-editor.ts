/** Operator QA: real Microsoft VS Code web workbench on a separate Linux host via private SSH forwards. */
import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { randomBytes,createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { parseArgs, promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import { now } from '../src/util.ts';

const {values:v}=parseArgs({options:Object.fromEntries(['host','vsix','official-server-tar','qa-activation-vsix','playwright','chromium','output'].map(k=>[k,{type:'string' as const}]))});
const given=(name:string)=>{const value=v[name];assert(typeof value==='string' && value,'Missing --'+name);return value;};
const host=given('host');assert(/^[a-zA-Z0-9][a-zA-Z0-9_.-]+$/u.test(host));
const require=createRequire(import.meta.url);
const {chromium}=require(path.resolve(given('playwright')));
const call=promisify(execFile),sshOptions=['-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=6','-o','ExitOnForwardFailure=yes'];
const ssh=async(command:string)=>(await call('ssh',[...sshOptions,host,command],{timeout:60000})).stdout.trim();
const remote=await ssh('umask 077 && mktemp -d /tmp/yed1z-vscode-XXXXXX');assert(/^\/tmp\/yed1z-vscode-[A-Za-z0-9]{6}$/u.test(remote));
const local=await mkdtemp(path.join(tmpdir(),'yed1z-remote-editor-')),token=randomBytes(32).toString('hex');
const config=defaultConfig();Object.assign(config,{bind:'127.0.0.1',port:0,inferenceListener:undefined,providers:[],targets:[],resourceGroups:[],links:[],nodes:[]});
const coordinator=new Application({config,directory:local}),user=coordinator.store.createUser('Remote QA','operator');
coordinator.store.put('project',{id:'remote-project',ownerId:user.user.id,name:'Remote SSH canary',description:'',memberIds:[],routes:{},verifyRecipeIds:[],createdAt:now(),updatedAt:now()});
const endpointPort=await coordinator.listen();
const proof:Record<string,unknown>={startedAt:now(),target:host,surface:'Microsoft VS Code Server web workbench plus workspace extension host on the remote machine, local Chromium, SSH forward and reverse coordinator forward.'};
let browser:any,tunnel:ChildProcess|undefined,launcher:ChildProcess|undefined;
try{
    const serverTokenFile=path.join(local,'server-token');await writeFile(serverTokenFile,token,{mode:0o600});
    let activationFile=v['qa-activation-vsix'] as string|undefined;
    if(!activationFile){
        const directory=path.join(local,'driver');
        await mkdir(directory);activationFile=path.join(local,'driver.vsix');
        await writeFile(path.join(directory,'package.json'),JSON.stringify({name:'rc4-workspace-probe',publisher:'yed1z-qa',version:'0.0.1',description:'Isolated release qualification',
            engines:{vscode:'^1.95.0'},main:'./extension.cjs',activationEvents:['onStartupFinished','*'],extensionKind:['workspace'],
            capabilities:{untrustedWorkspaces:{supported:true},virtualWorkspaces:{supported:true}}}));
        await writeFile(path.join(directory,'README.md'),'Local release qualification helper for a disposable SSH workspace.');
        await copyFile(new URL('../LICENSE.md',import.meta.url),path.join(directory,'LICENSE.md'));
        await build({entryPoints:[fileURLToPath(new URL('../qa/canary-rc4/editor-activation.ts',import.meta.url))],outfile:path.join(directory,'extension.cjs'),bundle:true,platform:'node',format:'cjs',external:['vscode']});
        const vsce=path.join(path.dirname(require.resolve('@vscode/vsce/package.json')),'vsce');
        await call(process.execPath,[vsce,'package','--no-dependencies','--no-rewrite-relative-links','--allow-missing-repository','--out',activationFile],{cwd:directory,timeout:30000});
    }
    const transfer=(file:string,name:string)=>call('scp',['-q','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes',path.resolve(file),host+':'+remote+'/'+name],{timeout:120000});
    await Promise.all([transfer(given('official-server-tar'),'editor.tar.gz'),transfer(given('vsix'),'product.vsix'),transfer(activationFile,'probe.vsix'),transfer(serverTokenFile,'server-token')]);
    const pkg=await readFile(given('vsix'));proof.vsixSha256=createHash('sha256').update(pkg).digest('hex');
    await ssh('cd '+remote+' && mkdir server profile extensions qa-workspace && tar -xzf editor.tar.gz -C server --strip-components=1 && ./server/bin/code-server --accept-server-license-terms --server-data-dir ./profile --extensions-dir ./extensions --install-extension ./product.vsix --force > install.log 2>&1 && ./server/bin/code-server --accept-server-license-terms --server-data-dir ./profile --extensions-dir ./extensions --install-extension ./probe.vsix --force >> install.log 2>&1');
    launcher=spawn('ssh',[...sshOptions,host,'cd '+remote+' && echo $$ > launcher.pid && exec ./server/bin/code-server --accept-server-license-terms --host 127.0.0.1 --port 0 --server-data-dir '+remote+'/profile --extensions-dir '+remote+'/extensions --connection-token-file '+remote+'/server-token > server.log 2>&1'],{stdio:'ignore'});
    let remotePort=0;
    for(let n=0;n<30 && !remotePort;n++){const line=await ssh('cd '+remote+' && cat server.log 2>/dev/null || true');remotePort=Number(line.match(/Extension host agent listening on (\d+)/)?.[1]??0);if(!remotePort)await new Promise(r=>setTimeout(r,200));}
    assert(remotePort,'Remote editor did not bind.');
    const ephemeral=createServer();await new Promise<void>(resolve=>ephemeral.listen(0,'127.0.0.1',resolve));const address=ephemeral.address();assert(address && typeof address==='object');
    const localPort=address.port;await new Promise<void>(resolve=>ephemeral.close(()=>resolve()));
    tunnel=spawn('ssh',[...sshOptions,'-N','-L','127.0.0.1:'+localPort+':127.0.0.1:'+remotePort,'-R','127.0.0.1:'+endpointPort+':127.0.0.1:'+endpointPort,host],{stdio:'ignore'});
    const base='http://127.0.0.1:'+localPort;
    for(let i=0;i<30;i++){try{await fetch(base);break;}catch{await new Promise(r=>setTimeout(r,200));}}
    browser=await chromium.launch({executablePath:given('chromium'),args:['--no-sandbox','--disable-dev-shm-usage']});
    const page=await browser.newPage({viewport:{width:1170,height:840},reducedMotion:'reduce'});
    await page.route('**/*',(request:any)=>{const url=new URL(request.request().url());return ['http:','https:'].includes(url.protocol)&&!['localhost','127.0.0.1'].includes(url.hostname)&&!url.hostname.endsWith('.localhost')&&!url.hostname.endsWith('.vscode-cdn.net')?request.abort():request.continue();});
    await page.goto(base+'/?'+new URLSearchParams({tkn:token,folder:remote+'/qa-workspace'}),{waitUntil:'domcontentloaded',timeout:20000});
    let frame:any;
    for(let n=0;n<75 && !frame;n++){
        const trust=page.getByRole('button',{name:/I trust|Trust Folder/i}).first();if(await trust.isVisible().catch(()=>false))await trust.click();
        if(n===10){await page.keyboard.press('F1');await page.waitForTimeout(300);await page.keyboard.type('YED1Z: Apri Control Room');await page.waitForTimeout(400);await page.keyboard.press('Enter');}
        for(const f of page.frames().filter((f:any)=>f!==page.mainFrame()))if(await f.locator('#app').count().catch(()=>0))frame=f;
        if(!frame)await page.waitForTimeout(400);
    }
    assert(frame,'Control Room frame did not open.');
    const activation=JSON.parse(await ssh('cat '+remote+'/qa-workspace/extension-host-proof.json'));assert(activation.active && activation.registeredCommands.includes('yed1z.configure'));
    proof.extension={version:activation.version,editorVersion:activation.editorVersion,remoteAuthority:activation.remoteType,commands:activation.registeredCommands};
    proof.remoteHostname=await ssh('hostname');proof.panelWidth=await frame.evaluate(()=>innerWidth);
    await page.keyboard.press('F1');await page.waitForTimeout(400);await page.keyboard.type('YED1Z: Configura connessione personalizzata');await page.waitForTimeout(350);await page.keyboard.press('Enter');
    const quick=page.locator('.quick-input-widget input:visible').first();
    await quick.waitFor({state:'visible',timeout:8000});await quick.fill('http://127.0.0.1:'+endpointPort);await quick.press('Enter');
    await page.locator('.quick-input-widget input[type=password]:visible').waitFor({timeout:8000});await quick.fill(user.token);await quick.press('Enter');
    await frame.locator('#native-start [data-start-project="remote-project"]').waitFor({state:'visible',timeout:16000});
    proof.remoteCoordinatorLogin=true;proof.ok=true;
}catch(error){proof.ok=false;proof.error=(error instanceof Error?error.message:String(error)).replaceAll(token,'[redacted]').replaceAll(user.token,'[redacted]').slice(0,520);}
finally{
    await browser?.close();tunnel?.kill();launcher?.kill();await coordinator.close();
    const reap=`import os,pathlib,signal
match="${remote}/server/node"
for p in pathlib.Path("/proc").glob("[0-9]*/exe"):
 try: fd=os.pidfd_open(int(p.parent.name))
 except (ProcessLookupError,PermissionError):continue
 try:
  if p.parent.stat().st_uid==os.getuid() and os.readlink(p) in {match,match+" (deleted)"}:signal.pidfd_send_signal(fd,signal.SIGTERM)
 except (FileNotFoundError,ProcessLookupError,PermissionError):pass
 finally:os.close(fd)`;
    await ssh("python3 -c '"+reap+"' && rm -rf -- "+remote);
    await rm(local,{recursive:true,force:true});proof.finishedAt=now();
    await writeFile(given('output'),JSON.stringify(proof,null,2)+'\n',{mode:0o600});
}
if(!proof.ok)process.exitCode=1;
