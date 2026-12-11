import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {browserProcessStatus,browserRoleFromProcessTitle,namespaceParentTree,qualifyBrowserProcesses,type BrowserProcessFacts,type BrowserBoundary} from '../scripts/web-browser-inspect.ts';

const zero='0000000000000000',sysAdmin='0000000000200000';
test('Chromium flattened process titles and ordinary NUL argv preserve observed roles',()=>{
    for(const separator of ['\0',' '])for(const role of ['zygote','renderer','utility','gpu-process']){
        const title=['/browser/chrome','--type='+role,'--lang=en-US'].join(separator)+'\0';
        assert.equal(browserRoleFromProcessTitle(title).role,role);
    }
    assert.equal(browserRoleFromProcessTitle('/browser/chrome --headless\0').role,'browser');
    assert.throws(()=>browserRoleFromProcessTitle('/browser/chrome --type=zygote --type=renderer\0'),/Ambiguous/u);
    assert.throws(()=>browserRoleFromProcessTitle('/browser/chrome --type renderer\0'),/Ambiguous/u);
});
test('sandbox disabling markers are detected in flattened titles and NUL argv',()=>{
    for(const separator of ['\0',' '])for(const flag of ['--no-sandbox','--disable-namespace-sandbox','--disable-seccomp-filter-sandbox','--disable-setuid-sandbox'])
        assert.equal(browserRoleFromProcessTitle(['/browser/chrome','--type=renderer',flag].join(separator)).disabledSandbox,1);
    assert.equal(browserRoleFromProcessTitle('/browser/chrome --type=zygote --no-zygote-sandbox').noZygoteSandbox,1);
});
test('lsns parent tree preserves ancestor namespaces with no processes and rejects malformed relations',()=>{
    const tree={namespaces:[{ns:100,pns:0,children:[{ns:101,pns:100,children:[{ns:102,pns:101,children:[{ns:103,pns:102}]}]}]}]};
    assert.deepEqual(namespaceParentTree(tree),{'100':'0','101':'100','102':'101','103':'102'});
    assert.throws(()=>namespaceParentTree({namespaces:[{ns:101,pns:100},{ns:101,pns:999}]}),/Conflicting/u);
    assert.throws(()=>namespaceParentTree({namespaces:[{ns:101,pns:null}]}));
    assert.throws(()=>namespaceParentTree({namespaces:[{ns:101,pns:100,children:{}}]}));
});
function fixture():{processes:BrowserProcessFacts[];boundary:BrowserBoundary} {
    const base:BrowserProcessFacts={pid:100,name:'chrome',role:'browser',uid:1000,gid:1000,capEff:zero,capPrm:zero,capInh:zero,noNewPrivs:'1',seccomp:'0',
        label:'yed1z-public-browser//sandbox (enforce)',user:'user:[101]',net:'net:[201]',mount:'mnt:[301]',uidMap:'1000 1000 1',gidMap:'1000 1000 1',executableVerified:1,disabledSandbox:0,noZygoteSandbox:0};
    return {processes:[base,{...base,pid:101,role:'zygote',capEff:sysAdmin,capPrm:sysAdmin,user:'user:[103]',net:'net:[203]'},
        {...base,pid:102,role:'renderer',seccomp:'2',user:'user:[103]',net:'net:[203]'}],
        boundary:{uid:1000,gid:1000,hostUser:'user:[100]',hostNet:'net:[200]',hostMount:'mnt:[300]',parents:{'100':'0','101':'100','102':'101','103':'102'}}};
}

test('actual /proc and Chrome status fixture preserve effective, permitted and inheritable capabilities',async()=>{
    const own=browserProcessStatus(await readFile('/proc/self/status','utf8'));assert.equal(own.uid,process.getuid!());assert.equal(own.gid,process.getgid!());
    assert.match(own.capEff,/^[a-f0-9]{16}$/u);assert.match(own.noNewPrivs,/^[01]$/u);
    assert.deepEqual(browserProcessStatus('Uid:\t1000 1000 1000 1000\nGid:\t1000 1000 1000 1000\nCapEff:\t0000000000200000\nCapPrm:\t0000000000200000\nCapInh:\t0000000000000000\nNoNewPrivs:\t1\nSeccomp:\t0\n'),
        {uid:1000,gid:1000,capEff:sysAdmin,capPrm:sysAdmin,capInh:zero,noNewPrivs:'1',seccomp:'0'});
});

test('known Chromium zygote retains only SYS_ADMIN in a verified descendant user namespace',()=>{
    const {processes,boundary}=fixture();const observed=qualifyBrowserProcesses(processes,boundary);
    assert.equal(observed[0].capabilityScope,'none');assert.equal(observed[2].capabilityScope,'none');
    assert.equal(observed[1].capabilityScope,'nested-user-namespace-zygote');assert.equal(observed[1].userNamespaceAncestry,'103>102>101>100');
    assert.equal(observed[1].namespaceParentageVerified,1);assert.equal(observed[1].browserUserNamespace,'user:[101]');
});

for(const key of ['Uid','Gid']){
    const status=(field:string)=>key==='Uid'?`Uid:\t${field}\nGid:\t1000 1000 1000 1000\n`:`Uid:\t1000 1000 1000 1000\nGid:\t${field}\n`;
    for(const [index,role]of ['real','effective','saved','filesystem'].entries())test(`process status rejects divergent ${role} ${key}`,()=>{
        const ids=['1000','1000','1000','1000'];ids[index]='0';assert.throws(()=>browserProcessStatus(status(ids.join(' '))),/identities differ/u);
    });
    for(const [index,field]of ['', '1000 1000 1000', '1000 1000 1000 1000 1000', '1000 x 1000 1000',
        '1000 -1 1000 1000','1000 1e3 1000 1000','1000 9007199254740992 1000 1000'].entries())test(`process status rejects malformed ${key} case ${index+1}`,()=>{
        assert.throws(()=>browserProcessStatus(status(field)),/Invalid/u);
    });
}

const rejected:Array<[string,(processes:BrowserProcessFacts[],boundary:BrowserBoundary)=>void]>=[
    ['SYS_ADMIN on the browser',p=>{p[0].capEff=sysAdmin;p[0].capPrm=sysAdmin;}],
    ['SYS_ADMIN on a renderer',p=>{p[2].capEff=sysAdmin;p[2].capPrm=sysAdmin;}],
    ['zygote in the host user namespace',p=>{p[1].user='user:[100]';}],
    ['zygote in the browser user namespace',p=>{p[1].user='user:[101]';}],
    ['zygote in an unrelated descendant of the host',(p,b)=>{p[1].user='user:[104]';b.parents['104']='100';}],
    ['missing intermediate namespace parent',(p,b)=>{delete b.parents['102'];}],
    ['cyclic namespace parent map',(p,b)=>{b.parents['102']='103';}],
    ['extra effective capability',p=>{p[1].capEff='0000000000200001';}],
    ['extra permitted capability',p=>{p[1].capPrm='0000000000200001';}],
    ['inheritable capability',p=>{p[1].capInh=sysAdmin;}],
    ['root UID mapping',p=>{p[1].uidMap='1000 0 1';}],
    ['broad UID mapping',p=>{p[1].uidMap='0 0 4294967295';}],
    ['multiple UID mappings',p=>{p[1].uidMap='1000 1000 1\n0 0 1';}],
    ['broad GID mapping',p=>{p[1].gidMap='0 0 65536';}],
    ['host network namespace',p=>{p[1].net='net:[200]';}],
    ['browser network namespace reused by capability holder',p=>{p[1].net='net:[201]';}],
    ['host mount namespace',p=>{p[1].mount='mnt:[300]';}],
    ['wrong effective UID',p=>{p[1].uid=0;}],
    ['NoNewPrivs disabled',p=>{p[1].noNewPrivs='0';}],
    ['unenforced AppArmor profile',p=>{p[1].label='unconfined';}],
    ['executable identity mismatch',p=>{p[1].executableVerified=0;}],
    ['sandbox disabling flag',p=>{p[1].disabledSandbox=1;}],
    ['unsandboxed zygote role',p=>{p[1].noZygoteSandbox=1;}],
    ['renderer without seccomp',p=>{p[2].seccomp='0';}],
    ['only partial observations without a browser',p=>{p.shift();}],
    ['only partial observations without a renderer',p=>{p.pop();}],
];
for(const [name,mutate]of rejected)test('browser boundary rejects '+name,()=>{
    const {processes,boundary}=fixture();mutate(processes,boundary);assert.throws(()=>qualifyBrowserProcesses(processes,boundary));
});
