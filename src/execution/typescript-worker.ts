import ts from 'typescript';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { sha256 } from './workspace.ts';

export interface CodeQuery { file:string; mode:'definition'|'references'|'diagnostics'|'symbols'; line?:number; column?:number; }
export interface SourceSnapshot { path:string; text:string; sha256:string; }
interface WorkerInput { query:CodeQuery; sources:SourceSnapshot[]; standardLibrary:string; }

function analyze({query,sources,standardLibrary}:WorkerInput) {
    const library='/standard/es5.d.ts',root='/workspace/',file=root+query.file;
    const contents=new Map(sources.map(s=>[root+s.path,s.text]));
    contents.set(library,standardLibrary);
    const options:ts.CompilerOptions={strict:true,allowJs:true,checkJs:true,jsx:ts.JsxEmit.Preserve,
        noLib:true,noEmit:true,types:[],module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler};
    const host:ts.LanguageServiceHost={
        getCompilationSettings:()=>options, getScriptFileNames:()=>[...contents.keys()], getScriptVersion:()=>'1',
        getScriptSnapshot:f=>contents.has(f)?ts.ScriptSnapshot.fromString(contents.get(f)!):undefined,
        getCurrentDirectory:()=>root, getDefaultLibFileName:()=>library, fileExists:f=>contents.has(f),
        readFile:f=>contents.get(f),readDirectory:()=>[],useCaseSensitiveFileNames:()=>true,
        directoryExists:d=>[...contents.keys()].some(f=>f.startsWith(d.replace(/\/$/u,'')+'/')),
        resolveModuleNames:(names,from)=>names.map(name=>{
            if(!name.startsWith('.') || !path.posix.resolve(path.posix.dirname(from),name).startsWith(root))return undefined;
            return ts.resolveModuleName(name,from,options,host).resolvedModule;
        })
    };
    const service=ts.createLanguageService(host);
    try {
        const program=service.getProgram(),entry=program?.getSourceFile(file);
        if(!entry)throw new Error('Source unavailable in the supplied snapshot.');
        const location=(filename:string,start:number,length:number)=>{
            const source=program?.getSourceFile(filename);
            if(!source||!filename.startsWith(root))return [];
            const pos=source.getLineAndCharacterOfPosition(start);
            return [{path:filename.slice(root.length),line:pos.line+1,column:pos.character+1,length}];
        };
        let values:unknown[]=[];
        if(query.mode==='definition'||query.mode==='references') {
            const starts=entry.getLineStarts(),line=query.line!,column=query.column!;
            if(line<1 || line>starts.length || column<1 || column>entry.getLineEndOfPosition(starts[line-1])-starts[line-1]+1)throw new Error('Position outside the selected source.');
            const position=starts[line-1]+column-1;
            const records=query.mode==='definition'?service.getDefinitionAtPosition(file,position):service.getReferencesAtPosition(file,position);
            values=(records??[]).flatMap(d=>location(d.fileName,d.textSpan.start,d.textSpan.length));
        } else if(query.mode==='symbols'){
            const visit=(node:ts.NavigationTree):void=>{
                if(node.kind!==ts.ScriptElementKind.scriptElement && node.spans[0])values.push({name:node.text.slice(0,200),kind:node.kind,...location(file,node.spans[0].start,node.spans[0].length)[0]});
                node.childItems?.forEach(visit);
            };
            visit(service.getNavigationTree(file));
        } else {
            values=[...service.getSyntacticDiagnostics(file),...service.getSemanticDiagnostics(file)].map(d=>({
                ...location(file,d.start??0,d.length??0)[0],code:d.code,category:ts.DiagnosticCategory[d.category],
                message:ts.flattenDiagnosticMessageText(d.messageText,' ').slice(0,600)
            }));
        }
        const input=sources.map(s=>({path:s.path,sha256:s.sha256}));
        return {languageService:'TypeScript '+ts.version,query,revision:sha256(JSON.stringify(input)),sources:input,
            scope:'Supplied TS/JS files and ES5 declarations. Relative imports within this snapshot only.',matches:values.slice(0,60),omitted:Math.max(0,values.length-60)};
    } finally {service.dispose();}
}

try {parentPort!.postMessage({ok:true,data:analyze(workerData as WorkerInput)});}
catch(error){parentPort!.postMessage({ok:false,message:error instanceof Error?error.message:'Language service failed.'});}
