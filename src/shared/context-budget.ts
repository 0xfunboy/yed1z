/** Limits shared by the coordinator and both composer surfaces. */
export const AUTO_COMPACTION_PERCENT = 85;
export const AUTO_COMPACTION_TARGET = 70;
export const DEFAULT_CONTEXT_WINDOW = 16_384;
export const CHAT_OUTPUT_LIMIT = 4_096;

/** Leave room for tokenizer differences and provider-specific framing. */
export const promptTokenBudget = (contextWindow: number, reservedTokens: number) =>
    Math.max(1, Math.floor(contextWindow * 0.85) - reservedTokens);

export function reservedResponseTokens(window: number, maxOutputTokens?: number) {
    return Math.min(maxOutputTokens ?? CHAT_OUTPUT_LIMIT, Math.floor(window / 3));
}
