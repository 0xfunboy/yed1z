import path from 'node:path';
import type { AgentTask, RunOperation } from '../contracts.ts';
import { visibleToolText } from '../shared/turn-trace.ts';

const relative=(value:string)=>/^[a-zA-Z0-9._][a-zA-Z0-9._/-]*$/u.test(value) && !value.split('/').includes('..');
const testFile=(value:string)=>relative(value.replaceAll('*','x')) && /\.[cm]?[jt]s$/u.test(value);
const packageManager=(exe:string)=>['npm','pnpm','yarn','bun'].includes(exe);
const scriptPrefix=(argument:string)=>argument==='run' || argument==='run-script';
const nativeProject=(exe:string)=>['go','cargo','dotnet'].includes(exe);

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
    const scripts=packageManager(exe);
    const command=scripts && scriptPrefix(argv[0]) ? argv.slice(1) : argv;
    const [kind]=command;
    // `cargo run test` runs an application. Only package managers use a
    // script prefix, and only Cargo has a built-in check among native tools.
    if(command.length===1 && (scripts && (kind==='test' || (exe!=='npm' || scriptPrefix(argv[0])) &&
        ['check','build','typecheck'].includes(kind)) ||
        nativeProject(exe) && (kind==='test' || kind==='build' || exe==='cargo' && kind==='check'))) {
        return {kind,cwd,compound,summary:[exe,...argv].join(' ')};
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
    // A name glob can narrow a run just like an explicit list of files.
    const all=selection.length===1 && /^(?:\.\/)?(?:tests?\/)?(?:\*\*\/)?\*(?:\.(?:test|spec))?\.[cm]?[jt]s$/u.test(selection[0]);
    const glob=selection.some(file=>file.includes('*'));
    return {kind:'test',cwd,compound,summary:visibleToolText(['node',...argv.slice(0,i),...selection].join(' ')).slice(0,360),
        filtered:filter>=0 || glob && !all,files:selection.length && !glob ? selection.length : undefined};
}

/** A test runner with extra arguments can still prove a targeted check.
 * Keep this broader classification separate from the strict replay policy.
 * Never split argv on spaces or infer a result from a shell pipeline. */
export function checkEvidence(args:Record<string,unknown>,exe:string,argv:string[]) {
    const preview=argv.some(part=>part!=='--watch=false' && /^(?:--help|-h|--version|--dry-run|--list(?:-tests)?|--collect(?:-only)?|--listTests|--no-run|--showConfig|--print-config|--test-list|--watch|--list-files|-list)(?:=|$)/u.test(part));
    const none={test:false,build:false,targeted:false,preview};
    if(preview || args.recipeId) return none;
    const bin=exe.replace(/\.(?:cmd|exe)$/iu,'').toLowerCase();
    const check=projectCheck({...args,executable:bin,args:argv});
    if(check && !check.compound)
        return {test:check.kind==='test',build:check.kind==='build',targeted:!!(check.files || check.filtered),preview};

    const scripts=packageManager(bin);
    const [verb,...rest]=scripts && scriptPrefix(argv[0]) ? argv.slice(1) : argv;
    if(scripts || nativeProject(bin)) {
        if(verb==='build' && (bin!=='npm' || scriptPrefix(argv[0])))return {...none,build:true};
        if(verb!=='test' && !(scripts && /^test:[\w.-]+$/u.test(verb)))return none;
        const targeted=verb!=='test' || rest.some(arg=>!(bin==='go' && arg==='./...') &&
            !['--','--runInBand','--verbose','-v','--quiet','-q','--coverage','--watch=false'].includes(arg));
        return {...none,test:true,targeted};
    }
    const python=/^python(?:\d+(?:\.\d+)?)?$/u.test(bin) && verb==='-m';
    if(['pytest','unittest'].includes(python ? rest[0] : bin))
        return {...none,test:true,targeted:(python?rest.slice(1):argv).some(arg=>!['-q','-v','-vv','--quiet','--verbose'].includes(arg))};
    if(bin==='node' && verb==='--test')return {...none,test:true,targeted:true};
    if(bin==='make' && (!argv.length || argv.length===1 && ['all','build'].includes(verb)) ||
        bin==='cmake' && verb==='--build' && rest.length && !rest.some(arg=>['--target','-t','--'].includes(arg)))
        return {...none,build:true};
    return none;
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
