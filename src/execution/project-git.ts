import { workbenchProtectedPath } from './workbench-protection.ts';

export function relativeProjectFolder(value:string):boolean {
    if (!value || value.length > 4096 || workbenchProtectedPath(value)) return false;
    return value.replace(/[\\/]$/u,'').split(/[\\/]/u).every(part => part === '.' || (
        /^[\p{L}\p{N}_.@][\p{L}\p{N}_.@+ -]*$/u.test(part) && !/[. ]$/u.test(part)));
}

/** Recognize transparent Git options before the verb without rewriting argv.
 * Only relative directory changes can participate in a workspace grant. */
export function projectGit(args: readonly string[]) {
    let index = 0;
    const folders: string[] = [];
    while (index < args.length) {
        const option = args[index]!;
        if (option === '--no-pager' || option === '--no-optional-locks' || option === '--literal-pathspecs') {
            index++;
            continue;
        }
        if (option !== '-C') break;
        const folder = args[index+1];
        if (!folder || !relativeProjectFolder(folder)) return;
        folders.push(folder);
        index += 2;
    }
    const verb = args[index];
    if (!verb || verb.startsWith('-')) return;
    return {verb, tail:args.slice(index+1), directory:folders.join('/')};
}
