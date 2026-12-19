import test from 'node:test';
import assert from 'node:assert/strict';
import type { AgentTask, Evidence, Run } from '../src/contracts.ts';
import { assessWorkspaceDelivery, unknownReceiptReferences, workspaceCompletion } from '../src/orchestration/action-completion.ts';

const task={id:'task',attempts:[{id:'attempt'}]} as AgentTask;
const run={id:'run',projectId:'project',ownerId:'owner',spec:{serverId:'server',targetId:'runner',workspace:'team'},
    operations:[{id:'operation',taskId:'task',kind:'write',state:'succeeded'}]} as Run;
const receipt:Evidence={id:'ev_'+'1'.repeat(32),projectId:run.projectId,runId:run.id,taskId:task.id,kind:'tool',title:'write_file',ok:true,
    output:'Written.',createdAt:new Date().toISOString(),details:{operationId:'operation',action:{runId:'run',taskId:'task',ownerId:'owner',attemptId:'attempt',
        serverId:'server',targetId:'runner',workspace:'team'}}};

test('workspace completion requires a successful mutation receipt with current run, attempt and destination',()=>{
    assert.deepEqual(workspaceCompletion(run,task,[receipt]).completed,[receipt.id]);
    for(const field of ['runId','taskId','ownerId','attemptId','serverId','targetId','workspace']) {
        const changed=structuredClone(receipt);
        (changed.details!.action as Record<string,unknown>)[field]='other';
        assert.deepEqual(workspaceCompletion(run,task,[changed]).completed,[],field);
    }
    for(const changes of [{title:'read_file'},{ok:false},{details:{...receipt.details,denied:true}},
        {details:{...receipt.details,operationId:'unknown'}},{runId:'older-run'}])
        assert.deepEqual(workspaceCompletion(run,task,[{...receipt,...changes}]).completed,[]);
});

test('only revalidated chat checkpoint writes can complete delivery across inference attempts',()=>{
    const resumed={...task,chatResume:{actionCount:1,evidenceCount:1},attempts:[{id:'attempt'},{id:'next'}]} as AgentTask;
    const chat={...run,mode:'chat',operations:[{...run.operations![0],attemptId:'attempt'}]} as Run;
    const checkpoint=new Map([[receipt.id,receipt]]);
    assert.deepEqual(workspaceCompletion(chat,resumed,[receipt],checkpoint).completed,[receipt.id]);
    assert.deepEqual(workspaceCompletion(chat,resumed,[receipt]).completed,[]);
    assert.deepEqual(workspaceCompletion({...chat,mode:'mission'},resumed,[receipt],checkpoint).completed,[]);
    assert.deepEqual(workspaceCompletion(chat,resumed,[{...receipt}],checkpoint).completed,[]);
    chat.operations![0].attemptId='other';
    assert.deepEqual(workspaceCompletion(chat,resumed,[receipt],checkpoint).completed,[]);
});

test('completion repair is forbidden after a dispatched, denied, failed, uncertain or completed effect',()=>{
    assert.equal(workspaceCompletion({...run,operations:[]},task,[]).mayRepair,true);
    for(const state of ['dispatched','awaiting_approval','running','succeeded','failed','denied','uncertain'] as const)
        assert.equal(workspaceCompletion({...run,operations:[{...run.operations![0],state}]},task,[]).mayRepair,false,state);
    assert.equal(workspaceCompletion({...run,operations:[]},task,[{...receipt,ok:false}]).mayRepair,false);
});

test('read-only observations and a successful command without file effects never fulfill a workspace-change request',()=>{
    const proof={...receipt,title:'run_command'};
    assert.deepEqual(workspaceCompletion(run,task,[proof]).completed,[]);
    assert.deepEqual(workspaceCompletion(run,task,[{...proof,details:{...proof.details,fileChanges:[{path:'output.txt',kind:'created'}]}}]).completed,[receipt.id]);
});

test('receipt reference validation ignores inert code examples and accepts only known IDs in operational prose',()=>{
    const good=receipt.id,bad='ev_'+'2'.repeat(32),known=new Set([good]);
    assert.deepEqual(unknownReceiptReferences('Ricevuta reale '+good,known),[]);
    assert.deepEqual(unknownReceiptReferences('Proposta inviata: '+bad,known),[bad]);
    assert.deepEqual(unknownReceiptReferences('Ricevuta operativa `'+bad+'`',known),[bad]);
    assert.deepEqual(unknownReceiptReferences('Esempio:\n\n```json\n{"evidenceId":"'+bad+'"}\n```',known),[]);
    assert.deepEqual(unknownReceiptReferences('~~~text\n'+bad+'\n~~~\nRicevuta: '+good,known),[]);
});

test('delivery reconciles paths rather than operation counts or similarly named files',()=>{
    const evaluate=(goal:string,paths:string[],removed?:string)=>{
        const proofs:Evidence[]=paths.map((path,i)=>({...receipt,id:'ev_'+i,details:{...receipt.details,fileChanges:[{path,sha256:'v'+i,beforeSha256:null}]}}));
        if(removed)proofs.push({...receipt,id:'ev_removed',details:{...receipt.details,fileChanges:[{path:removed,sha256:null,beforeSha256:null}]}});
        return assessWorkspaceDelivery({...run,goal},workspaceCompletion(run,task,proofs));
    };
    assert.deepEqual(evaluate('Crea src/data.json e src/report.md',['other/data.json','src/report.md']).missing,['src/data.json']);
    assert.equal(evaluate('Create two files in the workspace',['one.txt','one.txt']).complete,false);
    assert.equal(evaluate('Crea "nome completo.txt" usando dati.csv',['nome completo.txt']).complete,true);
    assert.equal(evaluate('Modifica src/a.ts e src/b.ts',['src/a.ts','src/b.ts']).complete,true);
    assert.equal(evaluate('Leggi input.txt e crea output.txt',['output.txt']).complete,true);
    assert.equal(evaluate('Crea output.txt nel workspace',['output.txt'],'output.txt').complete,false);
});

test('folder-scoped counts, explicit parents, extensionless files and failed commands constrain delivery',()=>{
    const check=(goal:string,paths:string[],later?:Evidence)=>{
        const proofs:Evidence[]=[{...receipt,details:{...receipt.details,fileChanges:paths.map(path=>({path,kind:'created'}))}}];
        if(later)proofs.push(later);
        return assessWorkspaceDelivery({...run,goal},workspaceCompletion(run,task,proofs));
    };
    assert.deepEqual(check('Modifica README e LICENSE',['README']).missing,['LICENSE']);
    assert.equal(check('Scrivi "ciao" nel file prova.txt',['prova.txt']).complete,true);
    assert.deepEqual(check('Write "hello" to the file output.md',['other.md']).missing,['output.md']);
    assert.equal(check('Crea il file report.txt nella cartella docs',['report.txt']).complete,false);
    assert.equal(check('Crea il file report.txt nella cartella docs',['docs/report.txt']).complete,true);
    const grouped='Crea due file nella cartella X e tre file nella cartella Y';
    assert.equal(check(grouped,['X/a','X/b','X/c','Y/a','Y/b']).complete,false);
    assert.equal(check(grouped,['X/a','X/b','Y/a','Y/b','Y/c']).complete,true);
    const deleted={...receipt,id:'last',title:'run_command',ok:false,details:{...receipt.details,fileChanges:[{path:'a.txt',sha256:null}]}};
    assert.equal(check('Crea a.txt e b.txt',['a.txt','b.txt'],deleted).complete,false);
    const folder={...receipt,id:'dir',title:'create_directory',details:{...receipt.details,directory:{path:'docs',created:true}}};
    assert.deepEqual(check('Crea le cartelle docs e assets',[],folder).missing,['assets']);
    assert.equal(check('Crea la cartella docs e scrivi README.md al suo interno',['docs/README.md'],folder).complete,true);
});

test('unrelated files cannot prove a game build, named script, test run or file quantity',()=>{
    const assess=(goal:string,names:string[])=>{
        const proof={...receipt,details:{...receipt.details,fileChanges:names.map(path=>({path,kind:'created'}))}};
        return assessWorkspaceDelivery({...run,goal},workspaceCompletion(run,task,[proof]));
    };
    assert.equal(assess('Implementa il gioco e consegna una build funzionante',['other.log']).complete,false);
    assert.equal(assess('Implementa il gioco e consegna una build funzionante',['game.gd','game.exe']).complete,true);
    assert.equal(assess('Implementa il gioco e consegna una build, poi avviala',['game.gd','game.exe']).complete,false);
    assert.equal(assess('Crea cinque file di testo',['other.log']).missingCount,4);
    assert.equal(assess('Crea game.gd e esegui i test',['game.gd']).complete,false);
    assert.deepEqual(assess('Scrivi una funzione in game.gd e verifica la build',['other.log']).missing,['game.gd','Verifica della build']);
});
