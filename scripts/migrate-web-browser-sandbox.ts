/** One reviewed administrative migration. Backs up exact bytes/modes, runs the
 * actual browser as the service user, and restores the old profile on failure. */
import { chmod, lstat, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { execFile } from 'node:child_process';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { webBrowserLauncher as launcher, webBrowserProfilePath as profilePath, webBrowserConfigPath as configPath, webBrowserDirectory, webBrowserProfile } from './web-browser-profile.ts';
import { inspectBrowserProcesses } from './web-browser-inspect.ts';

const execute=promisify(execFile),scriptDirectory=dirname(fileURLToPath(import.meta.url));
const profile=webBrowserProfile(await realpath('/usr/bin/env'));
const launch=stripTypeScriptTypes(await readFile(join(scriptDirectory,'web-browser-launcher.ts'),'utf8'));
const hash=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
const files=[launcher,profilePath,configPath],parents=['/opt/yed1z','/etc/yed1z'];
const args=process.argv.slice(2),apply=args[0]==='--apply',userIndex=args.indexOf('--verify-user'),user=args[userIndex+1];
if(!apply){
    process.stdout.write(JSON.stringify({launcher,profilePath,launcherSha256:hash(launch),profileSha256:hash(profile),
        backup:'A new private /var/backups/yed1z-browser-* directory retains previous bytes and modes, including every browser runtime entry.',
        runtimePermissions:'Root-owned directories/executables become 0755, data 0644. Symlinks and special files are rejected; original modes are restored if qualification fails.',
        validation:'Offline AppArmor parser, installed browser under the service user, process/namespace/cgroup/native sandbox and broker checks.',
        rollback:'Any install or qualification error restores original bytes, modes and loaded profile. Existing active browser processes block migration.',
        profile},null,2)+'\n');
}else{
    if(process.getuid?.()!==0||!user||userIndex<0||!/^[a-z_][a-z0-9_-]*$/u.test(user))throw new Error('Explicit administrator invocation and --verify-user USER are required.');
    const uid=Number((await execute('/usr/bin/id',['-u',user],{timeout:3000})).stdout.trim());
    if(!Number.isSafeInteger(uid)||uid<1)throw new Error('Qualification must run under an unprivileged service user.');
    const verified=async(path:string)=>{const entry=await lstat(path);if(entry.isSymbolicLink()||entry.uid!==0||(entry.mode&0o022))throw new Error('Untrusted deployment path: '+path);return entry;};
    for(const path of [...files,...parents,'/usr/local/libexec','/etc/apparmor.d'])await verified(path);
    for(const name of await readdir('/proc'))if(/^\d+$/u.test(name)){
        try{if((await readFile('/proc/'+name+'/attr/current','utf8')).startsWith('yed1z-public-browser'))throw new Error('A browser process is active; migration requires an idle browser.');}
        catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT'&&(error as NodeJS.ErrnoException).code!=='EINVAL'&&(error as NodeJS.ErrnoException).code!=='ESRCH')throw error;}
    }
    const baseline=await Promise.all(files.map(async path=>({path,mode:(await verified(path)).mode&0o777,bytes:await readFile(path)})));
    const parentModes=await Promise.all(parents.map(async path=>({path,mode:(await verified(path)).mode&0o777})));
    const runtime:Array<{path:string;mode:number;targetMode:number;sha256?:string}>=[];
    const inventory=async(path:string):Promise<void>=>{
        const info=await verified(path),directory=info.isDirectory();
        if(!directory&&(!info.isFile()||info.nlink!==1))throw new Error('Unsupported browser runtime entry: '+path);
        let sha256:string|undefined;
        if(!directory){const digest=createHash('sha256');for await(const chunk of createReadStream(path))digest.update(chunk);sha256=digest.digest('hex');}
        runtime.push({path,mode:info.mode&0o777,targetMode:directory||(info.mode&0o111)?0o755:0o644,sha256});
        if(directory)for(const child of (await readdir(path)).sort())await inventory(join(path,child));
    };
    await inventory(webBrowserDirectory);
    const browserManifest=Object.fromEntries(runtime.filter(entry=>entry.sha256).map(entry=>[entry.path.slice(webBrowserDirectory.length+1),entry.sha256]).sort(([a],[b])=>a!.localeCompare(b!)));
    const browserManifestSha256=hash(JSON.stringify(browserManifest));
    const backup=await mkdtemp('/var/backups/yed1z-browser-');await chmod(backup,0o700);
    for(const [index,file]of baseline.entries())await writeFile(join(backup,String(index)),file.bytes,{mode:0o600,flag:'wx'});
    await writeFile(join(backup,'manifest.json'),JSON.stringify({files:baseline.map(({path,mode,bytes},index)=>({path,mode,index,sha256:hash(bytes)})),parents:parentModes,runtime,browserManifestSha256},null,2)+'\n',{mode:0o600,flag:'wx'});
    const atomic=async(path:string,bytes:string|Buffer,mode:number)=>{
        const temporary=path+'.'+randomUUID();
        try{await writeFile(temporary,bytes,{mode:0o600,flag:'wx'});await chmod(temporary,mode);await rename(temporary,path);}
        finally{await rm(temporary,{force:true});}
    };
    const candidate=join(backup,'candidate.profile');await writeFile(candidate,profile,{mode:0o600,flag:'wx'});
    await execute('/usr/sbin/apparmor_parser',['--skip-kernel-load','--skip-cache',candidate],{timeout:10000,maxBuffer:64000});
    let replaced=false,inspectionFailure:string|undefined;
    try{
        replaced=true;await atomic(launcher,launch,0o755);await atomic(profilePath,profile,0o644);
        await chmod(configPath,0o644);for(const path of parents)await chmod(path,0o755);
        for(const entry of runtime)await chmod(entry.path,entry.targetMode);
        await execute('/usr/sbin/apparmor_parser',['--replace',profilePath],{timeout:10000,maxBuffer:64000});
        const running=execute('/usr/sbin/runuser',['--user',user,'--','/usr/bin/env','-i','PATH=/usr/bin:/bin','XDG_RUNTIME_DIR=/run/user/'+uid,
            process.execPath,resolve(scriptDirectory,'web-browser-smoke.ts'),'--root-inspector'],{cwd:'/tmp',timeout:90000,maxBuffer:128000});
        let messages='',inspected=false;
        running.child.stdin?.on('error',()=>{});
        running.child.stdout?.on('data',(data:string|Buffer)=>{
            messages+=data.toString();
            for(;;){const end=messages.indexOf('\n');if(end<0)break;const line=messages.slice(0,end);messages=messages.slice(end+1);
                if(!line.startsWith('YED1Z_INSPECT ')||inspected)continue;inspected=true;
                void(async()=>{try{const request=JSON.parse(line.slice('YED1Z_INSPECT '.length));
                    const processes=await inspectBrowserProcesses(request.pid,uid,running.child.pid!);
                    running.child.stdin?.write(JSON.stringify({processes})+'\n');
                }catch(error){inspectionFailure=error instanceof Error?error.message:'Unknown inspection failure';
                    running.child.stdin?.write(JSON.stringify({error:inspectionFailure})+'\n');}})();
            }
        });
        const smoke=await running;
        const observed=JSON.parse(smoke.stdout.split('\n').filter(line=>!line.startsWith('YED1Z_INSPECT ')).join('\n'));
        if(observed.passed!==true||!inspected)throw new Error('Installed browser qualification did not pass.');
        await writeFile(join(backup,'qualification.json'),JSON.stringify(observed,null,2)+'\n',{mode:0o600});
        process.stdout.write(JSON.stringify({passed:true,backup,launcherSha256:hash(launch),profileSha256:hash(profile),browserManifestSha256,browserFiles:Object.keys(browserManifest).length,
            qualification:observed},null,2)+'\n');
    }catch(error){
        if(replaced){
            await execute('/usr/sbin/apparmor_parser',['--remove',profilePath],{timeout:10000,maxBuffer:64000}).catch(()=>{});
            for(const file of baseline)await atomic(file.path,file.bytes,file.mode);
            for(const entry of runtime.toReversed())await chmod(entry.path,entry.mode);
            for(const parent of parentModes)await chmod(parent.path,parent.mode);
            await execute('/usr/sbin/apparmor_parser',['--replace',profilePath],{timeout:10000,maxBuffer:64000});
        }
        const failure=error as Error&{stderr?:string;stdout?:string};
        await writeFile(join(backup,'failure.json'),JSON.stringify({message:failure.message,stderr:failure.stderr,stdout:failure.stdout,inspectionFailure,restored:replaced},null,2)+'\n',{mode:0o600});
        throw new Error('Browser migration qualification failed; previous deployment restored. Diagnostic: '+join(backup,'failure.json'),{cause:error});
    }
}
