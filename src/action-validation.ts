/**
 * Adapted from Pi's packages/ai/src/utils/validation.ts, revision
 * 7cf495dd7a90b837afe3ca5eaf35180f561e4b8f. Copyright (c) 2026 Earendil Inc.
 * SPDX-License-Identifier: MIT
 * See THIRD_PARTY_NOTICES.md. YED1Z uses strict validation, without coercion,
 * and does not include proposed argument values in diagnostic messages.
 */
import { compile, type Validator } from '@earendil-works/pi-schema';
import { formats } from '@earendil-works/pi-schema/formats';
import type { ToolDefinition } from './adapters/types.ts';

export interface ActionValidationIssue {
    readonly path: string;
    readonly keyword: string;
    readonly message: string;
}

export class ActionValidationError extends Error {
    readonly code: 'ACTION_ARGUMENTS_INVALID' | 'ACTION_SCHEMA_INVALID';
    readonly toolName: string;
    readonly issues: readonly ActionValidationIssue[];

    constructor(code: ActionValidationError['code'], toolName: string, issues: readonly ActionValidationIssue[]) {
        const boundedIssues = issues.slice(0, 12).map(issue => ({
            path: issue.path.slice(0, 240), keyword: issue.keyword.slice(0, 80), message: issue.message.slice(0, 400)
        }));
        super(`Invalid ${code === 'ACTION_SCHEMA_INVALID' ? 'schema' : 'arguments'} for tool ${toolName}: ` +
            boundedIssues.map(issue => `${issue.path || '/'}: ${issue.message}`).join('; '));
        this.name = 'ActionValidationError';
        this.code = code;
        this.toolName = toolName;
        this.issues = boundedIssues;
    }
}

// Schemas are coordinator-owned definitions. Keep compiled checks with their
// schema object, as Pi does, without retaining obsolete capability inventories.
const validatorCache = new WeakMap<object, Validator>();

function validatorFor(definition: Pick<ToolDefinition, 'name' | 'parameters'>): Validator {
    const schema = definition.parameters;
    const cached = validatorCache.get(schema);
    if (cached) return cached;
    try {
        // A missing reference is a configuration error, not permission to accept
        // arguments. Schemas never fetch references or execute generated code.
        const validator = compile(structuredClone(schema), { formats, coerce: false, unresolvedRefs: 'throw' });
        validatorCache.set(schema, validator);
        return validator;
    } catch {
        throw new ActionValidationError('ACTION_SCHEMA_INVALID', definition.name, [
            { path: '', keyword: 'schema', message: 'The configured argument schema is invalid or has an unresolved reference.' }
        ]);
    }
}

/** Validate before approval or execution; preserve the exact proposed values. */
export function validateActionArguments(
    definition: Pick<ToolDefinition, 'name' | 'parameters'>,
    input: unknown
): Record<string, unknown> {
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(input))) {
        throw new ActionValidationError('ACTION_ARGUMENTS_INVALID', definition.name, [
            { path: '', keyword: 'type', message: 'Expected an argument object.' }
        ]);
    }
    const validator = validatorFor(definition);
    let copy: Record<string, unknown>;
    try {
        // Executors may normalize paths. They must not mutate the proposal saved
        // in the transcript or the object later compared with an approval.
        copy = structuredClone(input) as Record<string, unknown>;
    } catch {
        throw new ActionValidationError('ACTION_ARGUMENTS_INVALID', definition.name, [
            { path: '', keyword: 'type', message: 'Expected serializable argument values.' }
        ]);
    }
    const result = validator.validate(copy);
    if (result.ok) return copy;
    throw new ActionValidationError('ACTION_ARGUMENTS_INVALID', definition.name, result.errors);
}
