/** Leave transport headroom for workspace preparation, teardown and receipts. */
export const MAX_PROCESS_MS = 25 * 60_000;
export const processTimingHint = 'Use direct executable, args and project cwd for tests and builds so the exit code belongs to the check. Recognized checks default to 25 minutes, other commands to 90 seconds. For a known slow check allow up to 1500000 ms or split independent checks. Never rerun an interrupted command to obtain its result.';

const program = (value:string) => value.split(/[\\/]/u).at(-1)!.toLowerCase().replace(/\.(?:cmd|exe)$/u,'');

function nodeTests(args:string[]) {
    // A script argument named --test does not select the Node test runner.
    for (let i=0;i<args.length;i++) {
        const arg=args[i];
        if (arg==='--test') return true;
        if (['--require','-r','--loader','--import','--conditions','--test-concurrency'].includes(arg)) i++;
        else if (!/^--[\w-]+(?:=.+)?$/u.test(arg) || /^--(?:eval|print|check)(?:=|$)/u.test(arg)) return false;
    }
    return false;
}

function boundedCheck(bin:string,args:string[]) {
    if (args.some(arg=>arg==='-w' || /^--watch(?:All|[-=]|$)|:watch(?:$|:)/iu.test(arg))) return false;
    const [first,second] = args;
    const script = ['npm','pnpm','yarn','bun'].includes(bin) && (first==='run' || first==='run-script') ? second : first;
    return ['npm','pnpm','yarn','bun','deno','cargo','go','dotnet','make','gradle','gradlew','mvn'].includes(bin) &&
        /^(?:test|tests|build|check|verify|typecheck|lint)(?:$|:)/u.test(script ?? '') ||
        bin==='node' && nodeTests(args) ||
        /^python(?:3(?:\.\d+)?)?$/u.test(bin) && first==='-m' && (second==='pytest' || second==='unittest') ||
        ['pytest','jest','tsc'].includes(bin) || bin==='vitest' && first==='run';
}

function scriptArgument(bin:string,args:string[]) {
    if (['bash','sh','dash','zsh'].includes(bin) && args.length===2 && ['-c','-lc'].includes(args[0])) return args[1];
    if (bin==='cmd' && args.length===2 && args[0].toLowerCase()==='/c') return args[1];
    if (['powershell','pwsh'].includes(bin) && /^-(?:Command|c)$/iu.test(args.at(-2)??'') &&
        args.slice(0,-2).every(arg=>/^-(?:NoProfile|NonInteractive)$/iu.test(arg))) return args.at(-1);
}

function logOutput(command:string) {
    return /^(?:tail|head)(?:\s+(?:-n\s*)?-?\d+)?(?:\s+[\w./][\w./-]*)?$/u.test(command) ||
        /^tee(?:\s+-a)?\s+[\w./][\w./-]*$/u.test(command) ||
        /^echo\s+["']?(?:\w+=)?\$\?["']?$/u.test(command);
}

/** Duration only. Accept one literal check, optional cd and ordinary log
 * capture. Never execute this text or use it for approval, proof or replay. */
function shellCheck(bin:string,args:string[]) {
    const script=scriptArgument(bin,args);
    if (!script || /[\r\n]/u.test(script)) return false;
    const [head,...rest]=script.trim().replace(/^cd\s+(?:[\w./-]+|'[\w. /-]+'|"[\w. /-]+")\s*&&\s*/u,'').split(/[;|]/u);
    if (!rest.every(part=>logOutput(part.trim()))) return false;
    const line=head.replace(/(?:^|\s)(?:2>&1|[12]?>>?\s*[\w./-]+)/gu,' ').trim();
    if (!/^[\w.\/*:@=,+ \t-]+$/u.test(line)) return false;
    const [exe,...argv]=line.split(/[ \t]+/u);
    return boundedCheck(program(exe),argv);
}

/** An explicit shorter deadline always wins, including for large test suites. */
export function processTimeout(op:{executable:string;args:string[];timeoutMs?:number}):number {
    if (op.timeoutMs !== undefined) return op.timeoutMs;
    const bin=program(op.executable);
    return boundedCheck(bin,op.args) || shellCheck(bin,op.args) ? MAX_PROCESS_MS : 90_000;
}
