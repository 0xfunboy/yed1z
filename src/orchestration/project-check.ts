import path from 'node:path';
import type { AgentTask, RunOperation } from '../contracts.ts';
import { visibleToolText } from '../shared/turn-trace.ts';

const relative=(value:string)=>/^[a-zA-Z0-9._][a-zA-Z0-9._/-]*$/u.test(value) && !value.split('/').includes('..');
const testFile=(value:string)=>relative(value.replaceAll('*','x')) && /\.[cm]?js$/u.test(value);

/** Only a literal, standalone check can furnish proof or be proposed again.
 * Recognize the prefix of a compound shell script for guidance only. Never
 * execute parsed text or infer a test result from the last pipeline stage. */
export function projectCheck(args:Record<string,unknown>) {
    if(args.recipeId || typeof args.executable!=='string' || !Array.isArray(args.args) ||
        !args.args.every(arg=>typeof arg==='string')) return;
    const base=args.cwd ?? '.';
    if(typeof base!=='string' || !relative(base))return;
    let cwd=path.posix.normalize(base).replace(/\/$/u,'');
    let exe=args.executable, argv:string[]=args.args, compound=false;
    if(/^(?:bash|sh|zsh)$/u.test(exe)) {
        if(argv.length!==2 || !['-c','-lc'].includes(argv[0]) || /[\r\n]/u.test(argv[1]))return;
        let script=argv[1].trim();
        const cd=/^cd\s+(\S+)\s+&&\s+/u.exec(script);
        if(cd) {
            if(!relative(cd[1]))return;
            cwd=path.posix.join(cwd,cd[1]).replace(/\/$/u,'');
            script=script.slice(cd[0].length);
        }
        const operator=script.search(/[;&|<>]/u);
        if(operator>=0) {
            compound=true;
            script=script.slice(0,operator).replace(/\s+\d+$/u,'');
        }
        [exe,...argv]=script.trim().split(/[ \t]+/u);
    }
    const scripts=['npm','pnpm','yarn','bun'].includes(exe);
    const command=scripts && ['run','run-script'].includes(argv[0]) ? argv.slice(1) : argv;
    if((scripts || ['cargo','go','dotnet'].includes(exe)) && command.length===1 &&
        ['test','check','build','typecheck'].includes(command[0])) {
        return {kind:command[0],cwd,compound,summary:[exe,...argv].join(' ')};
    }
    if(exe!=='node')return;
    let i=0;
    if(argv[i]==='--require' && argv[i+1]?.startsWith('./') && relative(argv[i+1]) && testFile(argv[i+1])) i+=2;
    if(argv[i++]!=='--test')return;
    if(/^--test-concurrency=[1-9]\d*$/u.test(argv[i]))i++;
    const files=argv.slice(i);
    const filter=files.findIndex(arg=>/^--test-name-pattern(?:=|$)/u.test(arg));
    if(filter>=0)compound=true;
    const selection=files.slice(0,filter>=0?filter:files.length);
    if(!selection.every(testFile))return;
    return {kind:'test',cwd,compound,summary:visibleToolText(['node',...argv.slice(0,i),...selection].join(' ')).slice(0,360),
        filtered:filter>=0,files:selection.length && !selection.some(file=>file.includes('*')) ? selection.length : undefined};
}

/** The latest attempt consumes all edits before it. Only an observed later
 * file change in this project can justify another check under normal policy. */
export function checkReplay(args:Record<string,unknown>,prior:RunOperation,commandKey:string,
    operations:RunOperation[],task:Pick<AgentTask,'id'|'actions'>) {
    const check=projectCheck(args);
    if(!check || prior.kind!=='command' || prior.taskId!==task.id)return;
    const attempts=operations.filter(op=>op.taskId===task.id && op.kind==='command' &&
        (op.commandFingerprint===commandKey || op.digest===prior.digest));
    const last=attempts.at(-1);
    if(!last || attempts.some(op=>!op.evidenceId || !op.finishedAt || op.reconciliation ||
        !['failed','succeeded'].includes(op.state)))return;
    const receipt=task.actions?.find(action=>action.id===last.id && action.evidenceId===last.evidenceId)?.terminal;
    if(!receipt || receipt.interruption || !Number.isInteger(receipt.exitCode))return;
    const changed=operations.slice(operations.indexOf(last)+1).some(op=>op.taskId===task.id && op.evidenceId &&
        op.state==='succeeded' && op.fileChanges?.some(file=>
            (check.cwd==='.' || file.path.startsWith(check.cwd+'/')) &&
            (op.kind==='write' || op.kind==='command' && /\.(?:[cm]?[jt]sx?|py|go|rs|cs|java|cpp|c|gd|html|css)$/iu.test(file.path))));
    const targeted=!!(check.files || check.filtered);
    return {last,fresh:changed && !check.compound,
        previousCheck:{command:check.summary,cwd:visibleToolText(check.cwd).slice(0,300),
            selectedFiles:check.files,nameFilter:check.filtered,compound:check.compound,exitCode:receipt.exitCode},
        instruction:[
            'Only this exact command was skipped. No new process started. Read the previous receipt.',
            check.compound && 'The shell exit code alone does not verify the test or build. Do not replay a compound script.',
            targeted && 'This targeted check neither verifies nor blocks a different full suite.',
            'If verification remains outstanding, propose the distinct required check with run_command using project cwd and direct argv. Avoid shell wrappers, redirects and pipes. Respect approvals.'
        ].filter(Boolean).join(' ')};
}
