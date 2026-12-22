import type { CompletionRequest, CompletionResult, Message } from '../core/types.ts';
import { IncompleteStreamError } from './sse.ts';

export class ClaudeToolOutputLimit extends Error {}

type Json = Record<string, unknown>;
const object = (value: unknown): Json => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {};
const text = (value: unknown): string => typeof value === 'string' ? value : '';
const count = (value: unknown): number => Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : 0;

export function claudeBody(request: CompletionRequest, history: Message[]): Json {
    const system: string[] = [];
    const messages: Array<{ role: 'user' | 'assistant'; content: Json[] }> = [];
    for (const message of history) {
        if (message.role === 'system') { system.push(message.content); continue; }
        const role = message.role === 'assistant' ? 'assistant' : 'user';
        const parts = message.role === 'tool'
            ? [{ type: 'tool_result', tool_use_id: message.toolCallId, content: message.content }]
            : message.providerMetadata?.items ?? (message.contentParts ?? [{ type: 'text', text: message.content }]).map(part => {
                if (part.type === 'text') return { type: 'text', text: part.text };
                const url = part.image_url.url;
                const image = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=]+)$/u.exec(url);
                if (image) return { type: 'image', source: { type: 'base64', media_type: image[1], data: image[2] } };
                if (!url.startsWith('https://')) throw new Error('Claude richiede un’immagine HTTPS o base64 supportata.');
                return { type: 'image', source: { type: 'url', url } };
            }).filter(part => part.type !== 'text' || part.text);
        if (!parts.length) continue;
        const previous = messages.at(-1);
        if (previous?.role === role) previous.content.push(...parts);
        else messages.push({ role, content: [...parts] });
    }
    const profile = request.profile;
    const body: Json = { model: profile.model, stream: true, messages, max_tokens: profile.maxOutputTokens ?? 4096 };
    if (system.length) body.system = system.join('\n\n');
    if (request.tools.length) body.tools = request.tools.map(tool => ({ name: tool.name, description: tool.description, input_schema: tool.parameters }));
    if (profile.toolChoice && request.tools.length) body.tool_choice = typeof profile.toolChoice === 'string'
        ? { type: profile.toolChoice === 'required' ? 'any' : profile.toolChoice }
        : { type: 'tool', name: profile.toolChoice.function.name };
    // The coordinator validates the choice against this model's advertised levels.
    if (profile.reasoningEffort) {
        body.output_config = { effort: profile.reasoningEffort };
        if (profile.reasoningEffort !== 'none' && /^claude-(?:haiku-5|sonnet-(?:5|4-6)|opus-(?:5|4-[678]))(?:-|$)/u.test(profile.model))
            body.thinking = { type: 'adaptive' };
    }
    if (profile.stop) body.stop_sequences = profile.stop;
    return body;
}

export async function claudeStream(events: AsyncIterable<{ data: string }>, onText: (delta: string) => void, onReasoningActivity?: () => void, onProgress?: () => void): Promise<Json> {
    const blocks = new Map<number, Json>();
    const inputs = new Map<number, string>();
    const open = new Set<number>();
    let response: Json = {}, usage: Json = {}, bytes = 0;
    for await (const event of events) {
        bytes += Buffer.byteLength(event.data);
        if (bytes > 16 * 1024 * 1024) throw new Error('La risposta Claude supera 16 MiB.');
        const value = object(JSON.parse(event.data));
        if (value.type === 'error') throw new Error('Claude ha interrotto la risposta (' + text(object(value.error).type).slice(0, 100) + ').');
        if (value.type === 'message_start') {
            response = object(value.message);
            usage = object(response.usage);
        } else if (value.type === 'content_block_start') {
            const block = object(value.content_block), index = Number(value.index);
            if (!Number.isSafeInteger(index) || index < 0 || blocks.has(index)) throw new Error('Claude ha inviato un indice di blocco non valido.');
            open.add(index);
            if (block.type === 'thinking' || block.type === 'redacted_thinking') onReasoningActivity?.();
            if (block.type === 'tool_use' && text(block.name) || block.type === 'text' && text(block.text)) onProgress?.();
            blocks.set(index, { ...block });
            if (block.type === 'text' && text(block.text)) onText(text(block.text));
        } else if (value.type === 'content_block_delta') {
            const index = Number(value.index), block = blocks.get(index), delta = object(value.delta);
            if (!block || !open.has(index)) throw new Error('Claude ha inviato un frammento senza blocco.');
            if (delta.type === 'text_delta' && text(delta.text) || delta.type === 'thinking_delta' && text(delta.thinking) ||
                delta.type === 'input_json_delta' && text(delta.partial_json)) onProgress?.();
            if (delta.type === 'text_delta') {
                block.text = text(block.text) + text(delta.text);
                if (text(delta.text)) onText(text(delta.text));
            }
            if (delta.type === 'thinking_delta') block.thinking = text(block.thinking) + text(delta.thinking);
            if (delta.type === 'signature_delta') block.signature = text(block.signature) + text(delta.signature);
            if (delta.type === 'input_json_delta') inputs.set(index, (inputs.get(index) ?? '') + text(delta.partial_json));
        } else if (value.type === 'content_block_stop') {
            const index = Number(value.index);
            if (!open.delete(index)) throw new Error('Claude ha chiuso un blocco non aperto.');
            // Decode only after the terminal reason. A length stop can cut JSON
            // in the middle of a string even when the block has been closed.
        } else if (value.type === 'message_delta') {
            response = { ...response, ...object(value.delta) };
            usage = { ...usage, ...object(value.usage) };
        } else if (value.type === 'message_stop') {
            if (response.stop_reason==='max_tokens' && [...blocks.values()].some(block=>block.type==='tool_use'))
                throw new ClaudeToolOutputLimit();
            if (open.size) throw new Error('Claude ha terminato la risposta con blocchi incompleti.');
            for (const [index,input] of inputs) blocks.get(index)!.input = JSON.parse(input);
            return { ...response, usage, content: [...blocks.entries()].sort(([a],[b]) => a - b).map(([, block]) => block) };
        }
    }
    throw new IncompleteStreamError('Claude ha chiuso lo stream senza confermare la fine della risposta.');
}

export function claudeResult(value: unknown, request: CompletionRequest, url: URL, streamed = false): CompletionResult {
    const result = object(value), usage = object(result.usage);
    if (!Array.isArray(result.content) || typeof result.stop_reason !== 'string') throw new Error('Risposta Claude incompleta.');
    const blocks = result.content.map(object);
    if (!streamed && blocks.some(block => block.type === 'thinking' || block.type === 'redacted_thinking')) request.onReasoningActivity?.();
    const answer = blocks.filter(block => block.type === 'text').map(block => text(block.text)).join('');
    if (result.stop_reason==='max_tokens' && blocks.some(block=>block.type==='tool_use')) throw new ClaudeToolOutputLimit();
    const toolCalls = blocks.filter(block => block.type === 'tool_use').map(block => {
        if (!text(block.id) || !text(block.name) || !block.input || typeof block.input !== 'object' || Array.isArray(block.input))
            throw new Error('Claude ha restituito una chiamata incompleta.');
        return { id: text(block.id), name: text(block.name), arguments: JSON.stringify(block.input) };
    });
    if ((result.stop_reason === 'tool_use') !== Boolean(toolCalls.length) || new Set(toolCalls.map(call => call.id)).size !== toolCalls.length)
        throw new Error('Claude ha restituito chiamate incomplete o duplicate.');
    if (answer && !streamed) request.onText(answer);
    const cached = count(usage.cache_read_input_tokens);
    return {
        text: answer, toolCalls,
        finishReason: ({ end_turn: 'stop', stop_sequence: 'stop', max_tokens: 'length', tool_use: 'tool_calls', refusal: 'content_filter' } as Record<string, string>)[result.stop_reason] ?? result.stop_reason,
        ...(result.usage ? { usage: { inputTokens: count(usage.input_tokens) + count(usage.cache_creation_input_tokens) + cached,
            outputTokens: count(usage.output_tokens), cachedInputTokens: cached } } : {}),
        providerMetadata: { kind: 'anthropic', model: request.profile.model, profileId: request.profile.id, accountId: request.profile.accountId,
            endpoint: url.origin + url.pathname, items: blocks }
    };
}
