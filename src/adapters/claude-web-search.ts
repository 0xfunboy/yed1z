import { record } from './http-utils.ts';
import { providerWebReceipt, providerWebSource } from './provider-web-search.ts';
import type { WebSource } from '../shared/web-research.ts';

/** Match Claude Code's SDKUserMessage.tool_use_result to its top-level WebSearch call. */
export function claudeWebSearch(onActivity?: () => void) {
    const calls = new Set<string>();
    const sources = new Map<string,WebSource>();
    return {
        observe(event: Record<string,unknown>) {
            if (event.parent_tool_use_id != null || event.agent_id != null || event.isReplay) return;
            const content = record(event.message).content;
            if (!Array.isArray(content)) return;
            for (const raw of content) {
                const block = record(raw);
                if (event.type === 'assistant' && block.type === 'tool_use' && block.name === 'WebSearch' &&
                    typeof block.id === 'string' && !calls.has(block.id) && calls.size < 32) {
                    calls.add(block.id);
                    onActivity?.();
                }
                if (event.type !== 'user' || block.type !== 'tool_result' || block.is_error === true ||
                    typeof block.tool_use_id !== 'string' || !calls.has(block.tool_use_id)) continue;
                const output = record(event.tool_use_result);
                if (output.detachedToolCall || !Array.isArray(output.results)) continue;
                for (const group of output.results) {
                    const rows = record(group).content;
                    if (!Array.isArray(rows)) continue;
                    for (const item of rows) {
                        if (sources.size >= 8) break;
                        const row = record(item), source = providerWebSource(row.url,row.title);
                        if (source) sources.set(source.url,source);
                    }
                }
            }
        },
        // Empty results and tool error prose can also arrive as a successful
        // SDK message. Only a matched, public result can ground the summary.
        receipt: (answer:string) => sources.size ? providerWebReceipt('Claude Code',sources.values(),answer) : undefined,
    };
}
