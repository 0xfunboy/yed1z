import type { GenerationOptions } from './adapters/vendor/core/types.ts';
import { assert, object, str } from './util.ts';

/** Only text is representable by the coordinator's HTTP inference adapters. */
export function chatContent(value: unknown, maxChars: number): string {
    if (value === null) return '';
    if (!Array.isArray(value)) return str(value, 'Messaggio', maxChars, true);
    const parts = value.map(raw => {
        const part = object(raw);
        assert(part.type === 'text', 400, 'CONTENT', 'La chat accetta parti di contenuto di tipo text.');
        return str(part.text, 'Testo del messaggio', maxChars, true);
    });
    return str(parts.join(''), 'Messaggio', maxChars, true);
}

export function generationOptions(input: Record<string, unknown>): GenerationOptions {
    const options: GenerationOptions = {};
    if (input.temperature != null) {
        assert(typeof input.temperature === 'number' && input.temperature >= 0 && input.temperature <= 2, 400, 'TEMPERATURE', 'temperature deve essere compreso tra 0 e 2.');
        options.temperature = input.temperature;
    }
    if (input.top_p != null) {
        assert(typeof input.top_p === 'number' && input.top_p >= 0 && input.top_p <= 1, 400, 'TOP_P', 'top_p deve essere compreso tra 0 e 1.');
        options.topP = input.top_p;
    }
    if (input.stop != null) {
        const sequences = Array.isArray(input.stop) ? input.stop : [input.stop];
        assert(sequences.length > 0 && sequences.length <= 4, 400, 'STOP', 'stop accetta da una a quattro sequenze di testo.');
        options.stop = sequences.map(sequence => {
            const text = str(sequence, 'Sequenza di stop', Number.MAX_SAFE_INTEGER, true);
            assert(text.length > 0, 400, 'STOP', 'Sequenza di stop vuota.');
            return text;
        });
    }
    const template = input.chat_template_kwargs == null ? {} : object(input.chat_template_kwargs);
    assert(Object.keys(template).every(k => k === 'enable_thinking' || k === 'reasoning_effort'), 400, 'TEMPLATE', 'Opzione chat_template_kwargs non supportata.');
    const thinking = template.enable_thinking ?? input.enable_thinking;
    if (thinking != null) {
        assert(typeof thinking === 'boolean', 400, 'TEMPLATE', 'enable_thinking deve essere un booleano.');
        options.enableThinking = thinking;
    }
    const effort = template.reasoning_effort ?? input.reasoning_effort;
    if (effort != null) {
        assert(typeof effort === 'string' && ['none','minimal','low','medium','high','xhigh','max'].includes(effort), 400, 'REASONING', 'reasoning_effort non supportato.');
        if (template.reasoning_effort != null) options.templateReasoningEffort = effort;
        else options.reasoningEffort = effort;
    }
    if (input.n != null) assert(input.n === 1, 400, 'CHOICES', 'Questo gateway restituisce una scelta per richiesta.');
    if (input.stream != null) assert(typeof input.stream === 'boolean', 400, 'STREAM', 'stream deve essere un booleano.');
    return options;
}
