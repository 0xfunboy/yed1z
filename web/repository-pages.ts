import type { DesktopRepositories, WorkbenchScan, WorkbenchServer } from '../src/workbench-types.ts';
import type { ClientApi } from './api.ts';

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

/** The pager belongs to the authorized root. A sidebar can subscribe mid-scan
 * without starting over or consuming the same opaque cursor twice. */
export class RepositoryPages<T extends WorkbenchScan | DesktopRepositories> {
    readonly done: Promise<void>;
    private latest?: T;
    private publish?: (page:T)=>void;
    lastProgress = Date.now();
    finished = false;

    constructor(fetchPage:(cursor?:string)=>Promise<T>, current:()=>boolean, changed:string) {
        this.done=collectRepositories(fetchPage,current,page=>{
            this.lastProgress=Date.now();
            this.latest=page;
            this.publish?.(page);
        },changed).finally(()=>{
            this.finished=true;
            this.publish=undefined;
        });
    }

    display(publish:(page:T)=>void) {
        if (!this.finished) this.publish=publish;
        if (this.latest) publish(this.latest);
    }
}

export class RepositoryScan extends RepositoryPages<WorkbenchScan> {
    private readonly server:WorkbenchServer;
    private readonly root:string|undefined;

    constructor(api:ClientApi, server:WorkbenchServer, root:string|undefined,
        current:()=>boolean, changed:string) {
        const endpoint = `/api/workbench/servers/${encodeURIComponent(server.id)}/repositories`;
        super(cursor=>{
            const params=new URLSearchParams();
            if (root && root !== server.rootPath) params.set('root',root);
            if (cursor) params.set('cursor',cursor);
            return api.request<WorkbenchScan>('GET',endpoint+(params.size?'?'+params:''));
        },current,changed);
        this.server=server;
        this.root=root;
    }

    matches(host:WorkbenchServer, root:string|undefined) {
        return host.id===this.server.id && host.targetId===this.server.targetId &&
            host.version===this.server.version && host.rootPath===this.server.rootPath && root===this.root;
    }
}
