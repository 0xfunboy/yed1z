import path from 'node:path';
import { AppError } from '../util.ts';
import { checkEditorMutation, type EditorProtection } from './editor-protection.ts';

function block(): never {
    throw new AppError(403, 'EDITOR_PROTECTED',
        'Il comando può eliminare dati protetti o ha una destinazione incerta.');
}

const removals = new Set([
    'rm','rmdir','unlink','rimraf','trash','srm','shred','del','erase','rd','remove-item','ri','clear-content','clc',
    'mv','move','move-item','mi','rename','rename-item','ren','rni','truncate'
]);
const shells = /^(?:sh|bash|dash|zsh|ksh|fish|cmd|powershell|pwsh|wsl)$/u;
const delegates = /^(?:sudo|doas|env|command|exec|nice|nohup|xargs|find|busybox|toybox|npx|npm|pnpm|yarn|corepack|bunx)$/u;
const interpreters = /^(?:python[\d.]*|py|node(?:js)?|bun|deno|perl|ruby|php|osascript)$/u;
const destructiveShell = new RegExp('(?:^|[\\s/\\\\;|&({])(?:'+[...removals,'git-rm'].join('|')+')(?:\\.exe)?(?=$|[\\s;|&)])','iu');
const destructiveOperations = [
    /\b(?:rmtree|removedirs|unlink(?:sync)?|rmdir(?:sync)?|rm(?:sync)?|(?:os|shutil)\.remove|remove_all|remove_dir_all|remove_file)\s*\(/iu,
    /\b(?:(?:directory|file)(?:\]?::|\.)delete|deletefile|deletefolder|removeitematpath|trashitematurl)\s*\(/iu,
    /(?:^|[\s/\\;|&({])(?:mkfs(?:\.\w+)?|mkswap|wipefs|blkdiscard|diskpart|fdisk|sfdisk|parted|zpool\s+destroy)(?:\.exe)?(?=$|[\s;|&])/iu,
    /\bdiskutil\s+(?:erase\w*|partition\w*|zero\w*|secureerase|apfs\s+delete\w*)\b/iu,
    /\b(?:format(?:\.com)?\s+(?:\/\w+\s+)*[a-z]:|format-volume|clear-disk|remove-partition|initialize-disk|reset-physicaldisk|cipher\s+\/w)/iu,
    /(?:^|\s)-delete\b|\b(?:rsync\b[^;|&\n]*--delete|robocopy\b[^;|&\n]*\/(?:mir|purge|move?)\b|dd\b[^;|&\n]*\bof=)/iu,
    /\b(?:invoke-expression|iex|frombase64string)\b/iu,
    /\b(?:pwsh|powershell)(?:\.exe)?\b[^;|&\n]*\s[-/](?:e|ec|en|enc|enco|encod|encode|encoded\w*)(?=[:\s]|$)/iu
];

const nameOf = (file:string) => path.win32.basename(file).toLowerCase().replace(/\.(?:exe|com|bat|cmd)$/u,'');

// Accept only literal operands. In particular do not guess the value of user
// variables, expand wildcards, or treat a drive-relative Windows path as absolute.
async function target(policy:EditorProtection, cwd:string, root:string, value:string) {
    const windows = policy.platform==='win32';
    const paths = windows ? path.win32 : path.posix;
    if (!value || /[\x00-\x1f$%`*?[\]{}~!^]/u.test(value) || /(?:^|[\\/])\.\.(?:$|[\\/])/u.test(value) ||
        (windows ? /^(?:[\\/]|[a-z]:(?![\\/]))/iu.test(value) : value.includes('\\'))) block();
    const absolute = paths.resolve(cwd,value);
    const relative = paths.relative(root,absolute);
    if (!relative || relative==='..' || relative.startsWith('..'+paths.sep) || paths.isAbsolute(relative)) block();
    await checkEditorMutation(policy,absolute);
}

function destructive(command:string) {
    if (destructiveOperations.some(pattern=>pattern.test(command))) return true;
    if (!/(?:^|[\s/\\;|&])git(?:\.exe)?\s/iu.test(command)) return false;
    return /\breset\s+[^;|&\n]*--(?:hard|merge|keep)\b|\b(?:clean|restore|rm|read-tree)\b|\bstash\s+(?:drop|clear)\b/iu.test(command) ||
        /\b(?:checkout|switch)\s+[^;|&\n]*(?:--force\b|-f\b|--discard-changes\b|--\s|\.(?=\s|$))/iu.test(command);
}

// Only a single literal invocation is eligible for targeted cleanup. Pipelines,
// compound scripts and commands changing the current directory are ambiguous.
function literalRemoval(script:string):string[] {
    if (/[;&|(),<>$%`*!^?[\]{}~\r\n]/u.test(script)) block();
    const text=script.trim();
    const token=/(?:'([^']*)'|"([^"]*)"|([^\s'"]+))(?:\s+|$)/uy;
    const words:string[]=[];
    while (token.lastIndex<text.length) {
        const match=token.exec(text);
        if (!match || words.length>100) block();
        words.push(match[1]??match[2]??match[3]);
    }
    if (!removals.has(nameOf(words.shift()??''))) block();
    return words;
}

function operands(args:readonly string[], cmd:boolean):string[] {
    const files:string[]=[];
    let options=true;
    for (const arg of args) {
        if (options && arg==='--') { options=false; continue; }
        if (options && /^(?:-[rfidv]+|--(?:force|recursive|verbose|dir)|-(?:recurse|force|path|literalpath))$/iu.test(arg)) continue;
        if (cmd && /^\/[sqfp]+$/iu.test(arg)) continue;
        if (options && arg.startsWith('-')) block();
        files.push(arg);
    }
    if (!files.length) block();
    return files;
}

/** Defense in depth for recognizable destructive operations. Arbitrary host
 * programs can have side effects which cannot be inferred from argv. This
 * check is independent of the decision to allow a native process at all. */
export async function checkEditorCommand(policy:EditorProtection, executable:string, args:readonly string[], cwd:string, root:string):Promise<void> {
    const program = nameOf(executable);
    let remaining=100;
    const check = (value:string) => {
        if (--remaining<0) block();
        return target(policy,cwd,root,value);
    };
    if (program==='git' && args[0] && !args[0].startsWith('-')) {
        // Only accept dry-run as an option, never as the value of -e or after --.
        if (args[0]==='clean' && /^(?:-[dfixn]*n[dfixn]*|--dry-run)$/u.test(args[1]??'')) return;
        // A message like "clean build" in a commit or a log query is ordinary data.
        if (/^(?:commit|log|status|diff|show|grep|ls-files)$/u.test(args[0])) return;
    }
    if (program==='format' || program==='git-rm' || destructive(program+' '+args.join(' '))) block();

    if (removals.has(program)) {
        // argv preserves spaces in file names. Do not tokenize it as shell code.
        for (const operand of operands(args,false)) await check(operand);
        return;
    }
    if (program==='cp' || program==='copy') {
        if (args.some(arg=>/^-[a-z]*t|^--target-directory/iu.test(arg))) block();
        await check(args.at(-1)??'');
        return;
    }
    if (program==='tee') {
        for (const file of args) if (!file.startsWith('-')) await check(file);
        return;
    }

    const shell = shells.test(program);
    if (!shell && !delegates.test(program) && !interpreters.test(program)) return;
    const scriptFlag = args.findIndex(arg=>/^[-/](?:[a-z]*c|command|k)$/iu.test(arg));
    const script = (shell && scriptFlag>=0 ? args.slice(scriptFlag+1) : args).join(' ');
    // Check both the original and common shell representations of command names.
    // Always use the actual operands when verifying filesystem destinations.
    const normalized = script.replace(/['"]\s*\+\s*['"]/gu,'').replace(/\\\r?\n/gu,'').replace(/['"`^]/gu,'').replace(/\\(?=[a-z])/giu,'');
    if (destructive(normalized)) block();
    if (destructiveShell.test(script) || destructiveShell.test(normalized)) {
        if (!shell) block();
        for (const operand of operands(literalRemoval(script),program==='cmd')) await check(operand);
    }
    // Inline scripts can also overwrite a file directly. Check literal file API
    // arguments and simple redirections without interpreting the program.
    const fileWrites=/\b(?:writeFile(?:Sync)?|appendFile(?:Sync)?|createWriteStream|writeAllText|writeAllBytes)\s*\(\s*(['"])([^'"]+)\1/giu;
    for (const m of script.matchAll(fileWrites)) await check(m[2]);
    if (shell) {
        const writes=/(?:\b(?:Set-Content|Add-Content|Out-File|sc|ac)\s+(?:-(?:LiteralPath|Path|FilePath)\s+)?|(?<![=>])>>?\s*)('[^']*'|"[^"]*"|[^\s;|]+)/giu;
        for (const m of script.matchAll(writes)) {
            const value=m[1].replace(/^['"]|['"]$/gu,'');
            if (value.startsWith('-')) block();
            if (!/^(?:\/dev\/null|nul|\$null|&[012])$/iu.test(value)) await check(value);
        }
    }
}
