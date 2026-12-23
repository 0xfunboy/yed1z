import { visibleToolText } from '../../src/shared/turn-trace.ts';

// Present and infinitive in Italian, base form in English. The caller adds
// proposal, approval, timeout and failure wording from the actual step state.
export type Goal = [present: string, infinitive: string, english: string];

// The terminal displays JSON-quoted argv. Read only simple words from that
// display and, for -c, its script. Never evaluate substitutions or infer
// anything from stdout. Stop at unrecognised syntax and incomplete quotes.
function words(text: string, argv = false): string[][] {
    const rows: string[][] = [[]];
    const token = /[ \t\r]+|[;&|\n]+|"(?:[^"\\]|\\.)*"|'[^']*'|[^ \t\r\n;&|<>"'`]+/y;
    let match;
    while ((match = token.exec(text))) {
        const part = match[0];
        if (/^[ \r\t]/.test(part)) continue;
        if (/^[;&|\n]/.test(part)) {
            if (argv) break;
            if (rows.at(-1)!.length) rows.push([]);
            continue;
        }
        if (part.startsWith('#') || part.includes('$(')) break;
        let value = part;
        if (part.startsWith('"') && argv) {
            try { value = JSON.parse(part); }
            catch { value = part.slice(1,-1); } // Older Windows paths.
        } else if (/^["']/.test(part)) value = part.slice(1,-1);
        rows.at(-1)!.push(value);
    }
    return rows.filter(row=>row.length);
}

const basename = (value:string) => value.split(/[\\/]/).filter(Boolean).at(-1) ?? '';
const program = (value:string) => basename(value).replace(/\.exe$/i,'').toLowerCase();
const shells = new Set(['bash','zsh','sh','dash','ksh','pwsh','powershell','cmd']);

// Select only short names, simple code symbols and paths. In particular,
// never repeat arbitrary argument tails, inline code, URLs or credentials.
function subject(value?:string) {
    if (!value || value.length>96 || value.startsWith('-') || /[\p{Cc}\p{Cf}]/u.test(value) ||
        /(?:password|passwd|private|secret|bearer|auth(?:orization)?|token|cookie|credential|api[_-]?key|redacted|[a-z\d]{28,})/i.test(value) ||
        !/^[\p{L}\p{N}_. *?()^|+\\-]+$/u.test(value) || visibleToolText(value)!==value) return '';
    return value;
}
function fileName(value?:string) {
    if (!value || /[:@$`=]/.test(value.replace(/^[a-z]:[\\/]/i,''))) return '';
    return subject(basename(value));
}

function simpleGoal(argv:string[]): Goal | undefined {
    const name=basename(argv[0]);
    const bin=program(name);
    const args=argv.slice(1);
    const [first,second]=args;
    const operands=args.filter(arg=>!arg.startsWith('-'));
    const target=fileName(operands.at(-1));
    if (bin==='git') {
        const verb=first==='-C'? args[2] : first;
        if (verb==='status') return ['Controllo lo stato del repository con git status','controllare lo stato del repository con git status','check the working tree with git status'];
        if (verb==='diff') return ['Confronto le modifiche con git diff','confrontare le modifiche con git diff','inspect changes with git diff'];
        if (/^(?:log|show|branch|fetch|pull|push|add|restore|switch|checkout|commit|rev-parse|ls-files)$/.test(verb)) return run('git '+verb);
    }
    if (['npm','pnpm','yarn','bun','cargo','go','dotnet','make','deno'].includes(bin)) {
        const script=first==='run'||first==='run-script'? second : first;
        if (script && /^[\w.-]+(?::[\w.-]+)*$/.test(script) && subject(script.replaceAll(':','-'))) {
            const cmd=bin+' '+(script===first?'':first+' ')+script;
            if (/^(?:test|tests)(?:$|:)/.test(script)) return tests(cmd);
            if (/^build(?:$|:)/.test(script)) return ['Avvio la build del progetto con '+cmd,'avviare la build del progetto con '+cmd,'build the project with '+cmd];
            return run(cmd);
        }
    }
    if (bin==='node' && args.includes('--test') || ['pytest','jest','vitest'].includes(bin) ||
        /^python[\d.]*$/.test(bin) && first==='-m' && (second==='pytest'||second==='unittest')) {
        const file=operands.find(arg=>/\.(?:[cm]?[jt]sx?|py)$/.test(arg) && /(?:test|spec)/i.test(basename(arg)));
        return tests(bin==='node'?'node --test':first==='-m'?bin+' -m '+second:bin,fileName(file));
    }
    if (['grep','egrep','fgrep','rg','select-string'].includes(bin)) {
        // A glob or context length is an option value, not the search term.
        const values=args.filter((arg,i)=>!arg.startsWith('-') &&
            !/^(?:-[ABCgmt]|--(?:glob|type|include|exclude|max-count|context))$/.test(args[i-1]) &&
            !/^-(?:literal)?path$/i.test(args[i-1]));
        const pattern=subject(values[0]);
        const selector=args.findIndex(a=>/^-(?:literal)?path$/i.test(a));
        const path=selector>=0 ? fileName(args[selector+1]) :
            values.length>1 ? fileName(values.at(-1)) : '';
        const it=(pattern?'«'+pattern+'»':'le corrispondenze')+(path && path!=='.'?' in «'+path+'»':'')+' con '+name;
        const en=(pattern?'for “'+pattern+'”':'the text')+(path && path!=='.'?' in “'+path+'”':'')+' with '+name;
        return ['Cerco '+it,'cercare '+it,'search '+en];
    }
    if (bin==='sed' && first==='-n') {
        const range=/^(\d+)(?:,(\d+))?p$/.exec(second);
        if (range) {
            const span=range[2]?range[1]+'–'+range[2]:range[1];
            const it=(range[2]?'le righe ':'la riga ')+span+(args.length>2 && target?' di «'+target+'»':'')+' con sed';
            const en=(range[2]?'lines ':'line ')+span+(args.length>2 && target?' of “'+target+'”':'')+' with sed';
            return ['Leggo '+it,'leggere '+it,'read '+en];
        }
    }
    if (['cd','pushd','set-location'].includes(bin) && target) return run(name+' '+target);
    if (bin==='pwd'||bin==='get-location') return ['Verifico la cartella corrente con '+bin,'verificare la cartella corrente con '+bin,'check the current folder with '+bin];
    if (['ls','dir','get-childitem','cat','get-content','head','tail','find','wc','stat'].includes(bin)) {
        const flags=bin==='ls' && /^-[aAlhtrSdF1]+$/.test(first) ? ' '+first : '';
        return run(name+flags+(target?' '+target:''));
    }
    if (bin==='systemctl'||bin==='journalctl') {
        const verb=bin==='systemctl' && /^(?:status|show|is-active|is-enabled|start|stop|restart|reload|list-units)$/.test(operands[0])?' '+operands[0]:'';
        return run(bin+(args.includes('--user')?' --user':'')+verb+(target.endsWith('.service')?' '+target:''));
    }
    if (shells.has(bin) || /^(?:node|python[.\d]*|ruby|perl|php|tsx|deno)$/.test(bin)) {
        const script=first?.toLowerCase()==='-file'?second:first;
        const file=fileName(script);
        if (file && /\.(?:sh|zsh|bash|ps1|bat|cmd|[cm]?[jt]s|py|rb|php|pl)$/i.test(file)) return run(bin+' '+file);
    }
    if (subject(bin) && /^[a-z][a-z0-9._-]*$/i.test(bin)) {
        if (first==='--version'||first==='-v') return run(name+' '+first);
        if (shells.has(bin) && first && !first.startsWith('-') && fileName(first)) return run(name+' '+fileName(first));
        return run(name);
    }
}

function tests(cmd:string,file?:string):Goal {
    const it=(file?'i test di «'+file+'»':'i test del progetto')+' con '+cmd;
    const en=(file?'the tests in “'+file+'”':'the project tests')+' with '+cmd;
    return ['Avvio '+it,'avviare '+it,'run '+en];
}
function run(cmd:string):Goal {
    return ['Eseguo «'+cmd+'»','eseguire «'+cmd+'»','run “'+cmd+'”'];
}

export function commandGoal(command:string):Goal|undefined {
    const [argv]=words(visibleToolText(command.slice(0,2049)).trim(),true);
    if (!argv) return;
    const shell=program(argv[0]);
    if (shells.has(shell)) {
        const power=shell==='powershell' || shell==='pwsh';
        const index=argv.findIndex(arg=>power ? /^-(?:command|c)$/i.test(arg) :
            shell==='cmd' ? /^\/c$/i.test(arg) : /^-[a-zA-Z]{0,8}c[a-zA-Z]{0,8}$/.test(arg));
        if (index>0) {
            // Extra argv after bash -c are positional parameters, not script.
            const script=power || shell==='cmd' ? argv.slice(index+1).join(' ') : argv[index+1];
            const rows=words(script ?? '');
            const wrapper=shell+' '+(subject(argv[index].slice(1)) ? argv[index] : '-c');
            for (const row of rows) {
                if (/^(?:cd|pushd|set-location|set|export)$/i.test(row[0]) && row!==rows.at(-1)) continue;
                if (power && /^(?:\[console\]::OutputEncoding|\$\w+Preference)/i.test(row[0])) continue;
                if (row[0]==='env') row.shift();
                while (row.length && /^[a-z_]\w*=/i.test(row[0])) row.shift();
                if (row.length) return simpleGoal(row) ?? run(wrapper);
            }
            return run(wrapper);
        }
    }
    return simpleGoal(argv);
}
