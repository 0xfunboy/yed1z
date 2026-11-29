import ts from 'typescript';
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import path from 'node:path';
import {builtinModules} from 'node:module';

export interface Dependency {from:string; to:string; specifier:string; line:number; runtime:boolean; external:boolean;}
export interface Violation {code:string; file:string; line?:number; message:string;}
export interface ArchitectureReport {files:number; runtimeEdges:number; typeEdges:number; largest:Array<{file:string;lines:number}>; cycles:string[][]; violations:Violation[];}
const sourceRoots = ['src', 'web', 'vscode/src'];
const sharedFacades = new Set(['src/intent.ts','src/account-routing-policy.ts','src/model-identity.ts','src/message-limits.ts']);
const nodeModules = new Set(builtinModules.flatMap(name=>[name,name.replace(/^node:/,''),'node:'+name.replace(/^node:/,'')]));
const posix = (file:string) => file.split(path.sep).join('/');

function filesUnder(root:string): string[] {
    if (!existsSync(root)) return [];
    return readdirSync(root,{withFileTypes:true}).flatMap(entry => {
        const file=path.join(root,entry.name);
        if (entry.isSymbolicLink()) return [];
        return entry.isDirectory() ? filesUnder(file) : /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [file] : [];
    });
}

/** Parse import/export syntax instead of matching commented code or type text. */
export function dependencies(root:string, filename:string): Dependency[] {
    const text=readFileSync(filename,'utf8');
    const source=ts.createSourceFile(filename,text,ts.ScriptTarget.Latest,true);
    const result:Dependency[]=[];
    function add(node:ts.Node, specifier:string, runtime:boolean) {
        const external=!specifier.startsWith('.');
        const to=external ? specifier : posix(path.relative(root,path.resolve(path.dirname(filename),specifier)));
        result.push({from:posix(path.relative(root,filename)),to,specifier,runtime,external,
            line:source.getLineAndCharacterOfPosition(node.getStart(source)).line+1});
    }
    function visit(node:ts.Node):void {
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
            const clause=node.importClause;
            const bindings=clause?.namedBindings;
            const onlyTypes=!!clause && (clause.isTypeOnly || (!clause.name && bindings && ts.isNamedImports(bindings)
                && bindings.elements.length>0 && bindings.elements.every(element=>element.isTypeOnly)));
            add(node,node.moduleSpecifier.text,!onlyTypes);
        } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
            const onlyTypes=node.isTypeOnly || (node.exportClause && ts.isNamedExports(node.exportClause)
                && node.exportClause.elements.length>0 && node.exportClause.elements.every(element=>element.isTypeOnly));
            add(node,node.moduleSpecifier.text,!onlyTypes);
        } else if (ts.isCallExpression(node) && (node.expression.kind===ts.SyntaxKind.ImportKeyword ||
            ts.isIdentifier(node.expression) && node.expression.text==='require') && node.arguments.length===1 && ts.isStringLiteral(node.arguments[0])) {
            add(node,node.arguments[0].text,true);
        } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
            add(node,node.argument.literal.text,false);
        } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)
            && node.moduleReference.expression && ts.isStringLiteral(node.moduleReference.expression)) {
            add(node,node.moduleReference.expression.text,!node.isTypeOnly);
        }
        ts.forEachChild(node,visit);
    }
    visit(source);
    return result;
}

export function dependencyCycles(files:string[], edges:Dependency[]):string[][] {
    const graph=new Map(files.map(file=>[file,[] as string[]]));
    for(const edge of edges) if(edge.runtime && !edge.external && graph.has(edge.to)) graph.get(edge.from)?.push(edge.to);
    let sequence=0;
    const indices=new Map<string,number>(),low=new Map<string,number>(),stack:string[]=[],active=new Set<string>(),cycles:string[][]=[];
    function visit(file:string) {
        indices.set(file,sequence);low.set(file,sequence++);stack.push(file);active.add(file);
        for(const next of graph.get(file) ?? []) {
            if(!indices.has(next)){visit(next);low.set(file,Math.min(low.get(file)!,low.get(next)!));}
            else if(active.has(next))low.set(file,Math.min(low.get(file)!,indices.get(next)!));
        }
        if(low.get(file)===indices.get(file)) {
            const component:string[]=[];let current:string;
            do {current=stack.pop()!;active.delete(current);component.push(current);} while(current!==file);
            if(component.length>1 || graph.get(file)?.includes(file))cycles.push(component.sort());
        }
    }
    for(const file of files)if(!indices.has(file))visit(file);
    return cycles.sort((a,b)=>a[0].localeCompare(b[0]));
}

export function analyzeArchitecture(root:string):ArchitectureReport {
    root=path.resolve(root);
    const absolute=sourceRoots.flatMap(directory=>filesUnder(path.join(root,directory))).sort();
    const files=absolute.map(file=>posix(path.relative(root,file)));
    const edges=absolute.flatMap(file=>dependencies(root,file));
    const violations:Violation[]=[];
    for(const edge of edges) {
        const fail=(code:string,message:string)=>violations.push({code,file:edge.from,line:edge.line,message});
        if (!edge.external && (!/\.(?:tsx?|json)$/.test(edge.to) || !existsSync(path.join(root,edge.to))))
            fail('UNRESOLVED_IMPORT','Local TypeScript dependency does not exist: '+edge.specifier);
        if (!edge.runtime) continue;
        const browser=edge.from.startsWith('web/'), shared=edge.from.startsWith('src/shared/');
        if ((browser || shared) && edge.external && (nodeModules.has(edge.specifier) || edge.specifier==='vscode'))
            fail('BROWSER_RUNTIME','Browser/shared code imports a host-only module: '+edge.specifier);
        if (browser && !edge.external && !edge.to.startsWith('web/') && !edge.to.startsWith('src/shared/') && !sharedFacades.has(edge.to))
            fail('BROWSER_BOUNDARY','Browser may import backend contracts only as types; runtime logic belongs in src/shared/: '+edge.to);
        if (shared && !edge.external && !edge.to.startsWith('src/shared/'))
            fail('SHARED_BOUNDARY','Shared pure code cannot depend on coordinator/UI runtime: '+edge.to);
        if(edge.from.startsWith('src/') && !edge.external && (edge.to.startsWith('web/') || edge.to.startsWith('vscode/')))
            fail('COORDINATOR_BOUNDARY','Coordinator cannot import a client runtime: '+edge.to);
        if((edge.from.startsWith('src/execution/') || edge.from.startsWith('src/adapters/')) &&
            (edge.to==='src/server.ts' || edge.to.startsWith('src/server/') || edge.to==='src/orchestrator.ts' || edge.to.startsWith('src/orchestration/')))
            fail('ADAPTER_BOUNDARY','Execution/provider adapters receive capabilities instead of importing coordinator entrypoints: '+edge.to);
    }
    const cycles=dependencyCycles(files,edges);
    for(const cycle of cycles)violations.push({code:'RUNTIME_CYCLE',file:cycle[0],message:'Runtime dependency cycle: '+cycle.join(' → ')});
    const largest=absolute.map(file=>({file:posix(path.relative(root,file)),lines:readFileSync(file,'utf8').split('\n').length-1})).sort((a,b)=>b.lines-a.lines).slice(0,12);
    return {files:files.length,runtimeEdges:edges.filter(edge=>edge.runtime).length,typeEdges:edges.filter(edge=>!edge.runtime).length,largest,cycles,violations};
}
