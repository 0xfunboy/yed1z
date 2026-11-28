export const LARGE_WINDOW_TOKENS = 128_000;
export const MAX_MESSAGE_CHARS = 1_000_000;
export const STANDARD_MESSAGE_CHARS = 100_000;

// Per-message UTF-16 code units for persisted conversations. The context
// compiler independently budgets the UTF-8 prompt, history and output.
export function conversationMessageChars(contextWindow?: number): number {
    if (!contextWindow || contextWindow < LARGE_WINDOW_TOKENS) return STANDARD_MESSAGE_CHARS;
    return Math.min(contextWindow * 3, MAX_MESSAGE_CHARS);
}
