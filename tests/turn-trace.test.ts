import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { visibleAnswer, visibleAnswerStream } from '../src/orchestration/visible-answer.ts';
import { writePatch } from '../src/execution/write-patch.ts';
import { appendProviderSummary, providerSummary, summaryLimit, terminalReceipt } from '../src/shared/turn-trace.ts';
import { executionDetails, summaryDetails } from '../web/chat/turn-activity.ts';
import { diffView } from '../web/chat/diff-view.ts';
import { statusTone } from '../web/agents/status.ts';
import type { ViewControls } from '../web/ui/controls.ts';
import type { Evidence, Run } from '../src/contracts.ts';

test('long public updates retain later rounds and never relabel an unrecognized source', () => {
    const long = providerSummary('codex','a'.repeat(summaryLimit+10))!;
    const second = providerSummary('provider-public','Controllo la build.')!;
    const combined = appendProviderSummary(long,second);
    assert.ok(combined.truncated && combined.text.endsWith(second.text));
    assert.equal(appendProviderSummary(combined,second),combined);
    const privateText = JSON.parse('{"text":"private","source":"private"}');
    assert.deepEqual(appendProviderSummary(privateText,second),second);
    assert.equal(providerSummary('provider-public','<think>private</think>'),undefined);
    assert.doesNotMatch(providerSummary('provider-public','Chiave "token":"sensitive"')!.text,/sensitive/);
});

test('private tagged model output never reaches the streamed or completed harness answer', () => {
    const raw = ' <think>private thoughts</think>Answer';
    for (let split = 0; split <= raw.length; split++) {
        const chunks: string[] = [], stream = visibleAnswerStream(text => chunks.push(text));
        stream.write(raw.slice(0,split)); stream.write(raw.slice(split)); stream.finish();
        assert.equal(chunks.join(''), 'Answer');
    }
    assert.equal(visibleAnswer('<think>incomplete'), '');
    assert.equal(visibleAnswer('Example: `<think>sample</think>`'), 'Example: `<think>sample</think>`');
    assert.equal(providerSummary('codex','a'.repeat(12_001))?.truncated, true);
});

test('recorded unified diff uses old and new gutters, stays inert and paginates large patches', () => {
    const dom = new JSDOM('<html lang="it"></html>'), doc = dom.window.document;
    try {
        const patch = writePatch('src/a.ts', 'before\ntail\n', '<img onerror=alert()>\ntail\n');
        const view = diffView(doc, patch.text);
        assert.equal(view.querySelector('.remove span')?.textContent,'1');
        assert.equal(view.querySelector('.add span:nth-child(2)')?.textContent,'1');
        assert.equal(view.querySelectorAll('img').length,0);
        const creation = writePatch('new.txt', undefined, 'new');
        assert.match(creation.text, /--- \/dev\/null\n\+\+\+ b\/new.txt\n@@ -0,0 \+1,1 @@/);
        assert.match(creation.text,/No newline at end of file/);
        assert(writePatch('huge.txt',undefined,'a'.repeat(20000)).truncated);
        const long = diffView(doc, 'line\n'.repeat(700));
        assert.equal(long.querySelectorAll('.trace-line').length,350);
        long.querySelector('button')!.click();
        assert.equal(long.querySelectorAll('.trace-line').length,700); assert(long.querySelector('button')!.hidden);
    } finally { dom.window.close(); }
});

test('terminal details request exact evidence only on expansion, show actual command and tolerate missing records', async () => {
    const dom = new JSDOM('<html lang="it"></html>'), doc = dom.window.document;
    const ui = {
        document:doc,
        time:()=> '12:00',
        el(tag:string,cls?:string,content?:string) {
            const element = doc.createElement(tag);
            element.className = cls ?? '';
            element.textContent = content ?? '';
            return element;
        },
        button(label:string, action:()=>void, options?:{className?:string}) {
            const button=doc.createElement('button');
            button.className=options?.className ?? '';
            button.textContent=label;
            button.addEventListener('click',action);
            return button;
        },
        pill(status:string, text?:string) { return this.el('span', `pill ${statusTone(status)}`, text); },
    } as ViewControls;
    try {
        const receipt = terminalReceipt(['git','status','--token','private-value'],'/workspace','output\n',false,2);
        assert(!receipt.command.includes('private-value'));
        const run = {id:'r',tasks:[{id:'t',label:'Coder'}],operations:[
          {id:'op',taskId:'t',kind:'command',state:'failed',label:'run_command',evidenceId:'e'},
          {id:'denied',taskId:'t',kind:'command',state:'denied',label:'another command'}]} as unknown as Run;
        let calls = 0;
        const trace = executionDetails(run, {openArtifact:async()=>{},readEvidence:async id => {
            calls++;assert.equal(id,'e');return {id,runId:'r',taskId:'t',details:{execution:[{terminal:receipt,targetId:'node'}]}} as Evidence;
        }},ui)!;
        assert.equal(calls,0);
        assert.equal(trace.querySelector('[data-trace-key="op"] .pill.error')?.textContent,'Fallita');
        assert.equal(trace.querySelector('[data-trace-key="denied"] .pill.error')?.textContent,'Rifiutata');
        trace.querySelector('details')!.open=true;
        await new Promise(resolve=>setTimeout(resolve,12));
        assert.equal(calls,1); assert.match(trace.textContent!,/exit 2/);assert.match(trace.textContent!,/output/);
        assert.deepEqual([...trace.querySelectorAll('.trace-command-label')].map(label=>label.textContent),['Comando','Output']);
        assert.equal(summaryDetails(undefined,ui), undefined);
        const summary = summaryDetails(providerSummary('codex','Public summary'),ui)!;
        assert.match(summary.textContent!, /Public summary/);
        assert.equal(summary.querySelector('.trace-reasoning > .turn-collapse')?.textContent,'Comprimi');

        const inspection = { ...run, spec:{ terminal:{ kind:'inspect', inspection:'directory' } }, operations:[],
            tasks:[{ id:'t', label:'Orchestratore', actions:[{ terminal:terminalReceipt(['pwd'],'/workspace','/workspace\n',false,0) }] }] } as Run;
        const panel = executionDetails(inspection, {openArtifact:async()=>{},readEvidence:async()=>{ throw new Error('Already recorded'); }}, ui)!;
        assert.equal(panel.querySelector('summary')?.textContent,'Terminale');
        assert.equal(panel.querySelector('.trace-output')?.textContent,'/workspace\n');
        assert.doesNotMatch(panel.textContent!,/Codex CLI/);
    } finally { dom.window.close(); }
});
