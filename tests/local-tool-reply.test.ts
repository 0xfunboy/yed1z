import assert from 'node:assert/strict';
import test from 'node:test';
import { localToolAnswer, localToolAnswerStream } from '../src/shared/local-tool-answer.ts';
import { localToolReply } from '../src/orchestration/local-tool-reply.ts';

const listTool = { name: 'list_files', description: 'List files', parameters: { properties: {} } };
const listing = '<tool_call>\n<function=list_files>\n</function>\n</tool_call>';

test('local tool envelopes are withheld across arbitrary streaming boundaries', () => {
    const answer = `Cerco le fonti.\n${listing}\nRisposta.`;
    const expected = 'Cerco le fonti.\n\nRisposta.';
    for (let split = 1; split < answer.length; split++) {
        let visible = '';
        const stream = localToolAnswerStream(delta => { visible += delta; });
        stream.write(answer.slice(0, split));
        assert.ok(expected.startsWith(visible), `invalid partial at ${split}`);
        stream.write(answer.slice(split));
        assert.equal(visible, expected);
        assert.deepEqual(stream.finish(), { blocks: ['\n<function=list_files>\n</function>\n'], truncated: false });
    }
});

test('examples in fenced, indented, inline or quoted Markdown remain visible', () => {
    const examples = `\`\`\`\`xml\n\`\`\`\n${listing}\n\`\`\`\`\n~~~xml\n${listing}\n~~~~\n    ${listing.replaceAll('\n', '\n    ')}\n\`${listing.replaceAll('\n', '')}\`\n> ${listing.replaceAll('\n', '\n> ')}\n`;
    let visible = '';
    const stream = localToolAnswerStream(delta => { visible += delta; });
    for (const character of examples) stream.write(character);
    assert.deepEqual(stream.finish(), { blocks: [], truncated: false });
    assert.equal(visible, examples);
    assert.equal(localToolReply(examples, [], [listTool]).calls.length, 0);
});

test('transport calls retain their identity and values for shared kernel validation', () => {
    const calls = [{ id: 'native', name: 'list_files', arguments: '{}' }];
    assert.deepEqual(localToolReply(listing, calls, [listTool]), { text: '', calls, recovered: false, malformed: false });
    assert.equal(localToolReply(listing, calls, [listTool]).calls, calls);
    const invalidArguments = [{ id: 'native-invalid', name: 'read_file', arguments: '{"path":12}' }];
    assert.equal(localToolReply('', invalidArguments, [listTool]).calls, invalidArguments);
    const printed = localToolReply(listing + '\n' + listing, [], [listTool]);
    assert.equal(printed.recovered, false);
    assert.equal(printed.malformed, true);
    assert.deepEqual(printed.calls, []);
});

test('multiline inline-code examples and quoted prose cannot dispatch a tool', () => {
    const example = '`Example:\n' + listing + '\n`';
    assert.deepEqual(localToolAnswer(example), { text: example, blocks: [], truncated: false });
    const mixed = localToolReply('An example:\n' + listing, [], [listTool]);
    assert.equal(mixed.malformed, true);
    assert.deepEqual(mixed.calls, []);
});

test('printed read or write calls never become actions even with valid offered schemas', () => {
    const reader = { name: 'read_file', description: 'Read text', parameters: { properties: { path: { type: 'string' }, startLine: { type: 'integer', minimum: 1 } }, required: ['path'] } };
    const block = `<tool_call><function=read_file><parameter=path>README.md</parameter><parameter=startLine>3</parameter></function></tool_call>`;
    assert.deepEqual(localToolReply(block, [], [reader]), { text: '', calls: [], recovered: false, malformed: true });
    assert.equal(localToolReply(block.replace('>3<', '>false<'), [], [reader]).malformed, true);
    assert.equal(localToolReply(block, [], [listTool]).malformed, true);
    assert.equal(localToolReply(listing.replace('</function>', '<parameter=query>Other subject</parameter></function>'), [], [listTool]).malformed, true);
    const writer = { ...reader, name: 'write_file' };
    assert.equal(localToolReply(block.replace('read_file', 'write_file'), [], [writer]).malformed, true);
    for (const envelope of [
        { name: 'read_file', arguments: { path: 'README.md' } },
        { tool: 'read_file', arguments: { path: 'README.md' } }
    ]) {
        const json = JSON.stringify(envelope);
        for (const answer of [json, `<tool_call>${json}</tool_call>`])
            assert.deepEqual(localToolReply(answer, [], [reader]), { text: '', calls: [], recovered: false, malformed: true });
    }
    const example = '```json\n{"name":"read_file","arguments":{"path":"README.md"}}\n```';
    assert.deepEqual(localToolReply(example, [], [reader]), { text: example, calls: [], recovered: false, malformed: false });
});

test('truncated and oversized envelopes are suppressed and never partially dispatched', () => {
    for (const damaged of ['<tool_cal', '<tool_call>\n<function=list_files>', `<tool_call>${'x'.repeat(65_000)}</tool_call>`]) {
        assert.deepEqual(localToolAnswer(damaged), { text: '', blocks: [], truncated: true });
        const reply = localToolReply(listing + '\n' + damaged, [], [listTool]);
        assert.equal(reply.malformed, true);
        assert.deepEqual(reply.calls, []);
    }
});
