import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {analyzeArchitecture} from '../scripts/architecture/analyze.ts';

function tree(t:test.TestContext, files:Record<string,string>) {
    const root=mkdtempSync(path.join(tmpdir(),'yed1z-architecture-'));
    t.after(()=>rmSync(root,{recursive:true,force:true}));
    for(const [file,source] of Object.entries(files)) {
        const target=path.join(root,file);mkdirSync(path.dirname(target),{recursive:true});writeFileSync(target,source);
    }
    return root;
}

test('architecture allows type-only coordinator contracts and pure shared runtime',t=>{
    const root=tree(t,{'src/contracts.ts':'export interface User {id:string}',
        'src/shared/format.ts':'export const label = (value:string) => value;',
        'web/app.ts':"import type {User} from '../src/contracts.ts'; import {label} from '../src/shared/format.ts';"});
    assert.deepEqual(analyzeArchitecture(root).violations,[]);
});

test('architecture rejects browser imports of coordinator runtime and node builtins',t=>{
    const root=tree(t,{'src/store.ts':'export class Store {}',
        'web/app.ts':"import {Store} from '../src/store.ts'; const fs = await import('node:fs');"});
    assert.deepEqual(analyzeArchitecture(root).violations.map(v=>v.code),['BROWSER_BOUNDARY','BROWSER_RUNTIME']);
});

test('architecture catches transitive host access through a claimed shared helper',t=>{
    const root=tree(t,{'src/shared/format.ts':"import fs from 'node:fs'; export const label = fs.readFileSync;",
        'web/app.ts':"import {label} from '../src/shared/format.ts';"});
    const findings=analyzeArchitecture(root).violations;
    assert.equal(findings.length,1);assert.equal(findings[0].file,'src/shared/format.ts');
});

test('architecture reports runtime cycles but permits mutually referenced types',t=>{
    const root=tree(t,{'src/a.ts':"import {b} from './b.ts'; export const a=()=>b();",
        'src/b.ts':"import {a} from './a.ts'; export const b=()=>a();",
        'src/types-a.ts':"import type {B} from './types-b.ts'; export type A={b:B};",
        'src/types-b.ts':"import type {A} from './types-a.ts'; export type B={a:A};"});
    assert.deepEqual(analyzeArchitecture(root).cycles,[['src/a.ts','src/b.ts']]);
});

test('architecture checks adapter authority boundaries and unresolved paths',t=>{
    const root=tree(t,{'src/server.ts':'export const start=()=>{};',
        'src/adapters/example.ts':"import {start} from '../server.ts'; import './missing.ts';"});
    assert.deepEqual(analyzeArchitecture(root).violations.map(v=>v.code),['ADAPTER_BOUNDARY','UNRESOLVED_IMPORT']);
});
