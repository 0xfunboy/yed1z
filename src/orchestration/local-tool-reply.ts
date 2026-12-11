import type { ToolCall, ToolDefinition } from '../adapters/types.ts';
import { localToolAnswer } from '../shared/local-tool-answer.ts';

export function localToolReply(answer: string, nativeCalls: ToolCall[], _offered: ToolDefinition[]) {
    const { text, blocks, truncated } = localToolAnswer(answer);
    // Transport-supplied calls keep their identity and unmodified arguments;
    // the shared action kernel validates the entire batch before any effect.
    if (nativeCalls.length) return { text, calls: nativeCalls, recovered: false, malformed: false };
    // Printed tool syntax is not a call. A protocol mismatch may trigger an
    // explicitly negotiated structured-output turn, never execution of prose.
    if (truncated || blocks.length) return { text, calls: [], recovered: false, malformed: true };
    try {
        const value: unknown = JSON.parse(answer);
        if (value && typeof value === 'object' && !Array.isArray(value) && Object.hasOwn(value, 'arguments') &&
            (Object.hasOwn(value, 'name') || Object.hasOwn(value, 'tool')))
            return { text: '', calls: [], recovered: false, malformed: true };
    } catch { /* Ordinary prose and Markdown are not the negotiated JSON protocol. */ }
    return { text, calls: [], recovered: false, malformed: false };
}
