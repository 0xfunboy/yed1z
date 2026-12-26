import assert from 'node:assert/strict';
import test from 'node:test';
import type { Message, ToolDefinition } from '../src/adapters/types.ts';
import { packToolContext, requestTokens } from '../src/tool-context.ts';
import { hash } from '../src/util.ts';

const action = { runId: 'run-current', taskId: 'task-current', accountId: 'account-owner', routeId: 'route-current',
    workspace: { serverId: 'server-selected', path: '/home/team/workspace' }, operationId: 'op-observed' };
function exchange(body: unknown, name = 'inspect', id = 'call-1'): Message[] {
    return [
        { role: 'assistant', content: '', toolCalls: [{ id, name, arguments: JSON.stringify({ path: '/home/team/workspace', evidenceId: 'ev-search', source: 7 }) }] },
        { role: 'tool', toolCallId: id, content: JSON.stringify(body) }
    ];
}
function compact(body: unknown) {
    const messages: Message[] = [{ role: 'system', content: 'Permission and selected workspace stay intact.' },
        { role: 'user', content: 'Inspect the observation without authorizing any mutation.' }, ...exchange(body)];
    const original = structuredClone(messages);
    const packed = packToolContext(messages, [], 4096, 1024);
    assert.deepEqual(messages, original, 'Canonical observations cannot be mutated');
    assert.deepEqual(packed.messages.slice(0, -1), original.slice(0, -1));
    assert.equal(packed.messages.length, original.length);
    assert.equal(packed.messages.at(-1)!.toolCallId, original.at(-1)!.toolCallId);
    assert(requestTokens(packed.messages) <= packed.inputBudgetTokens);
    const result = JSON.parse(packed.messages.at(-1)!.content);
    assert.equal(result.contextExcerpt.coverage, 'partial');
    assert.equal(result.contextExcerpt.metadataScope, 'original-observation-before-context-compaction');
    assert.equal(result.contextExcerpt.originalObservationSha256, hash(original.at(-1)!.content));
    assert.equal(result.contextExcerpt.excerptSha256, hash(result.observationExcerpt ?? result.output));
    return { result, packed, original };
}

test('real open_web_source envelope fits a 16k route without increasing its window or changing original provenance', () => {
    // Same observed production shape: 4600-character excerpt, 2k of links and
    // readWindow/document inline, with no output field. Content is synthetic.
    const body = { source: 7, url: 'https://example.org/documentation', title: 'Public documentation',
        excerpt: 'Documentation '.repeat(400).slice(0, 4600),
        links: Array.from({ length: 24 }, (_, i) => ({ title: `Section ${i} of the public documentation`, url: `https://example.org/documentation/section-${i}` })),
        readWindow: { startLine: 10, endLine: 100, totalLines: 400, truncated: true, nextLine: 101 },
        retrieval: 'page', document: { method: 'static', contentSha256: hash('original bytes'), extractedSha256: hash('original extracted text'), bytes: 18000 },
        ok: true, status: 'succeeded', evidenceId: 'ev-public-page' };
    const tools: ToolDefinition[] = [{ name: 'open_web_source', description: 'Tool schema description. '.repeat(260), parameters: { type: 'object' } }];
    const messages: Message[] = [{ role: 'system', content: 'Trusted authority and conversation constraints. '.repeat(345) },
        { role: 'user', content: 'Read this documentation and cite the source.' }, ...exchange(body, 'open_web_source')];
    const original = structuredClone(messages);
    assert(requestTokens(messages, tools) > Math.floor(16384 * 0.85) - 4096);
    const packed = packToolContext(messages, tools, 16384, 4096);
    assert.equal(packed.inputBudgetTokens, 9830);
    assert(packed.inputTokens <= 9830);
    assert.deepEqual(messages, original);
    assert.deepEqual(packed.messages.slice(0, -1), original.slice(0, -1));
    const result = JSON.parse(packed.messages.at(-1)!.content);
    for (const key of ['source', 'url', 'title', 'readWindow', 'document', 'retrieval', 'ok', 'status', 'evidenceId'] as const)
        assert.deepEqual(result[key], body[key]);
    assert.equal(result.excerpt, undefined, 'A partial payload cannot masquerade as the original page excerpt');
    assert.equal(result.contextExcerpt.outputHashScope, 'observation-json');
    assert.equal(result.contextExcerpt.outputSha256, hash(JSON.stringify({ excerpt: body.excerpt, links: body.links })));
    assert.equal(result.contextExcerpt.originalObservationSha256, hash(original.at(-1)!.content));
    assert.match(result.contextExcerpt.notice, /original observation/);
    assert.match(result.observationExcerpt, /CONTEXT EXCERPT/);
});

test('search compaction retains exact source ordinals, URLs and original coverage while reducing summaries, excerpts and links', () => {
    const sources = [2, 7, 19].map(source => ({ source, title: `Source ${source}`, url: `https://example.org/source-${source}`,
        excerpt: `BEGIN SOURCE ${source} ` + 'text '.repeat(2500) + ` END SOURCE ${source}`,
        readWindow: { startLine: 1, endLine: 100, totalLines: 100, truncated: false },
        document: { method: 'static', contentSha256: hash(`bytes ${source}`), extractedSha256: hash(`text ${source}`), bytes: 14000 },
        links: Array.from({ length: 300 }, (_, i) => ({ title: `Link ${i}`, url: `https://example.org/links/${source}/${i}` })) }));
    const body = { ok: true, status: 'succeeded', action, evidenceId: 'ev-search', searchEvidenceId: 'ev-search', provider: 'Claude Code',
        summary: 'Provider summary '.repeat(1000), sources };
    const { result } = compact(body);
    assert.deepEqual(result.action, action);
    assert.equal(result.searchEvidenceId, 'ev-search');
    assert.deepEqual(result.sources, sources.map(({ excerpt: _excerpt, links: _links, ...metadata }) => metadata));
    assert.equal(result.summary, undefined);
    assert.equal(result.contextExcerpt.outputHashScope, 'observation-json');
    assert.match(result.contextExcerpt.notice, /complete and truncated describe the original/);
});

test('structured team output and nested data with many small strings are reduced without losing execution metadata', () => {
    const output = { id: 'task-child', status: 'failed', parentTaskId: 'task-parent', evidenceIds: ['ev-child'],
        message: 'A teammate report, not independent evidence. '.repeat(400),
        items: Array.from({ length: 300 }, (_, i) => ({ text: `item-${i}:` + 'x'.repeat(120), detail: 'small string '.repeat(15) })) };
    const body = { ok: false, status: 'failed', code: 'TASK_FAILURE', executed: false, denied: true, action,
        evidenceId: 'ev-team', output, data: { details: Object.fromEntries(Array.from({ length: 700 }, (_, i) => [`field_${i}`, 'value '.repeat(20)])),
            terminal: { exitCode: 2, output: 'terminal '.repeat(2000) } } };
    const { result } = compact(body);
    assert.deepEqual(result.output, { id: 'task-child', status: 'failed', parentTaskId: 'task-parent', evidenceIds: ['ev-child'] });
    assert.deepEqual(result.data, { terminal: { exitCode: 2 } });
    for (const key of ['ok', 'status', 'code', 'executed', 'denied', 'action', 'evidenceId'] as const) assert.deepEqual(result[key], body[key]);
    assert.equal(result.contextExcerpt.outputHashScope, 'observation-json');
    assert.match(result.observationExcerpt, /characters omitted/);
});

test('legacy file and terminal outputs retain original output hash semantics and Unicode boundaries', () => {
    const output = 'BEGIN ' + '🚀'.repeat(30000) + ' END';
    const { result } = compact({ ok: true, output, evidenceId: 'ev-file', outputSha256: hash(output), complete: true, truncated: false });
    assert.equal(result.outputSha256, hash(output));
    assert.equal(result.contextExcerpt.outputSha256, hash(output));
    assert.equal(result.contextExcerpt.outputHashScope, 'output-string');
    assert(result.output.startsWith('BEGIN '));
    assert(result.output.endsWith(' END'));
    assert.equal(result.output.isWellFormed(), true);
    assert.equal(result.complete, true);
    assert.equal(result.contextExcerpt.coverage, 'partial');
    assert.equal(result.contextExcerpt.originalCharacters, output.length);
    assert(result.contextExcerpt.retainedCharacters < output.length);
});

test('historical command and diff receipts preserve their original command, outcome and partial coverage', () => {
    const body = { id: 'ev-historical', runId: 'run-before', title: 'Recorded command', ok: false,
        command: 'node verify.cjs', cwd: '/home/team/workspace', recipe: 'recipe-verify', recipeId: 'recipe-verify',
        exitCode: 2, outputTruncated: true, partial: true, output: 'failure output '.repeat(4000),
        patches: [{ path: 'file.ts', partial: true, diff: '-before\n+after\n'.repeat(3000) }] };
    const { result } = compact(body);
    const { output: _output, patches: _patches, ...metadata } = body;
    for (const [key, value] of Object.entries(metadata)) assert.deepEqual(result[key], value);
    assert.deepEqual(result.patches, [{ path: 'file.ts', partial: true }]);
    assert.equal(result.contextExcerpt.coverage, 'partial');
});

test('a stopped command keeps its coordinator instruction and partial status even when the output needs an excerpt', () => {
    const feedback = {ok:false,status:'failed',timedOut:true,nativeStopConfirmed:true,outputPartial:true,
        instruction:'Changes may persist. Never repeat this command.'};
    const {result} = compact({...feedback,output:'line '.repeat(13000)});
    for (const [key,value] of Object.entries(feedback)) assert.equal(result[key],value);
    assert.equal(result.contextExcerpt.coverage,'partial');
});

test('team mailbox identities, order and cancellation destination stay attached to their original observations', () => {
    const messages = [3, 5].map(sequence => ({ id: `mail-${sequence}`, ownerId: 'owner', senderUserId: 'user-sender', senderTaskId: 'task-sender',
        recipientTaskId: 'task-recipient', sequence, acknowledgedAt: '2026-12-11T12:00:00Z', text: 'Task report '.repeat(3500) }));
    const destination = { targetId: 'target-selected', serverDirectory: { machineIdentity: 'machine-pinned', directoryIdentity: 'directory-pinned', path: '/home/team/workspace' } };
    const { result } = compact({ ok: true, evidenceId: 'ev-mail', output: { items: messages, nextCursor: '5', spec: destination } });
    assert.deepEqual(result.output.items, messages.map(({ text: _text, ...metadata }) => metadata));
    assert.deepEqual(result.output.spec, destination);
    assert.equal(result.output.nextCursor, '5');
});

test('mixed multi-tool history preserves all calls, original arguments, provider continuity and newest small observations', () => {
    const metadata = { kind: 'openai-responses' as const, model: 'm', profileId: 'p', accountId: 'a', endpoint: 'url', items: [{ type: 'reasoning', id: 'reasoning-item' }] };
    const messages: Message[] = [{ role: 'system', content: 'Only the chosen server and granted scope authorize actions.' },
        { role: 'user', content: 'Keep my request and continue across provider switches.' },
        ...exchange({ ok: true, output: 'file '.repeat(15000), evidenceId: 'ev-file' }, 'read_file', 'file-call'),
        ...exchange({ ok: true, excerpt: 'page '.repeat(10000), url: 'https://example.org/', evidenceId: 'ev-web' }, 'open_web_source', 'web-call'),
        ...exchange({ ok: true, output: { status: 'succeeded', report: 'report '.repeat(10000) }, evidenceId: 'ev-team' }, 'inspect_task', 'team-call'),
        ...exchange({ ok: true, output: 'Current small output', evidenceId: 'ev-current' }, 'run_command', 'current-call')];
    messages[2].providerMetadata = metadata;
    const original = structuredClone(messages);
    const packed = packToolContext(messages, [], 8192, 2048);
    assert.deepEqual(messages, original);
    assert.equal(packed.messages.length, messages.length);
    for (let i = 0; i < messages.length; i++) {
        assert.equal(packed.messages[i].role, messages[i].role);
        if (messages[i].role !== 'tool') assert.deepEqual(packed.messages[i], messages[i]);
        else assert.equal(packed.messages[i].toolCallId, messages[i].toolCallId);
    }
    assert.deepEqual(packed.messages.at(-1), original.at(-1));
    assert(packed.reductions.length >= 2);
    assert(requestTokens(packed.messages) <= packed.inputBudgetTokens);
});

test('long histories use bounded wire measurements and preserve recent output before shortening it', () => {
    const messages = Array.from({length:96}, (_,i) => exchange({ok:true,status:'succeeded',evidenceId:'ev-'+i,
        output:'result '.repeat(860)},'read_file','call-'+i)).flat();
    let measures = 0;
    const packed = packToolContext(messages,[],128000,4096,{measureTokens:rows=>{
        measures++;
        return requestTokens(rows);
    }});
    assert(measures < 20, 'Each measurement must cover a tier or a binary search probe');
    assert(packed.reductions.length > 50);
    assert.equal(packed.inputTokens,requestTokens(packed.messages));
    assert(packed.inputTokens <= packed.inputBudgetTokens);
    assert.deepEqual(packed.messages.slice(-2),messages.slice(-2));
    const shortened = packed.messages.filter(row=>row.role==='tool' && JSON.parse(row.content).contextExcerpt);
    assert.deepEqual(shortened.map(row=>row.toolCallId),packed.reductions.map(row=>row.toolCallId));
});

test('small observations are byte-exact and huge authority, provenance or arguments still fail closed', () => {
    const messages = exchange({ ok: true, data: { items: ['small'] }, evidenceId: 'ev-small' });
    assert.deepEqual(packToolContext(messages, [], 4096, 1024).messages, messages);
    for (const extra of [
        [{ role: 'system', content: 'Authority '.repeat(20000) } as Message],
        exchange({ ok: true, action: { ...action, grant: 'Authority '.repeat(20000) }, output: 'data '.repeat(20000) }),
        [{ role: 'assistant', content: '', toolCalls: [{ id: 'args-call', name: 'write_file', arguments: JSON.stringify({ content: 'Original argument '.repeat(20000) }) }] } as Message]
    ]) assert.throws(() => packToolContext([...extra, ...messages], [], 4096, 1024), { code: 'CONTEXT' });
});

test('verbose error diagnostics can be reduced without changing failure, denial or error codes', () => {
    const text = 'ERROR_BEGIN ' + 'diagnostic '.repeat(7000) + ' ERROR_END';
    for (const error of [text, { code: 'REMOTE_ERROR', status: 'failed', message: text }, 'SHORT_ERROR']) {
        const { result } = compact({ ok: false, status: 'failed', denied: true, code: 'TOOL_FAILED', evidenceId: 'ev-error',
            error, data: { diagnostic: text } });
        assert.equal(result.ok, false);
        assert.equal(result.status, 'failed');
        assert.equal(result.denied, true);
        assert.equal(result.code, 'TOOL_FAILED');
        if (error === 'SHORT_ERROR') assert.equal(result.error, 'SHORT_ERROR');
        else if (typeof error === 'object') assert.deepEqual(result.error, { code: 'REMOTE_ERROR', status: 'failed' });
        else assert.equal(result.error, undefined);
        assert.match(result.observationExcerpt, /CONTEXT EXCERPT/);
    }
});

test('unusual JSON keys remain data and deeply nested observations fail with CONTEXT instead of stack errors', () => {
    const payload = JSON.parse('{"__proto__":{"polluted":"' + 'x'.repeat(20000) + '"},"constructor":{"prototype":{"data":"' + 'y'.repeat(20000) + '"}}}');
    const { result } = compact({ ok: true, data: payload, evidenceId: 'ev-keys' });
    assert.match(result.observationExcerpt, /__proto__/);
    assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted'), false);
    const deep = '{"data":'.repeat(10000) + JSON.stringify('x'.repeat(30000)) + '}'.repeat(10000);
    assert.throws(() => packToolContext([{ role: 'tool', toolCallId: 'deep', content: deep }], [], 4096, 1024), { code: 'CONTEXT' });
});
