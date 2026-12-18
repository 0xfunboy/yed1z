import type test from 'node:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ExecutionTarget } from '../src/execution/types.ts';

// Run the real node entry point and SQLite journal. The transport shim never
// contacts an SSH server. It can drop a capability or damage an in-flight chunk.
export async function sshAssetHost(t:test.TestContext,workspaceDownloadHosts?:string[]) {
    const dir=await mkdtemp(path.join(tmpdir(),'yed1z-ssh-export-'));
    const root=path.join(dir,'workspace'),log=path.join(dir,'frames');
    const target:ExecutionTarget={id:'gpu',kind:'ssh',sshHost:'fixture',nodeId:'strix01',workspaceRoot:root,
        workspaceSubdirectoriesOnly:true,workspaceDownloadHosts,runnerStateDirectory:path.join(root,'journal'),commands:[]};
    await mkdir(root);
    const config=path.join(dir,'config.json');
    await writeFile(config,JSON.stringify({targets:[target]}));
    const runner=path.resolve(import.meta.dirname,'../src/execution/runner-entry.ts');
    await writeFile(path.join(dir,'ssh'),`#!${process.execPath}
const fs=require('node:fs'), rl=require('node:readline'), cp=require('node:child_process');
const log=${JSON.stringify(log)};
const child=cp.spawn(process.execPath,[${JSON.stringify(runner)},'--config',${JSON.stringify(config)},'--target','gpu'],{stdio:['pipe','pipe','inherit']});
let directoryOnly=false;
rl.createInterface({input:process.stdin}).on('line',line=>{
    const f=JSON.parse(line);
    // Only the directory fixture may perform an approved write. Never contact an external site.
    if(f.type==='start') directoryOnly=f.operation.kind==='create-directory';
    if(f.type==='approval' && f.approved===true && !directoryOnly) process.exit(19);
    if(f.type==='start' && (line.includes('Private prompt') || line.includes('base64')))process.exit(17);
    if(f.type==='asset-chunk' && f.offset===0 && fs.existsSync(log+'.corrupt')) f.base64='AAAA'+f.base64.slice(4);
    fs.appendFileSync(log,f.type+' '+line.length+'\\n');
    child.stdin.write(JSON.stringify(f)+'\\n');
}).on('close',()=>child.stdin.end());
rl.createInterface({input:child.stdout}).on('line',line=>{
    const f=JSON.parse(line);
    if(f.type==='hello' && fs.existsSync(log+'.legacy'))f.capabilities=f.capabilities.filter(c=>c!=='asset-export-v1');
    if(f.type==='hello' && fs.existsSync(log+'.legacyHash'))f.capabilities=f.capabilities.filter(c=>c!=='inspect-file-sha256-v1');
    if(f.type==='result' && fs.existsSync(log+'.badHash'))f.result.data.content='unexpected payload';
    if(f.type==='hello' && fs.existsSync(log+'.legacyApproval'))f.capabilities=f.capabilities.filter(c=>c!=='approval-window-v1');
    process.stdout.write(JSON.stringify(f)+'\\n');
});
child.on('exit',code=>process.exitCode=code||0);
`,{mode:0o700});
    const old=process.env.PATH;
    process.env.PATH=dir+path.delimiter+old;
    t.after(async()=>{process.env.PATH=old;await rm(dir,{recursive:true,force:true});});
    return {root,log,target};
}
