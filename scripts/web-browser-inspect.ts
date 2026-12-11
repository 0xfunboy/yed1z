import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {lstat,open,readFile,readlink,realpath,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const execute=promisify(execFile);
const chromePath='/opt/yed1z/web-browser/chrome';
const expectedLabel='yed1z-public-browser//sandbox (enforce)';
const zeroCaps='0000000000000000',zygoteCaps='0000000000200000';
export const chromiumNamespacePolicySource='https://github.com/chromium/chromium/blob/160.0.8195.19/sandbox/policy/linux/sandbox_linux.cc#L646';

export function browserProcessStatus(status:string):{uid:number;gid:number;capEff:string;capPrm:string;capInh:string;noNewPrivs:string;seccomp:string;nsPidDepth?:number;innerPid?:number} {
    const lines=status.split('\n');
    const value=(key:string)=>lines.find(line=>line.startsWith(key+':'))?.slice(key.length+1).trim()??'';
    const identity=(key:string)=>{
        const fields=value(key).split(/\s+/u);
        assert.ok(fields.length===4&&fields.every(field=>/^\d+$/u.test(field)&&Number.isSafeInteger(Number(field))),`Invalid ${key} process identity fields`);
        const ids=fields.map(Number);assert.ok(ids.every(id=>id===ids[0]),`Real/effective/saved/filesystem ${key} identities differ`);
        return ids[0];
    };
    const nsPidRaw=value('NSpid');
    let nsPid:{nsPidDepth:number;innerPid:number}|undefined;
    if(nsPidRaw){
        const fields=nsPidRaw.split(/\s+/u).filter(Boolean);
        assert.ok(fields.length>=1&&fields.every(field=>/^\d+$/u.test(field)&&Number.isSafeInteger(Number(field))&&Number(field)>0),'Invalid NSpid process fields');
        nsPid={nsPidDepth:fields.length,innerPid:Number(fields.at(-1))};
    }
    return {uid:identity('Uid'),gid:identity('Gid'),capEff:value('CapEff'),capPrm:value('CapPrm'),capInh:value('CapInh'),noNewPrivs:value('NoNewPrivs'),seccomp:value('Seccomp'),...nsPid};
}

export interface BrowserProcessFacts extends Record<string,string|number|undefined> {
    pid:number;name:string;role:string;uid:number;gid:number;capEff:string;capPrm:string;capInh:string;
    noNewPrivs:string;seccomp:string;label:string;user:string;net:string;mount:string;uidMap:string;gidMap:string;
    executableVerified:number;disabledSandbox:number;noZygoteSandbox:number;nsPidDepth?:number;innerPid?:number;
}
export interface BrowserBoundary {
    uid:number;gid:number;hostUser:string;hostNet:string;hostMount:string;parents:Record<string,string>;
}
const namespaceId=(value:string)=>/^user:\[(\d+)\]$/u.exec(value)?.[1]??'';
function descendsFrom(child:string,parent:string,parents:Record<string,string>):boolean {
    const visited=new Set<string>();let cursor=namespaceId(child),target=namespaceId(parent);
    if(!cursor||!target||cursor===target)return false;
    for(let depth=0;depth<32;depth++){
        if(visited.has(cursor))return false;visited.add(cursor);
        cursor=parents[cursor];if(!cursor||cursor==='0')return false;if(cursor===target)return true;
    }
    return false;
}
function ancestryPath(child:string,host:string,parents:Record<string,string>):string {
    let cursor=namespaceId(child);const target=namespaceId(host),path:string[]=[];
    for(let depth=0;depth<32&&cursor;depth++){
        assert.ok(!path.includes(cursor),'Namespace parent cycle');path.push(cursor);
        if(cursor===target)return path.join('>');cursor=parents[cursor];
    }
    throw new Error('Namespace ancestry does not reach the host namespace.');
}
function oneMappedId(mapping:string,id:number):boolean {
    const rows=mapping.trim().split('\n');if(rows.length!==1)return false;
    const fields=rows[0].trim().split(/\s+/u).map(Number);
    return fields.length===3&&fields[0]===id&&fields[1]===id&&fields[2]===1;
}

/** A Chromium zygote intentionally retains SYS_ADMIN solely inside a second
 * nested user namespace to create each child's PID namespace. It is not a host
 * capability. All other Chrome roles must remain capability-free. */
export function qualifyBrowserProcesses(processes:BrowserProcessFacts[],boundary:BrowserBoundary):BrowserProcessFacts[] {
    const browserCandidates=processes.filter(process=>process.role==='browser');
    const primaryBrowsers=browserCandidates.filter(process=>!browserCandidates.some(other=>
        other.pid!==process.pid&&other.user!==process.user&&descendsFrom(process.user,other.user,boundary.parents)));
    assert.equal(primaryBrowsers.length,1,'Exactly one verified browser process is required.');
    const browser=primaryBrowsers[0];
    assert.ok(descendsFrom(browser.user,boundary.hostUser,boundary.parents),'Browser user namespace must descend from the host namespace.');
    assert.ok(processes.some(process=>process.role==='renderer'&&process.seccomp==='2'),'A renderer with a seccomp filter is required.');
    return processes.map(process=>{
        const check=(condition:unknown,detail:string)=>assert.ok(condition,`Inspection pid ${process.pid}: ${detail}`);
        check(process.executableVerified===1,'installed Chrome executable identity');
        check(process.uid===boundary.uid&&process.gid===boundary.gid,'service UID/GID');
        check(process.noNewPrivs==='1','NoNewPrivs');check(process.label===expectedLabel,'AppArmor label');
        check(process.disabledSandbox===0,'sandbox disabling arguments are forbidden');
        check(process.net!==boundary.hostNet&&process.mount!==boundary.hostMount,'host namespaces are inaccessible');
        check(process.user===browser.user||descendsFrom(process.user,browser.user,boundary.parents),'user namespace belongs to this browser');
        check(oneMappedId(process.uidMap,boundary.uid)&&oneMappedId(process.gidMap,boundary.gid),'single service-user UID/GID mappings');
        check(process.capInh===zeroCaps,'inheritable capabilities');
        const proof={namespaceParentageVerified:1,userNamespaceAncestry:ancestryPath(process.user,boundary.hostUser,boundary.parents),
            browserUserNamespace:browser.user,hostUserNamespace:boundary.hostUser};
        if(process.role==='browser'&&process.pid!==browser.pid){
            check(process.capEff===zeroCaps&&process.capPrm===zeroCaps,'nested namespace-sandbox init must have zero capabilities');
            check(descendsFrom(process.user,browser.user,boundary.parents),'nested namespace-sandbox init must descend from browser user namespace');
            check(process.net!==browser.net,'nested namespace-sandbox init has its own network namespace');
            check(process.noZygoteSandbox===0,'zygote sandbox enabled for namespace-sandbox init');
            check(process.innerPid===1&&(process.nsPidDepth??0)>(browser.nsPidDepth??0),'nested namespace-sandbox init must be PID 1 in a deeper PID namespace');
            return {...process,...proof,capabilityScope:'none',namespaceRole:'namespace-sandbox-init'};
        }
        if(process.capEff===zeroCaps){
            check(process.capPrm===zeroCaps,'permitted capabilities');
            if(process.role==='renderer')check(process.seccomp==='2','renderer seccomp filter');
            return {...process,...proof,capabilityScope:'none'};
        }
        check(process.role==='zygote'&&process.noZygoteSandbox===0,'capability holder must be the sandboxed zygote');
        check(process.capEff===zygoteCaps&&process.capPrm===zygoteCaps,'only namespace-scoped SYS_ADMIN is permitted');
        check(process.seccomp==='0','known namespace zygote role');
        check(descendsFrom(process.user,browser.user,boundary.parents),'zygote has its own descendant user namespace');
        check(process.net!==browser.net,'zygote has its own network namespace');
        return {...process,...proof,capabilityScope:'nested-user-namespace-zygote',policySource:chromiumNamespacePolicySource};
    });
}

export function browserRoleFromProcessTitle(title:string):{role:string;disabledSandbox:number;noZygoteSandbox:number} {
        // Chromium SetProcessTitleFromCommandLine replaces argv with one
        // space-separated title. Ordinary exec argv still uses NUL separators.
        // This is classification only; no token is ever executed or logged.
        const args=title.split(/[\0\s]+/u).filter(Boolean);
        assert.ok(!args.includes('--type'),'Ambiguous Chrome process role');
        const types=args.filter(arg=>arg.startsWith('--type='));assert.ok(types.length<=1,'Ambiguous Chrome process role');
        const role=types.length?types[0].slice('--type='.length):'browser';
        assert.ok(['browser','zygote','renderer','utility','gpu-process','broker'].includes(role),'Unknown Chrome process role');
        const disabled=['--no-sandbox','--disable-namespace-sandbox','--disable-seccomp-filter-sandbox','--disable-setuid-sandbox'];
        return {role,disabledSandbox:Number(args.some(arg=>disabled.some(flag=>arg===flag||arg.startsWith(flag+'=')))),
            noZygoteSandbox:Number(args.some(arg=>arg==='--no-zygote-sandbox'||arg.startsWith('--no-zygote-sandbox=')))};
}
async function chromeRole(pid:number):Promise<{role:string;disabledSandbox:number;noZygoteSandbox:number}> {
    const file=await open(`/proc/${pid}/cmdline`,'r');
    try {
        const buffer=Buffer.alloc(65537),{bytesRead}=await file.read(buffer,0,buffer.length,0);assert.ok(bytesRead>0&&bytesRead<=65536,'Chrome argv size');
        return browserRoleFromProcessTitle(buffer.subarray(0,bytesRead).toString('utf8'));
    } finally {await file.close();}
}

export function namespaceParentTree(listing:unknown):Record<string,string> {
    assert.ok(listing&&typeof listing==='object'&&'namespaces' in listing&&Array.isArray(listing.namespaces));
    const parents:Record<string,string>={};let count=0;
    const visit=(nodes:unknown[],depth:number)=>{
        assert.ok(depth<32);
        for(const entry of nodes){
            assert.ok(++count<=1024&&entry&&typeof entry==='object');
            const node=entry as {ns:number;pns:number;children?:unknown[]};
            assert.ok(Number.isSafeInteger(node.ns)&&node.ns>0&&Number.isSafeInteger(node.pns)&&node.pns>=0);
            const id=String(node.ns),parent=String(node.pns);assert.ok(!(id in parents)||parents[id]===parent,'Conflicting namespace parents');parents[id]=parent;
            if(node.children!==undefined){assert.ok(Array.isArray(node.children));visit(node.children,depth+1);}
        }
    };
    visit(listing.namespaces,0);return parents;
}

export function mergeNamespaceParents(base:Record<string,string>,extra:Record<string,string>):Record<string,string> {
    const merged:Record<string,string>={};
    const assign=(source:Record<string,string>)=>{
        for(const [id,parent]of Object.entries(source)){
            assert.ok(/^\d+$/u.test(id)&&Number(id)>0&&/^\d+$/u.test(parent),'Invalid namespace parent map entry');
            const current=merged[id];
            if(current===undefined)merged[id]=parent;
            else if(current!==parent){
                if(current==='0'&&parent!=='0')merged[id]=parent;
                else if(parent!=='0')throw new Error(`Conflicting namespace parents for ${id}: ${current} vs ${parent}`);
            }
        }
    };
    assign(base);assign(extra);return merged;
}

const NS_PARENT_WALK=`
import errno, fcntl, json, os, sys
NS_GET_PARENT = 0xb702
parents = {}
for raw_pid in sys.argv[1:]:
    try:
        pid = int(raw_pid)
        if pid <= 0:
            continue
        fd = os.open(f"/proc/{pid}/ns/user", os.O_RDONLY)
    except OSError:
        continue
    try:
        cur_ino = str(os.fstat(fd).st_ino)
        for _ in range(32):
            try:
                pfd = fcntl.ioctl(fd, NS_GET_PARENT)
            except OSError as exc:
                if exc.errno in (errno.EPERM, errno.ENOENT):
                    parents.setdefault(cur_ino, "0")
                break
            p_ino = str(os.fstat(pfd).st_ino)
            os.close(fd)
            fd = pfd
            if cur_ino in parents and parents[cur_ino] not in ("0", p_ino):
                raise RuntimeError(f"Conflicting parent for {cur_ino}")
            parents[cur_ino] = p_ino
            cur_ino = p_ino
    finally:
        try:
            os.close(fd)
        except OSError:
            pass
sys.stdout.write(json.dumps(parents))
`;

async function kernelNamespaceParents(pids:number[]):Promise<Record<string,string>> {
    const uniquePids=[...new Set(pids.filter(pid=>Number.isSafeInteger(pid)&&pid>0))];
    if(!uniquePids.length)return {};
    const link=await lstat('/usr/bin/python3');
    assert.ok(link.uid===0&&(link.isFile()||link.isSymbolicLink()));
    const pyBin=await realpath('/usr/bin/python3');
    assert.ok(pyBin.startsWith('/usr/bin/python3'));
    const info=await lstat(pyBin);
    assert.ok(info.isFile()&&!info.isSymbolicLink()&&info.uid===0&&!(info.mode&0o022));
    const result=await execute(pyBin,['-c',NS_PARENT_WALK,...uniquePids.map(String)],{env:{PATH:'/usr/bin:/bin',LC_ALL:'C'},timeout:3000,maxBuffer:64000});
    const parsed=JSON.parse(result.stdout) as unknown;
    assert.ok(parsed&&typeof parsed==='object'&&!Array.isArray(parsed));
    return parsed as Record<string,string>;
}

/** Read-only administrative inspector. No command lines or environment values
 * enter the report; only role flags and kernel process/namespace facts do. */
export async function inspectBrowserProcesses(pid:number,uid:number,ancestor:number):Promise<Array<Record<string,string|number|undefined>>> {
    let check='request',current=pid;
    const observations:Record<string,unknown>={pid,uid,ancestor};
    const processes:BrowserProcessFacts[]=[];
    try {
        assert.ok(Number.isSafeInteger(pid)&&pid>1&&Number.isSafeInteger(uid)&&uid>0&&Number.isSafeInteger(ancestor)&&ancestor>1);
        check='scope process UID';const scopeStatus=browserProcessStatus(await readFile(`/proc/${pid}/status`,'utf8'));
        observations.scopeUid=scopeStatus.uid;assert.equal(scopeStatus.uid,uid);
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
        check='installed executable';const executable=await lstat(chromePath);
        assert.ok(executable.isFile()&&!executable.isSymbolicLink()&&executable.uid===0&&!(executable.mode&0o022));
        const visit=async(processId:number):Promise<void>=>{
            current=processId;let children:string;
            try {
                check='process tree';children=await readFile(`/proc/${current}/task/${current}/children`,'utf8');
                const name=(await readFile(`/proc/${current}/comm`,'utf8')).trim();
                check='process executable identity';const identity=await stat(`/proc/${current}/exe`);
                if(identity.dev===executable.dev&&identity.ino===executable.ino){
                    check='Chrome status';const status=browserProcessStatus(await readFile(`/proc/${current}/status`,'utf8'));
                    assert.ok(status.innerPid!==undefined&&status.nsPidDepth!==undefined,'Missing NSpid in /proc status');
                    check='Chrome label';const label=(await readFile(`/proc/${current}/attr/current`,'utf8')).trim();
                    check='Chrome role';const role=await chromeRole(current);
                    check='Chrome namespace facts';const user=await readlink(`/proc/${current}/ns/user`),net=await readlink(`/proc/${current}/ns/net`),mount=await readlink(`/proc/${current}/ns/mnt`);
                    const uidMap=(await readFile(`/proc/${current}/uid_map`,'utf8')).trim(),gidMap=(await readFile(`/proc/${current}/gid_map`,'utf8')).trim();
                    // Append only after the entire observation succeeds. A disappearing
                    // process is never counted as a verified partial observation.
                    processes.push({pid:current,name,label,...status,...role,user,net,mount,uidMap,gidMap,executableVerified:1});
                }
            }catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return;throw error;}
            for(const descendant of children.trim().split(/\s+/u).filter(Boolean))await visit(Number(descendant));
        };
        await visit(pid);
        check='namespace parent inspector';const lsns=await lstat('/usr/bin/lsns');assert.ok(lsns.isFile()&&lsns.uid===0&&!(lsns.mode&0o022));
        // util-linux uses NS_GET_PARENT and includes ancestor namespaces without
        // remaining processes. No COMMAND/USER columns or private data are read.
        const listing=await execute('/usr/bin/lsns',['--type','user','--json','--tree=parent','--output','NS,PNS'],{env:{PATH:'/usr/bin:/bin',LC_ALL:'C'},timeout:3000,maxBuffer:64000});
        const kernelParents=await kernelNamespaceParents(processes.map(process=>process.pid));
        const parents=mergeNamespaceParents(namespaceParentTree(JSON.parse(listing.stdout)),kernelParents);
        const boundary:BrowserBoundary={uid,gid:scopeStatus.gid,hostUser:await readlink('/proc/self/ns/user'),hostNet:await readlink('/proc/self/ns/net'),hostMount:await readlink('/proc/self/ns/mnt'),parents};
        observations.boundary=boundary;check='process boundary policy';return qualifyBrowserProcesses(processes,boundary);
    } catch(error) {
        throw new Error('Browser inspection failed: '+JSON.stringify({check,current,code:(error as NodeJS.ErrnoException).code??'CHECK_FAILED',detail:error instanceof Error?error.message:'Unknown error',...observations,processes}));
    }
}

// Standalone, read-only reuse after installation; never provisions or launches a browser.
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
    const args=process.argv.slice(2);assert.equal(process.getuid?.(),0,'Administrative read-only inspection is required.');
    assert.ok(args.length===6&&args[0]==='--pid'&&args[2]==='--uid'&&args[4]==='--ancestor');
    console.log(JSON.stringify(await inspectBrowserProcesses(Number(args[1]),Number(args[3]),Number(args[5])),null,2));
}
