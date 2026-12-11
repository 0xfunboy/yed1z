import assert from 'node:assert/strict';
import {readFile,readlink} from 'node:fs/promises';

export function browserProcessStatus(status:string):{uid:number;capEff:string;noNewPrivs:string;seccomp:string} {
    const lines=status.split('\n');
    const value=(key:string)=>lines.find(line=>line.startsWith(key+':'))?.slice(key.length+1).trim()??'';
    return {uid:Number(value('Uid').split(/\s+/u)[0]),capEff:value('CapEff'),noNewPrivs:value('NoNewPrivs'),seccomp:value('Seccomp')};
}

/** Administrative read-only inspection. The requested PID must belong to the
 * exact qualification child, with the expected UID and transient browser scope. */
export async function inspectBrowserProcesses(pid:number,uid:number,ancestor:number):Promise<Array<Record<string,string|number>>> {
    let check='request',current=pid;
    const observations:Record<string,unknown>={pid,uid,ancestor};
    const processes:Array<Record<string,string|number>>=[];
    try {
        assert.ok(Number.isSafeInteger(pid)&&pid>1&&Number.isSafeInteger(uid)&&uid>0&&Number.isSafeInteger(ancestor)&&ancestor>1);
        check='scope process UID';
        observations.scopeUid=browserProcessStatus(await readFile(`/proc/${pid}/status`,'utf8')).uid;
        assert.equal(observations.scopeUid,uid);
        check='scope membership';observations.scope=(await readFile(`/proc/${pid}/cgroup`,'utf8')).trim();
        assert.match(String(observations.scope),/\/yed1z-web-[a-f0-9-]+\.scope(?:\n|$)/u);
        check='qualification ancestry';let cursor=pid,found=false;
        const ancestry:Array<{pid:number;parent:number}>=[];observations.ancestry=ancestry;
        for(let depth=0;depth<32&&cursor>1;depth++){
            if(cursor===ancestor){found=true;break;}
            const status=await readFile(`/proc/${cursor}/status`,'utf8'),parent=Number(/^PPid:\s+(\d+)/mu.exec(status)?.[1]);
            ancestry.push({pid:cursor,parent});cursor=parent;
        }
        assert.equal(found,true);
        const hostNet=await readlink('/proc/self/ns/net'),hostMount=await readlink('/proc/self/ns/mnt');
        const visit=async(processId:number):Promise<void>=>{
            current=processId;let children:string;
            try {
                check='process tree';children=await readFile(`/proc/${current}/task/${current}/children`,'utf8');
                const name=(await readFile(`/proc/${current}/comm`,'utf8')).trim();
                if(name==='chrome'||name.includes('chromium')){
                    check='Chrome status';const status=browserProcessStatus(await readFile(`/proc/${current}/status`,'utf8'));
                    check='Chrome label';const label=(await readFile(`/proc/${current}/attr/current`,'utf8')).trim();
                    const record:Record<string,string|number>={pid:current,name,label,...status};processes.push(record);
                    check='Chrome network namespace';record.net=await readlink(`/proc/${current}/ns/net`);
                    check='Chrome mount namespace';record.mount=await readlink(`/proc/${current}/ns/mnt`);
                    check='Chrome UID';assert.equal(status.uid,uid);
                    check='Chrome effective capabilities';assert.equal(status.capEff,'0000000000000000');
                    check='Chrome NoNewPrivs';assert.equal(status.noNewPrivs,'1');
                    check='Chrome AppArmor label';assert.equal(label,'yed1z-public-browser//sandbox (enforce)');
                    check='Chrome network isolation';assert.notEqual(record.net,hostNet);
                    check='Chrome mount isolation';assert.notEqual(record.mount,hostMount);
                }
            }catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return;throw error;}
            for(const descendant of children.trim().split(/\s+/u).filter(Boolean))await visit(Number(descendant));
        };
        await visit(pid);check='Chrome process count';assert.ok(processes.length>=2);
        check='Chrome seccomp filter';assert.ok(processes.some(process=>process.seccomp==='2'));
        return processes;
    } catch(error) {
        // Only process-boundary facts are included: never cmdline, environ or file contents.
        throw new Error('Browser inspection failed: '+JSON.stringify({check,current,code:(error as NodeJS.ErrnoException).code??'CHECK_FAILED',...observations,processes}));
    }
}
