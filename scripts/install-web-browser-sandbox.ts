/** Explicit administrator provisioning; never invoked by a request, model, startup or build. */
import { chmod, chown, cp, lstat, mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {webBrowserLauncher as launcher,webBrowserProfilePath as profilePath,webBrowserDirectory as browserDirectory,webBrowserConfigPath as configPath,webBrowserProfile} from './web-browser-profile.ts';
const env=await realpath('/usr/bin/env');
const profile=webBrowserProfile(env);
const args=process.argv.slice(2),apply=args[0]==='--apply',sourceFlag=args.indexOf('--browser-source');
const source=sourceFlag>=0?args[sourceFlag+1]:undefined;
if(!apply){console.log(JSON.stringify({launcher,profilePath,browserDirectory,configPath,profile,
    change:'Installs fixed zero-argument launcher, root-owned browser runtime/config and scoped profile. Global sysctls and the system bwrap profile remain unchanged.'},null,2));}
else {
    if(process.platform!=='linux'||process.getuid?.()!==0||!source||!source.startsWith('/'))throw new Error('Explicit administrator invocation and --browser-source DIRECTORY are required.');
    for(const binary of ['/usr/bin/node','/usr/bin/bwrap',env]){const entry=await stat(binary);if(entry.uid!==0||(entry.mode&0o022))throw new Error('Untrusted system runtime.');}
    const destinations=[launcher,profilePath,browserDirectory,configPath];
    if((await readFile('/sys/kernel/security/apparmor/profiles','utf8')).split('\n').some(line=>line.startsWith('yed1z-public-browser ')))throw new Error('Refusing to replace an already loaded browser profile.');
    const absent=async(path:string)=>{try{await lstat(path);throw new Error('Refusing to overwrite an existing deployment: '+path);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}};
    for(const destination of destinations)await absent(destination);
    const parent=async(path:string):Promise<void>=>{
        if(path==='/')return;
        await parent(dirname(path));
        try{const entry=await lstat(path);if(!entry.isDirectory()||entry.isSymbolicLink()||entry.uid!==0||(entry.mode&0o022))throw new Error('Untrusted parent directory: '+path);}
        catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;await mkdir(path,{mode:0o755});await chmod(path,0o755);}
    };
    for(const destination of destinations)await parent(dirname(destination));
    const hashFile=async(path:string)=>{const hash=createHash('sha256');for await(const chunk of createReadStream(path))hash.update(chunk);return hash.digest('hex');};
    const manifest=async(directory:string):Promise<Record<string,string>>=>{
        const files:Record<string,string>={};
        const walk=async(base:string)=>{for(const entry of await readdir(base,{withFileTypes:true})){
            const path=join(base,entry.name);if(entry.isSymbolicLink())throw new Error('Browser archive must contain no symlinks.');
            if(entry.isDirectory())await walk(path);else if(entry.isFile())files[path.slice(directory.length+1)]=await hashFile(path);else throw new Error('Browser archive contains a special file.');
        }};await walk(directory);return Object.fromEntries(Object.entries(files).sort(([a],[b])=>a.localeCompare(b)));
    };
    const browserSource=await realpath(source);await stat(join(browserSource,'chrome'));
    const original=await manifest(browserSource),nonce=randomUUID();
    const stagedBrowser=join(dirname(browserDirectory),'.web-browser-'+nonce),stagedLauncher=launcher+'.'+nonce,
        stagedConfig=configPath+'.'+nonce,stagedProfile=profilePath+'.'+nonce;
    const staged=[stagedBrowser,stagedLauncher,stagedConfig,stagedProfile];
    const published:string[]=[];
    const secure=async(directory:string):Promise<void>=>{for(const entry of await readdir(directory,{withFileTypes:true})){
        const path=join(directory,entry.name);if(entry.isSymbolicLink())throw new Error('Browser archive must contain no symlinks.');
        const info=await stat(path);await chown(path,0,0);await chmod(path,entry.isDirectory()||(info.mode&0o111)?0o755:0o644);if(entry.isDirectory())await secure(path);
    }};
    try{
        await mkdir(stagedBrowser,{mode:0o700});await cp(browserSource,stagedBrowser,{recursive:true,errorOnExist:true});
        if(JSON.stringify(original)!==JSON.stringify(await manifest(stagedBrowser))||JSON.stringify(original)!==JSON.stringify(await manifest(browserSource)))throw new Error('Browser source changed during staging.');
        await secure(stagedBrowser);await chmod(stagedBrowser,0o755);
        const text=await readFile(resolve(dirname(fileURLToPath(import.meta.url)),'web-browser-launcher.ts'),'utf8');
        await writeFile(stagedLauncher,stripTypeScriptTypes(text),{mode:0o755,flag:'wx'});
        await writeFile(stagedConfig,JSON.stringify({executable:join(browserDirectory,'chrome')})+'\n',{mode:0o644,flag:'wx'});
        await writeFile(stagedProfile,profile,{mode:0o644,flag:'wx'});
        await chmod(stagedLauncher,0o755);await chmod(stagedConfig,0o644);await chmod(stagedProfile,0o644);
        await promisify(execFile)('/usr/sbin/apparmor_parser',['--skip-kernel-load','--skip-cache',stagedProfile],{timeout:10000,maxBuffer:64000});
        for(const [from,to]of [[stagedBrowser,browserDirectory],[stagedLauncher,launcher],[stagedConfig,configPath],[stagedProfile,profilePath]]){
            await absent(to);await rename(from,to);published.push(to);
        }
        await promisify(execFile)('/usr/sbin/apparmor_parser',['--replace',profilePath],{timeout:10000,maxBuffer:64000});
        console.log(JSON.stringify({launcher,profilePath,browserDirectory,configPath,launcherSha256:await hashFile(launcher),
            browserManifestSha256:createHash('sha256').update(JSON.stringify(original)).digest('hex'),browserFiles:Object.keys(original).length}));
    }catch(error){
        if(published.includes(profilePath))await promisify(execFile)('/usr/sbin/apparmor_parser',['--remove',profilePath],{timeout:10000,maxBuffer:64000}).catch(()=>{});
        for(const path of published.reverse())await rm(path,{recursive:true,force:true});
        throw error;
    }finally{for(const path of staged)await rm(path,{recursive:true,force:true});}
}
