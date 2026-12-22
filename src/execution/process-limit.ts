/** Leave transport headroom for workspace preparation, teardown and receipts. */
export const MAX_PROCESS_MS = 25 * 60_000;
export const processTimingHint = 'Omit timeoutMs for complete test suites and builds. They default to 25 minutes. For a known slow check allow up to 1500000 ms or split independent checks. Never rerun an interrupted command to obtain its result.';

/** Use argv, never shell text, to classify common bounded project checks.
 * An explicit shorter deadline always wins, including for large test suites. */
export function processTimeout(op:{executable:string;args:string[];timeoutMs?:number}):number {
    if (op.timeoutMs !== undefined) return op.timeoutMs;
    const bin = op.executable.split(/[\\/]/u).at(-1)!.toLowerCase().replace(/\.(?:cmd|exe)$/u,'');
    const [first,second] = op.args;
    const script = first==='run' || first==='run-script' ? second : first;
    const suite = ['npm','pnpm','yarn','bun','deno','cargo','go','dotnet','make','gradle','gradlew','mvn'].includes(bin) &&
        /^(?:test|tests|build|check|verify|typecheck|lint)(?:$|:)/u.test(script ?? '') ||
        bin==='node' && op.args.includes('--test') ||
        /^python(?:3(?:\.\d+)?)?$/u.test(bin) && first==='-m' && (second==='pytest' || second==='unittest') ||
        ['pytest','jest','tsc'].includes(bin) || bin==='vitest' && first==='run';
    return suite && !op.args.some(arg=>/^--watch(?:$|=)/u.test(arg)) ? MAX_PROCESS_MS : 90_000;
}
