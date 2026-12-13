import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { checkEditorCommand } from '../src/execution/editor-command-guard.ts';
import { editorProtection } from '../src/execution/editor-protection.ts';

const blocked = {status:403,code:'EDITOR_PROTECTED'};

test('editor command protection permits explicit cleanup only in the project and checks every operand',async t=>{
    const temp=await realpath(await mkdtemp(path.join(tmpdir(),'yed1z-guard-')));
    t.after(()=>rm(temp,{recursive:true,force:true}));
    const root=path.join(temp,'Project with spaces'), archive=path.join(root,'backup','important');
    await mkdir(archive,{recursive:true});
    const marker=path.join(archive,'keep.txt');
    await writeFile(marker,'untouched');
    const policy=editorProtection([archive]);
    const guard=(program:string,...args:string[])=>checkEditorCommand(policy,program,args,root,root);
    await guard('rm','-rf','--','build dir','backup-other');
    await guard('bash','-lc','rm -f -- "build dir/entry.js"');
    await guard('pwsh.exe','-Command',"Remove-Item -Recurse -LiteralPath 'build dir' -Force");
    await guard('pwsh.exe','-NoProfile','-NonInteractive','-Command',
        "Set-Content -LiteralPath 'receipt.txt' -Value (Get-Location).Path -Encoding UTF8; Write-Output 'chat-ok · città · 東京'");
    await guard('bash','-c',"echo before >partial.txt; echo 'partial receipt'; exec sleep 30");
    for (const destination of [root,'.','..',temp,'../sibling',path.parse(root).root,homedir(),marker,archive,'backup','backup/*','*.txt']) {
        await assert.rejects(guard('rm','-rf','safe',destination),blocked,destination);
    }
    await assert.rejects(guard('bash','-c','rm -rf -- "backup/important"'),blocked);
    await assert.rejects(guard('powershell','-Command',"Set-Content -LiteralPath 'backup/important/keep.txt' -Value 10"),blocked);
    await assert.rejects(guard('bash','-c','echo changed > backup/important/keep.txt'),blocked);
    await assert.rejects(guard('node','-e',"require('fs').writeFileSync('backup/important/keep.txt','')"),blocked);
    await assert.rejects(guard('cp','file',marker),blocked);
    if(process.platform!=='win32'){
        await symlink(archive,path.join(root,'alias'));
        await assert.rejects(guard('unlink','alias/keep.txt'),blocked);
    }
    assert.equal(await readFile(marker,'utf8'),'untouched');
});

test('editor command protection rejects destructive and ambiguous operations across native shells',async()=>{
    const policy=editorProtection();
    const root=process.cwd();
    const cases=[
        ['/bin/bash','-lc','rm -rf /'],
        ['/bin/zsh','-c','rm -fr ~/Library'],
        ['sh','-c','cd /etc && rm -f config'],
        ['sh','-c','r\\m -rf "$HOME"'],
        ['sh','-c','rm -rf "$selected"'],
        ['sh','-c','sudo /usr/bin/rm -rf /opt'],
        ['sh','-c','find . -type f -print0 | xargs -0 rm'],
        ['find','.','-name','*.old','-delete'],
        ['pwsh','-Command','Remove-Item -Recurse -Force $env:USERPROFILE'],
        ['powershell.exe','-NoProfile','-EncodedCommand','YQBiAGMA'],
        ['pwsh','-C',"Get-ChildItem C:\\Windows | Remove-Item -Force"],
        ['pwsh','-c',"& ('Rem'+'ove-Item') $env:USERPROFILE"],
        ['cmd.exe','/d','/c','rd /q /s %USERPROFILE%'],
        ['cmd','/c','del /f C:\\Windows\\*'],
        ['cmd','/c','r^d /s /q C:\\Windows'],
        ['node','-e',"require('fs').rmSync(target,{recursive:true})"],
        ['python3','-c',"import shutil; shutil.rmtree(folder)"],
        ['py','-c','from pathlib import Path; Path(file).unlink()'],
        ['pwsh','-Command',"[System.IO.Directory]::Delete('C:\\Windows',$true)"],
        ['powershell','-Command','Clear-Disk -Number 1 -RemoveData'],
        ['diskpart.exe','/s','disk.txt'],
        ['diskutil','eraseDisk','APFS','data','disk0'],
        ['mkfs.ext4','/dev/sda'],
        ['dd','if=/dev/zero','of=/dev/sda'],
        ['rsync','-a','--delete','source','destination'],
        ['robocopy','old','new','/MIR'],
        ['git','-C','repo','reset','--hard'],
        ['git','clean','-f','--','-n'],
        ['bash','-lc','git clean -dfx']
    ];
    for (const [program,...args] of cases)
        await assert.rejects(checkEditorCommand(policy,program,args,root,root),blocked,program+' '+args.join(' '));
});

test('editor command protection keeps ordinary PowerShell queries, builds and file receipts available',async()=>{
    const policy=editorProtection();
    const cases=[
        ['powershell.exe','-NoProfile','-NonInteractive','-Command',
            '$roots=@($env:ProgramFiles, $env:USERPROFILE); foreach ($dir in $roots) { Get-ChildItem $dir -Recurse -Depth 3 | Select-Object Name }'],
        ['pwsh','-c','Get-CimInstance Win32_VideoController | Select-Object Name, DriverVersion'],
        ['node','-e','require("fs").appendFileSync("proof.txt","checked");console.log(process.argv[1])','literal > text'],
        ['python3','-c','print("hello")'],
        ['git','status','--porcelain'],
        ['git','clean','-ndx'],
        ['git','commit','-m','clean build'],
        ['npm','run','test'],
        ['bash','-c','npm run build 2>&1 | tail -10']
    ];
    for (const [program,...args] of cases)
        await checkEditorCommand(policy,program,args,process.cwd(),process.cwd());
});
