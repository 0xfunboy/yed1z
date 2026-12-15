/** Auto-follow bounded Git pages, including pages with no visible repositories.
 * Keep results clickable while a large tree is still being traversed. */
export async function collectRepositories<T extends {rootPath:string;entries:unknown[];nextCursor?:string;truncated:boolean}>(
    fetchPage:(cursor?:string)=>Promise<T>, current:()=>boolean, render:(value:T)=>void, unavailable:string
) {
    let found:T|undefined;
    const visited = new Set<string>();
    do {
        const page = await fetchPage(found?.nextCursor);
        if (!current()) return;
        if (found && found.rootPath !== page.rootPath || page.nextCursor && visited.has(page.nextCursor)) throw new Error(unavailable);
        if (!found) found = {...page,entries:[...page.entries]};
        else {
            found.entries.push(...page.entries);
            found.truncated ||= !!page.truncated;
            found.nextCursor = page.nextCursor;
        }
        if (page.nextCursor) visited.add(page.nextCursor);
        render(found);
    } while (found.nextCursor);
}
