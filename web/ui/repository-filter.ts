import { prepareSelectLabel } from './select.ts';

type Translate = (it: string, en: string) => string;
type Family = {name:string; parent:string; modules:Map<string,string>};
const roles = ['app','inference','operations'];
const historical = /^(?:archive|history|legacy|releases\/deliveries)(?:\/|$)/u;

/** Use only the entries in one authorized scan. Module names are display hints.
 * Preserve the exact entry object, id and path for selection and authorization. */
function discover(paths:string[]) {
    const families = new Map<string,Family>();
    for (const path of paths) {
        const boundary = path.lastIndexOf('/') + 1;
        const match = /^([\p{L}\p{N}][\p{L}\p{N} ._-]{0,80})_(app|inference|operations)$/u.exec(path.slice(boundary));
        if (!match) continue;
        const [,name,role] = match;
        const parent = path.slice(0,boundary);
        const key = parent + name;
        const family = families.get(key) ?? {name,parent,modules:new Map<string,string>()};
        family.modules.set(role,path);
        families.set(key,family);
    }
    return [...families].filter(([,family])=>family.modules.size>=2);
}

function section(path:string, family:Family, rootName?:string) {
    for (const [role,root] of family.modules) {
        if (path===root) return role;
        if (path.startsWith(root+'/'))
            return historical.test(path.slice(root.length+1)) ? 'history' : role;
    }
    // Only the matching project folder owns sibling builds. A module's own
    // development directory can contain active sources, as can the older layout.
    const folder = (prefix:string) => prefix ? prefix.split('/').at(-2) : rootName;
    const direct = folder(family.parent)===family.name;
    const project = direct ? family.parent : family.parent.replace(/(^|\/)development\/$/u,'$1');
    if (folder(project)===family.name && path.startsWith(project)) {
        const child=path.slice(project.length);
        if (historical.test(child) || /^releases?(?:\/|$)/u.test(child)
            || (direct && /^development(?:\/|$)/u.test(child))) return 'history';
    }
    return undefined;
}

export function repositoryFilter(toolbar:HTMLElement, tree:HTMLElement, t:Translate, render:()=>void) {
    const doc = toolbar.ownerDocument;
    const picker = doc.createElement('select');
    picker.className = 'wb-repository-project';
    picker.setAttribute('aria-label',t('Filtra per progetto','Filter by project'));
    let showHistory = false;
    picker.addEventListener('change',()=>{ showHistory=false; tree.scrollTop=0; render(); });
    const labels = new Map([
        ['app',t('Prodotto','Product')],['inference',t('Inferenza','Inference')],
        ['operations',t('Operazioni','Operations')],['history',t('Archivio','History')]
    ]);
    function reset() {
        picker.replaceChildren();
        picker.remove();
        showHistory=false;
    }
    function rows<T>(entries:T[], pathOf:(entry:T)=>string, query:string, rootName?:string) {
        const paths=entries.map(pathOf);
        const projects=discover(paths);
        const previous=picker.value;
        if (!projects.length) reset();
        else if (picker.options.length!==projects.length+1 || projects.some(([key],i)=>picker.options[i+1]?.value!==key)) {
            const names=new Set<string>(), repeated=new Set<string>();
            for (const [,f] of projects) {
                if (names.has(f.name)) repeated.add(f.name);
                names.add(f.name);
            }
            picker.replaceChildren();
            const add=(value:string,text:string)=>{
                const option=doc.createElement('option');
                option.value=value; option.textContent=text; picker.append(option);
            };
            add('',t('Tutti i repository','All repositories'));
            for (const [key,f] of projects) add(key,repeated.has(f.name) ? f.name+' · '+(f.parent || '.') : f.name);
            if (projects.some(([key])=>key===previous)) picker.value=previous;
            prepareSelectLabel(picker);
            toolbar.append(picker);
        }
        const family=projects.find(([key])=>key===picker.value)?.[1];
        const rows:{entry:T; parent:HTMLElement}[]=[];
        const groups=new Map<string,T[]>();
        for (const [i,entry] of entries.entries()) {
            const path=paths[i];
            if (query && !path.toLocaleLowerCase().includes(query)) continue;
            if (!family) { rows.push({entry,parent:tree}); continue; }
            const group=section(path,family,rootName);
            if (!group) continue;
            if (!groups.has(group)) groups.set(group,[]);
            groups.get(group)!.push(entry);
        }
        if (!family) return rows;
        for (const role of [...roles,'history']) {
            const items=groups.get(role);
            if (!items) continue;
            const history=role==='history';
            const group=doc.createElement(history?'details':'section');
            group.className='wb-repository-group';
            const title=doc.createElement(history?'summary':'h4');
            title.textContent=labels.get(role)!+' · '+items.length;
            group.append(title);
            if (history) {
                const details=group as HTMLDetailsElement;
                details.open=showHistory || !!query;
                details.addEventListener('toggle',()=>{ if (details.isConnected && !query) showHistory=details.open; });
            }
            tree.append(group);
            const main=family.modules.get(role);
            if (main) items.sort((a,b)=>Number(pathOf(b)===main)-Number(pathOf(a)===main));
            for (const entry of items) rows.push({entry,parent:group});
        }
        return rows;
    }
    return {rows,reset};
}
