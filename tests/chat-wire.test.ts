import test from 'node:test';
import assert from 'node:assert/strict';
import { chatMessages, chatTools, generationOptions } from '../src/chat-wire.ts';

test('preserves ordered inline image parts and assistant tool history with the matching result', () => {
    const image = {
        type: 'image_url',
        image_url: {
            url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Uyy0oUAAAAASUVORK5CYII=',
            detail: 'high',
        },
    };
    const parts = [{ type: 'text', text: 'First ' }, image, { type: 'text', text: 'second.' }];
    const outputParts = [{ type: 'text', text: 'blue' }, image];
    const messages = chatMessages([
        { role: 'developer', content: 'Follow the user.' },
        { role: 'user', content: parts },
        { role: 'assistant', reasoning_content: 'Inspect the sample.', tool_calls: [
            { type: 'function', id: 'call_1', function: { name: 'lookup', arguments: '{"sample":1}' } },
        ] },
        { role: 'tool', tool_call_id: 'call_1', content: outputParts },
    ], 32);
    assert.deepEqual(messages, [
        { role: 'system', content: 'Follow the user.' },
        { role: 'user', content: 'First second.', contentParts: parts },
        { role: 'assistant', content: '', reasoningContent: 'Inspect the sample.', toolCalls: [
            { id: 'call_1', name: 'lookup', arguments: '{"sample":1}' },
        ] },
        { role: 'tool', toolCallId: 'call_1', content: 'blue', contentParts: outputParts },
    ]);
});

test('rejects remote images, malformed encodings, unsupported content kinds and oversized combined text', () => {
    const parse = (part: unknown, role = 'user') => chatMessages([{ role, content: [part] }], 64);
    for (const url of ['https://example.invalid/sample.png', 'data:text/plain;base64,QUJD', 'data:image/png;base64,=!', 'data:image/png;base64,AA=']) {
        assert.throws(() => parse({ type: 'image_url', image_url: { url } }), { code: 'IMAGE' });
    }
    assert.throws(() => parse({ type: 'image_url', image_url: { url: 'data:image/png;base64,QUJD' } }, 'system'), { code: 'CONTENT' });
    assert.throws(() => parse({ type: 'audio', data: 'hello' }), { code: 'CONTENT' });
    assert.throws(() => chatMessages([{ role: 'user', content: [{ type: 'text', text: 'abc' }, { type: 'text', text: 'def' }] }], 5), { code: 'INVALID' });
});

test('accepts a full 128-function editor registry, preserves schema and checks requested tool choice', () => {
    const registry = Array.from({ length: 128 }, (_, i) => ({
        type: 'function',
        function: { name: 'test_' + i, description: 'd'.repeat(4200), strict: true, parameters: { type: 'object', additionalProperties: false } },
    }));
    const tools = chatTools(registry);
    assert.equal(tools.length, 128);
    assert.deepEqual(tools[0], registry[0].function);
    const choice = { type: 'function', function: { name: 'test_127' } };
    assert.deepEqual(generationOptions({ tool_choice: choice, parallel_tool_calls: false, reasoning_effort: 'xhigh' }, tools), {
        toolChoice: choice, parallelToolCalls: false, reasoningEffort: 'xhigh',
    });
    assert.throws(() => chatTools([...registry, registry[0]]), { code: 'TOOLS' });
    assert.throws(() => generationOptions({ tool_choice: choice }), { code: 'TOOLS' });
    assert.throws(() => generationOptions({ tool_choice: 'required' }), { code: 'TOOLS' });
    assert.throws(() => generationOptions({ parallel_tool_calls: 1 }), { code: 'TOOLS' });
});

test('the stateless facade refuses oversized history instead of silently deleting user intent', () => {
    const toolRound = (index: number) => [
        { role: 'assistant', content: null, tool_calls: [
            { type: 'function', id: `call_${index}`, function: { name: 'lookup', arguments: '{}' } },
        ] },
        { role: 'tool', tool_call_id: `call_${index}`, content: `result ${index}` },
    ];
    const thread = [
        { role: 'developer', content: 'Stay helpful.' },
        { role: 'user', content: 'Original request.' },
        ...Array.from({ length: 140 }, (_, i) => toolRound(i)).flat(),
        { role: 'user', content: 'Latest request.' },
    ];
    assert.ok(thread.length > 200);
    const long = chatMessages(thread, 2000);
    assert.equal(long.length, thread.length);
    assert.equal(long[1].content, 'Original request.');
    assert.equal(long.at(-1)?.content, 'Latest request.');
    const exact = [thread[0], thread[1], ...Array.from({length:1023}, (_,i) => toolRound(i)).flat()];
    const messages = chatMessages(exact, 2000);
    assert.equal(messages.length, 2048);
    assert.deepEqual(messages[0], { role: 'system', content: 'Stay helpful.' });
    assert.deepEqual(messages[1], { role: 'user', content: 'Original request.' });
    const kept = new Set(messages.filter(message => message.role === 'tool').map(message => message.toolCallId));
    for (const callId of kept) {
        const parent = messages.find(message => message.toolCalls?.some(toolCall => toolCall.id === callId));
        assert.ok(parent, `tool result ${callId} kept without its assistant tool call`);
    }
    for (const role of ['user','system','developer']) {
        assert.throws(() => chatMessages(Array.from({length:2049}, (_, i) => ({role,content:`m${i}`})), 2000), {code:'MESSAGES_LIMIT',status:413});
    }
});
