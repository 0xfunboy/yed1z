import assert from 'node:assert/strict';
import test from 'node:test';
import { ActionValidationError, validateActionArguments } from '../src/action-validation.ts';
import { toolDefinitions } from '../src/execution/index.ts';
import type { ExecutionTarget } from '../src/execution/types.ts';

const target = { kind: 'local', workspaceRoot: '/workspace', commands: [{ id: 'check' }] } as ExecutionTarget;
const definitions = toolDefinitions(target, false, true, true, true);
const definition = (name: string) => {
    const tool = definitions.find(tool => tool.name === name);
    assert.ok(tool, `${name} must be in the actual coordinator inventory`);
    return tool;
};

test('upstream validator accepts the actual inventory and returns isolated arguments', () => {
    const inputs: Record<string, Record<string, unknown>> = {
        list_files: {}, read_file: { path: 'nested/base.txt', startLine: 1 },
        search_files: { query: 'hello' }, find_files: { query: 'base.txt' },
        create_directory: { path: 'new' }, write_file: { path: 'new/a.txt', content: 'hello\n' },
        apply_patch: { path: 'new/a.txt', expectedSha256: 'hash', edits: [{ before: 'hello', after: 'world' }] },
        run_command: { recipeId: 'check' }
    };
    for (const [name, args] of Object.entries(inputs)) {
        const validated = validateActionArguments(definition(name), args);
        assert.deepEqual(validated, args);
        assert.notEqual(validated, args);
    }
    const original = inputs.apply_patch;
    const validated = validateActionArguments(definition('apply_patch'), original);
    (validated.edits as Array<{ after: string }>)[0].after = 'executor change';
    assert.equal((original.edits as Array<{ after: string }>)[0].after, 'world');
});

test('all calls reject missing fields, extras and type coercion before dispatch', () => {
    for (const [name, args] of [
        ['read_file', {}], ['read_file', { path: 123 }],
        ['read_file', { path: 'base.txt', startLine: '1' }],
        ['read_file', { path: 'base.txt', startLine: 0 }],
        ['read_file', { path: 'base.txt', startLine: 1.5 }],
        ['write_file', { path: 'base.txt', content: 'value', shell: 'unexpected' }],
        ['run_command', { recipeId: 'unregistered' }],
        ['apply_patch', { path: 'base.txt', expectedSha256: 'hash', edits: [] }],
        ['apply_patch', { path: 'base.txt', expectedSha256: 'hash', edits: [{ before: 'old', after: 1 }] }]
    ] as Array<[string, unknown]>) {
        assert.throws(() => validateActionArguments(definition(name), args), error =>
            error instanceof ActionValidationError && error.code === 'ACTION_ARGUMENTS_INVALID');
    }
    for (const args of [null, [], '{}', 0, true, new Date()])
        assert.throws(() => validateActionArguments(definition('list_files'), args), ActionValidationError);
});

test('nested JSON Schema constraints and references are validated by Pi', () => {
    const tool = {
        name: 'nested', parameters: {
            type: 'object', additionalProperties: false, required: ['items'],
            $defs: { item: { type: 'string', minLength: 2, maxLength: 4 } },
            properties: { items: { type: 'array', minItems: 1, maxItems: 2, uniqueItems: true, items: { $ref: '#/$defs/item' } } }
        }
    };
    assert.deepEqual(validateActionArguments(tool, { items: ['aa', 'bbb'] }), { items: ['aa', 'bbb'] });
    for (const items of [[], ['a'], ['aaaaa'], ['aa', 'aa'], ['aa', 'bb', 'cc']])
        assert.throws(() => validateActionArguments(tool, { items }), ActionValidationError);
    assert.throws(() => validateActionArguments({ name: 'broken', parameters: { $ref: '#/$defs/missing' } }, {}),
        error => error instanceof ActionValidationError && error.code === 'ACTION_SCHEMA_INVALID');
});

test('validation diagnostics identify nested fields without copying proposed values', () => {
    const secret = 'private-sentinel-do-not-log';
    assert.throws(() => validateActionArguments(definition('apply_patch'), {
        path: 'file.txt', expectedSha256: secret, edits: [{ before: secret, after: { private: secret } }]
    }), error => {
        assert.ok(error instanceof ActionValidationError);
        assert.equal(error.toolName, 'apply_patch');
        assert.ok(error.issues.some(issue => issue.path === '/edits/0/after'));
        assert.ok(!JSON.stringify(error).includes(secret));
        assert.ok(!error.message.includes(secret));
        return true;
    });
});
