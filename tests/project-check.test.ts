import test from 'node:test';
import assert from 'node:assert/strict';
import type { RunOperation, AgentTask, Evidence } from '../src/contracts.ts';
import { checkReplay,projectCheck } from '../src/orchestration/project-check.ts';
import { deliveryFacts,softwareItems,needsFullSuite } from '../src/orchestration/delivery.ts';

const argv=['--require','./tests/bootstrap.cjs','--test','--test-concurrency=4','tests/*.test.js'];
const suite='node '+argv.join(' ');
const shell=(command:string)=>({executable:'bash',args:['-lc','cd BOT/project && '+command]});
const prior:RunOperation={kind:'command',id:'cmd',state:'failed',taskId:'task',label:'run_command',digest:'digest',
    evidenceId:'receipt',commandFingerprint:'fingerprint',startedAt:'1',finishedAt:'2'};
const patch:RunOperation={kind:'write',id:'patch',state:'succeeded',taskId:'task',label:'apply_patch',digest:'edit',
    evidenceId:'new',startedAt:'3',finishedAt:'4',fileChanges:[{path:'BOT/project/tests/example.test.js',kind:'modified'}]};
const action={id:prior.id,evidenceId:prior.evidenceId,status:'failed',kind:'command',title:'run_command',
    terminal:{command:suite,exitCode:1,outputTruncated:false}} as const;
const task:Pick<AgentTask,'id'|'actions'>={id:'task',actions:[action]};
const check=(args:Record<string,unknown>,ops=[prior,patch])=>checkReplay(args,prior,'fingerprint',ops,task);

test('Only a standalone suite or build after an observed project edit qualifies for a new check',()=>{
    for(const args of [shell(suite),{executable:'node',args:argv,cwd:'BOT/project'},
        {executable:'pnpm',args:['run','build'],cwd:'BOT/project'},shell('npm test')]) {
        assert.equal(check(args)?.fresh,true);
        assert.equal(check(args,[patch,prior])?.fresh,false);
        for(const other of [{state:'failed' as const},{taskId:'other'},{fileChanges:[]},{evidenceId:undefined},
            {fileChanges:[{path:'BOT/project2/index.ts',kind:'created' as const}]}])
            assert.equal(check(args,[prior,{...patch,...other}])?.fresh,false);
        for(const state of ['running','denied','uncertain','awaiting_approval','reconciled'] as const)
            assert.equal(check(args,[{...prior,state},patch]),undefined);
        for(const terminal of [{exitCode:null},{interruption:'timeout' as const}])
            assert.equal(checkReplay(args,prior,'fingerprint',[prior,patch],{id:'task',actions:[
                {...action,terminal:{...action.terminal,...terminal}}]}),undefined);
        const later={...prior,id:'second',digest:'different-timeout',evidenceId:'second-receipt'};
        const same=checkReplay(args,prior,'fingerprint',[prior,patch,later],{id:'task',actions:[action,
            {...action,id:later.id,evidenceId:later.evidenceId}]});
        assert.equal(same?.fresh,false);
        assert.equal(same?.last.id,later.id);
    }
});

test('A repeated targeted pipeline identifies its scope without repeating shell effects or exposing its tail',()=>{
    const command='node --require ./tests/bootstrap.cjs --test tests/one.test.js tests/two.test.js';
    for(const script of [command+' 2>&1 | grep pattern | head -30',command+" --test-name-pattern 'env private'"]) {
        const skipped=check(shell(script));
        assert.equal(skipped?.fresh,false);
        assert.equal(skipped?.previousCheck.selectedFiles,2);
        assert.equal(skipped?.previousCheck.command,command);
        assert.match(skipped!.instruction,/targeted check.*different full suite/);
        assert.doesNotMatch(JSON.stringify(skipped?.previousCheck),/grep|private/);
    }
    for(const command of [suite+' >/tmp/full.log; echo OK','npm run build && npm publish','npm test | tee report',
        'node --eval payload --test','node --test $(touch x)','cd .. && npm test','npm run deploy','cargo run build','python anything.py'])
        assert.ok(!check(shell(command))?.fresh,command);
});

test('Standalone node --require before --test counts as evidence, shell pipeline exit zero does not',()=>{
    for(const args of [shell(suite),{executable:'node',args:argv}]) {
        const proof=deliveryFacts('run_command',args,{ok:true,output:'',evidence:[],exitCode:0});
        assert.equal(proof.commandCheck?.test,true);
        assert.equal(proof.commandCheck?.passed,true);
    }
    assert.equal(deliveryFacts('run_command',shell(suite+' | head'),{ok:true,output:'',evidence:[],exitCode:0}).commandCheck?.test,false);
    assert.equal(projectCheck(shell('node --test --help')),undefined);
});

test('A successful rerun on selected files cannot complete an explicitly requested full suite',()=>{
    const receipt=(command:string)=>({id:'ev',ok:true,
        details:deliveryFacts('run_command',shell(command),{ok:true,output:'',evidence:[],exitCode:0})}) as Evidence;
    const small=receipt(suite.replace('*','example'));
    const status=(goal:string,rows:Evidence[])=>softwareItems(goal,rows,new Set(),[])[0].status;
    assert.equal(status('Esegui i test mirati',[small]),'verified');
    assert.equal(status('Esegui la suite completa',[small]),'pending');
    assert.equal(status('Esegui la suite completa',[small,receipt(suite)]),'verified');
});

const observed=(executable:string,...args:string[])=>({id:'ev',ok:true,
    details:deliveryFacts('run_command',{executable,args},{ok:true,output:'',evidence:[],exitCode:0})}) as Evidence;
const verification=(goal:string,...rows:Evidence[])=>softwareItems(goal,rows,new Set(),[])[0]?.status;

test('Only a matching command can verify a suite or build, not a preview or a similarly named command',()=>{
    for(const args of [['cargo','run','test'],['node','--test-name-pattern=foo'],['pnpm','run','check'],
        ['npm','test','--help'],['node','--test-reporter=spec'],['npm','run test'],['cargo','check'],['test'],
        ['pytest','--collect-only'],['go','test','-list','.'],['cargo','test','--no-run']]) {
        assert.equal(verification('Esegui i test',observed(args[0],...args.slice(1))),'pending',args.join(' '));
    }
    for(const args of [['make','clean'],['make','-n'],['make','--help'],['cmake','--build','.','--target','clean'],
        ['cargo','run','build'],['npm','run','build','--help'],['npm','run','build:docs']])
        assert.equal(verification('Verifica la build',observed(args[0],...args.slice(1))),'pending',args.join(' '));
    for(const cmd of ['go typecheck','go check','cargo typecheck','dotnet check','dotnet typecheck','npm build'])
        assert.ok(!check(shell(cmd))?.fresh,cmd);
});

test('Selectors, partial globs and name filters never certify the full suite, including on Windows',()=>{
    for(const row of [observed('node','--test','tests/partial*.test.js'),observed('node','--test','--test-only'),
        observed('node','--test','--test-name-pattern=selected'),observed('node','--test','tests/one.ts'),
        observed('pnpm','run','test','--','--filter','single'),observed('npm','run','test:one'),
        observed('pytest','-k','one'),observed('python3','-m','pytest','tests/file.py'),
        observed('C:\\nodejs\\node.exe','--test','one.js'),observed('bash','-c','node --test tests/unit/*.test.js')]) {
        assert.equal(verification('Esegui i test mirati',row),'verified');
        assert.equal(verification('Rilancia la suite completa',row),'pending');
    }
    for(const row of [observed('npm.cmd','run','test'),observed('node','--test'),observed('pytest','-q'),
        observed('pnpm','test','--','--runInBand'),observed('go','test','./...')])
        assert.equal(verification('Run the full test suite',row),'verified');
});

test('A later edit to a module or project manifest invalidates old checks until a new full run',()=>{
    const full=observed('npm','test'), goal='Esegui tutti i test';
    for(const path of ['tests/entry.mjs','bootstrap.cjs','package.json','tsconfig.json','src/a.go','src/entry.mts']) {
        const edit={id:'edit',ok:true,details:{fileChanges:[{path,kind:'modified'}]}} as Evidence;
        assert.equal(verification(goal,full,edit,observed('node','--test','one.test.js')),'pending',path);
        assert.equal(verification(goal,full,edit,full),'verified',path);
    }
});

test('A later full test failure or a concrete blocker does not trigger a repeat',()=>{
    const small=observed('node','--test','one.js');
    const failed={...observed('node','--test'),ok:false};
    assert.equal(needsFullSuite([small],'Finito.'),true);
    assert.equal(needsFullSuite([small,failed],'Finito.'),false);
    assert.equal(needsFullSuite([small],'Bloccato per permessi.'),false);
    assert.equal(needsFullSuite([small],'Missing dependency.'),false);
});

test('Cancelled tests followed by isolated successes cannot certify a complete run',()=>{
    const goal='Esegui tutti i test';
    const small=observed('node','--test','one.js');
    for (const marker of ['#','ℹ']) {
        const output=marker+' fail 0\n'+marker+' cancelled 17\n'+marker+' skipped 1';
        const interrupted={id:'full',ok:true,details:deliveryFacts('run_command',{executable:'npm',args:['test']},
            {ok:true,output,evidence:[],exitCode:0})} as Evidence;
        assert.equal(verification(goal,interrupted,small),'pending');
        assert.equal(verification(goal,interrupted,small,observed('node','--test')),'verified');
    }
});
