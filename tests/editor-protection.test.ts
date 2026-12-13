import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { checkEditorMutation, editorProtection, protectedEditorPath } from '../src/execution/editor-protection.ts';

const denied = {status:403,code:'EDITOR_PROTECTED'};
const cwd = {workingDirectory:true};

test('editor protection checks Windows drive roots, relocated system folders, aliases and profile data', () => {
    const policy = editorProtection(['~/Source/Personal', 'D:\\Backup'], 'win32', 'C:\\Users\\Alice', {
        SystemRoot:'D:\\Custom OS', ProgramFiles:'D:\\Installed', APPDATA:'C:\\Users\\Alice\\AppData\\Roaming',
        LOCALAPPDATA:'C:\\Users\\Alice\\AppData\\Local'
    });
    for (const value of [
        'C:\\', 'D:/', 'C:/UsErS','c:\\Users\\Alice', 'C:\\Program Files (x86)\\file', 'c:/WiNdOWs/system32/file',
        'c:\\ProgramData\\x', 'D:\\Installed\\tools', 'd:/custom os/x', 'c:/Users/Alice/AppData/Local/Programs/x',
        'c:/Users/Alice/.VSCODE/extensions/test','D:\\backup\\export.txt','c:/users/alice/source/personal/x',
        'D:Backup', '\\\\server\\share', '\\\\?\\C:\\path', 'C:\\PROGRA~1\\file','C:\\path.\\test',
        'C:\\path \\child', 'C:\\path\\x:stream','C:\\path\\CON.txt','C:\\path\\..\\x'
    ]) assert.equal(protectedEditorPath(policy,value),true,value);
    for (const value of ['C:/Users/Alice/AppData/Local/Temp/scratch', 'C:/Users/Alice/Source/Personal2/output',
        'D:\\Installed-old\\file','D:\\Backup-local\\report','C:/Users/Alice/Desktop/Project/README.md'])
        assert.equal(protectedEditorPath(policy,value),false,value);
    assert.equal(protectedEditorPath(policy,'C:\\Users\\Alice',cwd),false);
    assert.equal(protectedEditorPath(policy,'C:\\Users\\Alice\\Source',cwd),false);
    assert.equal(protectedEditorPath(policy,'D:/Backup',cwd),true);
});

test('editor protection matches Linux path components and macOS volume aliases and Unicode', () => {
    const linux = editorProtection(['~/Projects/Foto'],'linux','/home/alice');
    for (const value of ['/','/usr/lib/x','/etc/passwd','/boot/efi','/sys/devices','/dev/sda','/proc/1','/var/lib/x',
        '/home','/home/alice','/home/alice/.aws/a','/home/alice/.ssh','/home/alice/.gnupg/x','/home/alice/.config/app',
        '/home/alice/Downloads','/home/alice/Projects','/home/alice/Projects/Foto/sub','/tmp'])
        assert.equal(protectedEditorPath(linux,value),true,value);
    for (const value of ['/home/alice/Projects/foto','/home/alice/Projects/Fotografia','/home/alice/Documents/work',
        '/home/alice/Source/Repos','/tmp/project','/var/tmp/build','/etc-tools'])
        assert.equal(protectedEditorPath(linux,value),false,value);

    const mac = editorProtection(['~/Caffè','/tmp/Private'],'darwin','/Users/Alice');
    for (const value of ['/System/Library','/Applications/Code.app','/Library/X','/private/etc/hosts','/Volumes/Data',
        '/Users/alice/Library/Preferences','/users/alice/Caffe\u0300/file','/private/tmp/private/locked'])
        assert.equal(protectedEditorPath(mac,value),true,value);
    assert.equal(protectedEditorPath(mac,'/private/var/folders/ab/T/project'),false);
    assert.equal(protectedEditorPath(mac,'/Users/Alice/Documents/work'),false);
});

test('invalid protected folder settings fail closed as a whole', () => {
    for (const entry of ['','~/../a','relative','/tmp/\0bad','/tmp/*',42,null]) {
        assert.throws(()=>editorProtection(['/safe',entry as string],'linux','/home/alice'),denied);
    }
    assert.throws(()=>editorProtection(['C:relative'],'win32','C:\\Users\\Alice',{}),denied);
});

test('editor protection checks real paths, future targets, aliases and parent moves without blocking siblings',async t=>{
    const home = await realpath(await mkdtemp(path.join(tmpdir(),'editor-protection-')));
    t.after(()=>rm(home,{recursive:true,force:true,maxRetries:3}));
    const project = path.join(home,'Documents','Project');
    const data = path.join(project,'private');
    const alias = path.join(home,'link');
    await mkdir(data,{recursive:true});
    await symlink(data,alias,process.platform==='win32'?'junction':'dir');
    const policy = editorProtection([alias,'~/Documents/Project/reserved'],process.platform,home,{});
    const check = (item:string,options={})=>checkEditorMutation(policy,item,options);
    for (const item of [home,path.join(home,'Documents'),project]) {
        await assert.rejects(check(item),denied);
        await check(item,cwd);
    }
    for (const item of [data,path.join(data,'new','file'),alias,path.join(alias,'missing'),path.join(project,'reserved','file')]) {
        await assert.rejects(check(item),denied);
        await assert.rejects(check(item,cwd),denied);
    }
    await check(path.join(project,'private-files','new'));
    const original = path.join(data,'exists');
    const hardlink = path.join(project,'outside');
    await writeFile(original,'contents');
    await link(original,hardlink);
    await assert.rejects(check(hardlink),denied);
    const ordinary = editorProtection([],process.platform,home,{});
    await assert.rejects(checkEditorMutation(ordinary,path.join(alias,'missing')),denied);
});

test('private project entries and their containing directories survive cleanup alongside regular build outputs',async t=>{
    const project = await realpath(await mkdtemp(path.join(tmpdir(),'editor-cleanup-')));
    t.after(()=>rm(project,{recursive:true,force:true,maxRetries:3}));
    const policy = editorProtection();
    await mkdir(path.join(project,'.git'));
    await assert.rejects(checkEditorMutation(policy,project),denied);
    await checkEditorMutation(policy,project,cwd);
    await checkEditorMutation(policy,project,{writableMount:true});
    for (const name of ['.git/HEAD','.ssh/config','.gnupg/a','.env','.env.production','.ENV.LOCAL']) {
        await assert.rejects(checkEditorMutation(policy,path.join(project,'subproject',name)),denied);
    }
    for (const name of ['.env.example','.env.sample','.env.template','.gitignore','README.md','src/index.ts']) {
        await checkEditorMutation(policy,path.join(project,name));
    }
    for (const dir of ['node_modules','dist','build']) {
        const absolute = path.join(project,dir);
        await mkdir(absolute);
        await checkEditorMutation(policy,absolute);
    }
});
