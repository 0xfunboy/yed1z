import type { ToolCall, ToolDefinition } from '../adapters/types.ts';
import { localToolAnswer } from '../shared/local-tool-answer.ts';
import { READ_TOOLS } from '../team-profile.ts';
import { id } from '../util.ts';

type Field = { type?: string; enum?: unknown[]; items?: Field; minItems?: number; maxItems?: number; minimum?: number };

function validField(value: unknown, field: Field): boolean {
    if (field.enum && !field.enum.includes(value)) return false;
    if (field.type === 'array')
        return Array.isArray(value) && value.length >= (field.minItems ?? 0) && value.length <= (field.maxItems ?? 100) &&
            !!field.items && value.every(item => validField(item, field.items!));
    if (field.type === 'integer')
        return typeof value === 'number' && Number.isSafeInteger(value) && value >= (field.minimum ?? Number.MIN_SAFE_INTEGER);
    return typeof value === field.type;
}

function readEnvelope(block: string, offered: ToolDefinition[]) {
    const xml = /^<function=([a-zA-Z0-9_]+)>\s*([\s\S]*?)<\/function>$/u.exec(block.trim());
    let name: unknown = xml?.[1], args: unknown;
    if (!xml) {
        const parsed = JSON.parse(block);
        name = parsed?.name;
        args = parsed?.arguments;
    }

    // Text compatibility cannot authorize side effects. Write, command and
    // collaboration actions require real structured calls from the adapter.
    const tool = offered.find(candidate => candidate.name === name);
    if (!tool || (tool.name !== 'web_search' && !READ_TOOLS.includes(tool.name))) return;
    const fields = (tool.parameters.properties ?? {}) as Record<string, Field>;
    if (xml) {
        const parameters = new Map<string, unknown>();
        let remaining = xml[2]!;
        while (remaining) {
            const parameter = /^<parameter=([a-zA-Z0-9_]+)>([\s\S]*?)<\/parameter>\s*/u.exec(remaining);
            const key = parameter?.[1];
            if (!key || !Object.hasOwn(fields, key) || parameters.has(key)) return;
            const value = parameter![2]!.trim();
            parameters.set(key, fields[key]!.type === 'string' ? value : JSON.parse(value));
            remaining = remaining.slice(parameter![0].length);
        }
        args = Object.fromEntries(parameters);
    }
    if (!args || typeof args !== 'object' || Array.isArray(args)) return;
    const required = (tool.parameters.required ?? []) as string[];
    if (required.some(key => !Object.hasOwn(args, key)) ||
        Object.entries(args).some(([key, value]) => !Object.hasOwn(fields, key) || !validField(value, fields[key]!))) return;
    return { name: tool.name, arguments: JSON.stringify(args) };
}

export function localToolReply(answer: string, nativeCalls: ToolCall[], offered: ToolDefinition[]) {
    const { text, blocks, truncated } = localToolAnswer(answer);
    if (nativeCalls.length) return { text, calls: nativeCalls, recovered: false, malformed: false };
    if (!truncated && !blocks.length) return { text, calls: [], recovered: false, malformed: false };
    // Larger blocks and batches are refused without executing a valid prefix.
    const invalid = { text, calls: [], recovered: false, malformed: true };
    if (truncated || text.trim()) return invalid;
    try {
        const calls: ToolCall[] = [];
        for (const block of blocks) {
            const call = readEnvelope(block, offered);
            if (!call) return invalid;
            if (!calls.some(existing => existing.name === call.name && existing.arguments === call.arguments))
                calls.push({ ...call, id: id('call') });
        }
        return { text, calls, recovered: true, malformed: false };
    } catch { return invalid; }
}
