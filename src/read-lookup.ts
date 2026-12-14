const directoryTools = new Set(['list_files', 'find_files', 'search_files']);

function object(value:unknown):value is Record<string,unknown> {
    return !!value && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value));
}

/** Some providers use the read_file path key for a lookup. Preserve the
 * selector byte-for-byte, leave conflicts and extra keys for strict validation,
 * and never infer a destination for writes or commands. */
export function lookupArguments(tool:string, input:unknown):unknown {
    if (!directoryTools.has(tool) || !object(input)) return input;
    if (Object.hasOwn(input,'path')) {
        if (Object.hasOwn(input,'directory') || typeof input.path !== 'string' || !input.path) return input;
        const {path,...rest}=input;
        return {...rest,directory:path};
    }
    return input.directory === '' ? {...input,directory:'.'} : input;
}

/** Structured CLI transports check the whole wire envelope before it can
 * reach the action kernel. The same canonical schema still checks every key. */
export function lookupEnvelope(input:unknown):unknown {
    if (!object(input) || !object(input.response) || typeof input.response.tool !== 'string') return input;
    const args=lookupArguments(input.response.tool,input.response.arguments);
    return args===input.response.arguments ? input : {...input,response:{...input.response,arguments:args}};
}

/** A rejected selector is never silently replaced by a wider search. These
 * checks supplement, and do not replace, path and grant checks on the host. */
export function lookupPathError(tool:string, args:Record<string,unknown>):string|undefined {
    const directory=directoryTools.has(tool);
    if (!directory && tool!=='read_file' && tool!=='query_typescript') return;
    const paths=directory ? [args.directory] : [args.path,...(tool==='query_typescript' && Array.isArray(args.files) ? args.files : [])];
    if (paths.some(value=>typeof value==='string' && value.split(/[\\/]/u).includes('..')))
        return 'Percorso non valido. La cartella della chat è "." a ogni chiamata. Usa un percorso relativo interno senza "..".' +
            (directory ? ' Per cercare nella cartella della chat usa directory=".".' : '');
    if (paths.some(value=>typeof value==='string' && (value.includes('\0') || !value || !directory && value==='.')))
        return 'Percorso non valido. Indica un percorso relativo interno alla cartella della chat.';
    if (tool==='read_file' && typeof args.startLine==='number' && typeof args.endLine==='number' && args.startLine>args.endLine)
        return 'Intervallo non valido. La riga endLine deve essere maggiore o uguale a startLine.';
}
