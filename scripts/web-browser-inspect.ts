import assert from 'node:assert/strict';
import {readFile,readlink} from 'node:fs/promises';

/** Administrative read-only inspection. The requested PID must belong to the
 * exact qualification child, with the expected UID and transient browser scope. */
export async function inspectBrowserProcesses(pid:number,uid:number,ancestor:number):Promise<Array<Record<string,string|number>>> {
    assert.ok(Number.isSafeInteger(pid)&&pid>1&&Number.isSafeInteger(uid)&&uid>0&&Number.isSafeInteger(ancestor)&&ancestor>1);
    const rootStatus=await readFile(`/proc/${pid}/status`,'utf8');
    assert.equal(Number(/^Uid:\s+(\d+)/mu.exec(rootStatus)?.[1]),uid);
    assert.match(await readFile(`/proc/${pid}/cgroup`,'utf8'),/\/yed1z-web-[a-f0-9-]+\.scope(?:\n|$)/u);
    let cursor=pid,found=false;
    for(let depth=0;depth<32&&cursor>1;depth++){
        if(cursor===ancestor){found=true;break;}
        const status=await readFile(`/proc/${cursor}/status`,'utf8');cursor=Number(/^PPid:\s+(\d+)/mu.exec(status)?.[1]);
    }
    assert.equal(found,true,'The browser must descend from the current qualification child.');
    const processes:Array<Record<string,string|number>>=[];
    const visit=async(current:number):Promise<void>=>{
        let children:string;
        try{
            children=await readFile(`/proc/${current}/task/${current}/children`,'utf8');
            const name=(await readFile(`/proc/${current}/comm`,'utf8')).trim();
            if(name==='chrome'||name.includes('chromium')){
                const status=await readFile(`/proc/${current}/status`,'utf8');
                const value=(key:string)=>new RegExp('^'+key+':\\s*(.+)$','mu').exec(status)?.[1]?.trim()??'';
                const label=(await readFile(`/proc/${current}/attr/current`,'utf8')).trim();
                assert.equal(Number(value('Uid').split(/\s+/u)[0]),uid);
                assert.equal(value('CapEff'),'0000000000000000');assert.equal(value('NoNewPrivs'),'1');
                assert.equal(label,'yed1z-public-browser//sandbox (enforce)');
                const net=await readlink(`/proc/${current}/ns/net`),mount=await readlink(`/proc/${current}/ns/mnt`);
                assert.notEqual(net,await readlink('/proc/self/ns/net'));assert.notEqual(mount,await readlink('/proc/self/ns/mnt'));
                processes.push({pid:current,name,label,capEff:value('CapEff'),noNewPrivs:value('NoNewPrivs'),seccomp:value('Seccomp'),net,mount});
            }
        }catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return;throw error;}
        for(const descendant of children.trim().split(/\s+/u).filter(Boolean))await visit(Number(descendant));
    };
    await visit(pid);assert.ok(processes.length>=2);assert.ok(processes.some(process=>process.seccomp==='2'));
    return processes;
}
