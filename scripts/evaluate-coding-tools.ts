/** Offline comparison of returning exact token-estimated tool payloads on one TS fixture.
 * The language service sees only the files explicitly supplied in memory. */
import assert from 'node:assert/strict';
import path from 'node:path';
import ts from 'typescript';
import { applyTextEdits } from '../src/execution/patch.ts';
import { sha256 } from '../src/execution/workspace.ts';
import { estimateTokens } from '../src/context.ts';

const library='/project/core.ts',consumer='/project/use.ts';
const source=Array.from({length:100},(_,i)=>'// supporting source line '+i).join('\n')+'\nexport function cost(n: number) { return n * 3; }\n';
const example="import { cost } from './core';\nexport const total: string = cost(5);\n";
const files=new Map([[library,source],[consumer,example]]);
const options:ts.CompilerOptions={strict:true,noLib:true,noEmit:true,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ESNext};
const service=ts.createLanguageService({
    getCompilationSettings:()=>options,
    getScriptFileNames:()=>[...files.keys()],
    getScriptVersion:f=>sha256(files.get(f)??''),
    getScriptSnapshot:f=>files.has(f)?ts.ScriptSnapshot.fromString(files.get(f)!):undefined,
    getCurrentDirectory:()=>'/project',
    getDefaultLibFileName:()=>'/project/lib.d.ts',
    fileExists:f=>files.has(f),
    readFile:f=>files.get(f),
    readDirectory:()=>[],
    resolveModuleNames:(names,from)=>names.map(name=>{
        const resolved=path.posix.join(path.posix.dirname(from),name+'.ts');
        return files.has(resolved)?{resolvedFileName:resolved,extension:ts.Extension.Ts}:undefined;
    })
});
try {
    const symbolAt=example.lastIndexOf('cost');
    const definitions=service.getDefinitionAtPosition(consumer,symbolAt)?.map(d=>({file:d.fileName,start:d.textSpan.start,length:d.textSpan.length}))??[];
    const references=service.findReferences(consumer,symbolAt)?.flatMap(d=>d.references.map(r=>({file:r.fileName,start:r.textSpan.start})))??[];
    const diagnostics=service.getSemanticDiagnostics(consumer).map(d=>({code:d.code,start:d.start,message:ts.flattenDiagnosticMessageText(d.messageText,' ')}));
    assert.equal(definitions[0]?.file,library);
    assert.ok(references.some(r=>r.file===consumer && r.start===symbolAt) && references.some(r=>r.file===library));
    assert.ok(diagnostics.some(d=>d.code===2322));
    const edits=[{before:'total: string',after:'total: number'}];
    const patched=applyTextEdits(Buffer.from(example),sha256(example),edits);
    files.set(consumer,patched);
    assert.deepEqual(service.getSemanticDiagnostics(consumer),[]);
    const payloadTokens=(value:unknown)=>estimateTokens(JSON.stringify(value));
    console.log(JSON.stringify({
        nodeVersion:process.version,typescript:ts.version,fixtures:1,modelCalls:0,revision:sha256(example),
        files:files.size,checks:['definition in core.ts','references in both files','TS2322 found','exact patch fixes TS2322'],
        estimatedInputTokens:{
            fullSources:payloadTokens([source,example]),
            selectedSemanticResults:payloadTokens({definitions,references,diagnostics}),
            patchForConsumer:payloadTokens({path:'use.ts',expectedSha256:sha256(example),edits}),
            rewriteConsumer:payloadTokens({path:'use.ts',expectedSha256:sha256(example),content:patched})
        }
    },null,2));
} finally { service.dispose(); }
