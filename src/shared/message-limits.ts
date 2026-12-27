export const LARGE_WINDOW_TOKENS = 128_000;
export const MAX_MESSAGE_CHARS = 1_000_000;
export const STANDARD_MESSAGE_CHARS = 100_000;
export const MESSAGE_PAGE_SIZE = 10;

type MessageRoute = { providerId: string; model: string; contextWindow?: number };

export function qualifiedQwenWindow(route: MessageRoute): number | undefined {
    if (route.providerId !== 'cuda-qwen4' || route.model !== 'qwen4-35b-a3b-uncensored-gpu') return undefined;
    const window = route.contextWindow;
    return window === 98_304 || window === 106_496 ? window : undefined;
}

// Per-message UTF-16 code units for persisted conversations. The context
// compiler independently budgets the UTF-8 prompt, history and output.
export function conversationMessageChars(route?: MessageRoute): number {
    if (!route?.contextWindow) return STANDARD_MESSAGE_CHARS;
    const { contextWindow } = route;
    if (contextWindow < LARGE_WINDOW_TOKENS && !qualifiedQwenWindow(route)) return STANDARD_MESSAGE_CHARS;
    return Math.min(contextWindow * 3, MAX_MESSAGE_CHARS);
}
