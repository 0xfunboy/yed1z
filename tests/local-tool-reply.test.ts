import assert from 'node:assert/strict';
import test from 'node:test';
import { localToolAnswer, localToolAnswerStream } from '../src/shared/local-tool-answer.ts';
import { localToolReply } from '../src/orchestration/local-tool-reply.ts';
import { webSearchTool } from '../src/web-search.ts';

const search = '<tool_call>\n<function=web_search>\n</function>\n</tool_call>';

test('local tool envelopes are withheld across arbitrary streaming boundaries', () => {
    const answer = `Cerco le fonti.\n${search}\nRisposta.`;
    const expected = 'Cerco le fonti.\n\nRisposta.';
    for (let split = 1; split < answer.length; split++) {
        let visible = '';
        const stream = localToolAnswerStream(delta => { visible += delta; });
        stream.write(answer.slice(0, split));
        assert.ok(expected.startsWith(visible), `invalid partial at ${split}`);
        stream.write(answer.slice(split));
        assert.equal(visible, expected);
        assert.deepEqual(stream.finish(), { blocks: ['\n<function=web_search>\n</function>\n'], truncated: false });
    }
});

test('examples in fenced, indented, inline or quoted Markdown remain visible', () => {
    const examples = `\`\`\`\`xml\n\`\`\`\n${search}\n\`\`\`\`\n~~~xml\n${search}\n~~~~\n    ${search.replaceAll('\n', '\n    ')}\n\`${search.replaceAll('\n', '')}\`\n> ${search.replaceAll('\n', '\n> ')}\n`;
    let visible = '';
    const stream = localToolAnswerStream(delta => { visible += delta; });
    for (const character of examples) stream.write(character);
    assert.deepEqual(stream.finish(), { blocks: [], truncated: false });
    assert.equal(visible, examples);
    assert.equal(localToolReply(examples, [], [webSearchTool]).calls.length, 0);
});

test('validated structured calls take precedence over compatibility envelopes', () => {
    const calls = [{ id: 'native', name: 'web_search', arguments: '{}' }];
    assert.deepEqual(localToolReply(search, calls, [webSearchTool]), { text: '', calls, recovered: false, malformed: false });
    const recovered = localToolReply(search + '\n' + search, [], [webSearchTool]);
    assert.equal(recovered.recovered, true);
    assert.deepEqual(recovered.calls.map(({ name, arguments: args }) => ({ name, args })), [{ name: 'web_search', args: '{}' }]);
});

test('multiline inline-code examples and quoted prose cannot dispatch a tool', () => {
    const example = '`Example:\n' + search + '\n`';
    assert.deepEqual(localToolAnswer(example), { text: example, blocks: [], truncated: false });
    const mixed = localToolReply('An example:\n' + search, [], [webSearchTool]);
    assert.equal(mixed.malformed, true);
    assert.deepEqual(mixed.calls, []);
});

test('only offered read calls with valid arguments can be recovered from text', () => {
    const reader = { name: 'read_file', description: 'Read text', parameters: { properties: { path: { type: 'string' }, startLine: { type: 'integer', minimum: 1 } }, required: ['path'] } };
    const block = `<tool_call><function=read_file><parameter=path>README.md</parameter><parameter=startLine>3</parameter></function></tool_call>`;
    const parsed = localToolReply(block, [], [reader]);
    assert.deepEqual(JSON.parse(parsed.calls[0]!.arguments), { path: 'README.md', startLine: 3 });
    assert.equal(localToolReply(block.replace('>3<', '>false<'), [], [reader]).malformed, true);
    assert.equal(localToolReply(block, [], [webSearchTool]).malformed, true);
    assert.equal(localToolReply(search.replace('</function>', '<parameter=query>Other subject</parameter></function>'), [], [webSearchTool]).malformed, true);
    const writer = { ...reader, name: 'write_file' };
    assert.equal(localToolReply(block.replace('read_file', 'write_file'), [], [writer]).malformed, true);
});

test('truncated and oversized envelopes are suppressed and never partially dispatched', () => {
    for (const damaged of ['<tool_cal', '<tool_call>\n<function=web_search>', `<tool_call>${'x'.repeat(65_000)}</tool_call>`]) {
        assert.deepEqual(localToolAnswer(damaged), { text: '', blocks: [], truncated: true });
        const reply = localToolReply(search + '\n' + damaged, [], [webSearchTool]);
        assert.equal(reply.malformed, true);
        assert.deepEqual(reply.calls, []);
    }
});
