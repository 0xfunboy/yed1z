import type { Message, ToolDefinition } from './adapters/types.ts';
import { estimateTokens } from './context.ts';
import { hash, AppError } from './util.ts';

export interface ToolContextReduction {
    toolCallId: string;
    evidenceId?: string;
    outputSha256: string;
    originalCharacters: number;
    retainedCharacters: number;
}
export const toolSchemaTokens = (tools: ToolDefinition[]): number => tools.length ? estimateTokens(JSON.stringify(tools)) : 0;
export function requestTokens(messages: Message[], tools: ToolDefinition[] = []): number {
    return toolSchemaTokens(tools) + messages.reduce((total, message) => total + estimateTokens(message.content)
        + (message.toolCalls?.length ? estimateTokens(JSON.stringify(message.toolCalls)) : 0)
        + (message.providerMetadata ? estimateTokens(JSON.stringify(message.providerMetadata)) : 0)
        + (message.reasoningContent ? estimateTokens(message.reasoningContent) : 0)
        + (message.contentParts ? estimateTokens(JSON.stringify(message.contentParts)) : 0), 0);
}

/** Keep protocol pairs, original arguments, authority and intent untouched.
 * Only bounded textual tool observations can become labelled head/tail excerpts.
 * No LLM is used and an excerpt never becomes an assertion that the whole result
 * was inspected. The durable evidence remains the reference for the observation. */
export function packToolContext(messages: Message[], tools: ToolDefinition[], contextWindow: number, reservedOutputTokens: number): {
    messages: Message[];
    inputTokens: number;
    inputBudgetTokens: number;
    reductions: ToolContextReduction[];
} {
    const budget = Math.floor(contextWindow * 0.85) - reservedOutputTokens;
    const packed = messages.map(message => ({ ...message }));
    const reductions = new Map<string, ToolContextReduction>();
    let tokens = requestTokens(packed, tools);
    // Prefer preserving the latest observation; progressively reduce old verbose
    // results only when the next call would otherwise exceed its actual budget.
    for (const maximum of [12000, 4000, 1200]) {
        for (let index = 0; index < packed.length && tokens > budget; index++) {
            const original = messages[index];
            if (original.role !== 'tool' || !original.toolCallId) continue;
            let body: Record<string, unknown>;
            try { body = JSON.parse(original.content) as Record<string, unknown>; } catch { continue; }
            if (!body || typeof body.output !== 'string' || typeof body.ok !== 'boolean' || body.output.length <= maximum) continue;
            const reduction: ToolContextReduction = { toolCallId: original.toolCallId,
                ...(typeof body.evidenceId === 'string' ? { evidenceId: body.evidenceId } : {}),
                outputSha256: hash(body.output), originalCharacters: body.output.length, retainedCharacters: maximum };
            const half = Math.floor(maximum / 2), removed = body.output.length - maximum;
            const output = body.output.slice(0, half) + `\n[CONTEXT EXCERPT: ${removed} characters omitted. Inspect the cited evidence or read a narrower source range before relying on omitted content.]\n` + body.output.slice(-(maximum - half));
            const content = JSON.stringify({ ...body, output, contextExcerpt: { ...reduction, evidenceMayBeBounded: true } });
            if (content.length >= packed[index].content.length) continue;
            packed[index] = { ...original, content };
            reductions.set(original.toolCallId, reduction);
            tokens = requestTokens(packed, tools);
        }
        if (tokens <= budget) break;
    }
    if (tokens > budget) throw new AppError(413, 'CONTEXT', 'Il contesto, gli argomenti degli strumenti e la risposta riservata superano la finestra. Le evidenze sono conservate; riprendi con un incarico più mirato o una finestra maggiore.');
    return { messages: packed, inputTokens: tokens, inputBudgetTokens: budget, reductions: [...reductions.values()] };
}
