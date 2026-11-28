import type { ChatContentPart, GenerationOptions, Message, ToolDefinition } from './adapters/vendor/core/types.ts';
import { assert, object, str } from './util.ts';

function imagePart(value: unknown): ChatContentPart {
    const image = object(value);
    const url = image.url;
    assert(typeof url === 'string', 400, 'IMAGE', 'Immagine senza dati.');
    const prefix = /^data:image\/(?:png|jpeg|webp|gif);base64,/i.exec(url)?.[0];
    assert(prefix, 400, 'IMAGE', 'Invia un’immagine PNG, JPEG, WebP o GIF in una data URL base64.');
    const encoded = url.slice(prefix.length);
    assert(/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) && encoded.length % 4 !== 1 &&
        (!encoded.endsWith('=') || encoded.length % 4 === 0), 400, 'IMAGE', 'Codifica base64 dell’immagine non valida.');
    const detail = image.detail;
    assert(detail === undefined || detail === 'auto' || detail === 'low' || detail === 'high', 400, 'IMAGE', 'Livello di dettaglio dell’immagine non valido.');
    return { type: 'image_url', image_url: detail === undefined ? { url } : { url, detail } };
}

function messageContent(value: unknown, role: Message['role'], maxChars: number): Pick<Message, 'content' | 'contentParts'> {
    if (value === null) return { content: '' };
    if (!Array.isArray(value)) return { content: str(value, 'Messaggio', maxChars, true) };
    const parts: ChatContentPart[] = value.map(raw => {
        const part = object(raw);
        if (part.type === 'text') return { type: 'text', text: str(part.text, 'Testo del messaggio', maxChars, true) };
        assert(part.type === 'image_url' && (role === 'user' || role === 'tool'), 400, 'CONTENT', 'Contenuto non supportato per questo ruolo.');
        return imagePart(part.image_url);
    });
    const content = str(parts.map(part => part.type === 'text' ? part.text : '').join(''), 'Messaggio', maxChars, true);
    return parts.some(part => part.type === 'image_url') ? { content, contentParts: parts } : { content };
}

const MAX_WIRE_MESSAGES = 200;

function wireRole(value: unknown): unknown {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>).role : undefined;
}

// Editors replay the whole thread on every turn, so an agent conversation always
// outgrows a fixed budget. Dropping the oldest exchanges keeps the thread alive;
// a hard error would kill it for every following message.
function trimMessages(raw: unknown[]): unknown[] {
    if (raw.length <= MAX_WIRE_MESSAGES) return raw;
    let head = 0;
    while (head < raw.length && (wireRole(raw[head]) === 'system' || wireRole(raw[head]) === 'developer')) head++;
    let cut = Math.max(head, raw.length - (MAX_WIRE_MESSAGES - head));
    // Tool results of a dropped assistant call would be orphaned at the front.
    while (cut < raw.length && wireRole(raw[cut]) === 'tool') cut++;
    if (cut >= raw.length) return raw;
    return [...raw.slice(0, head), ...raw.slice(cut)];
}

export function chatMessages(value: unknown, maxChars: number): Message[] {
    assert(Array.isArray(value), 400, 'MESSAGES', 'Messaggi non validi.');
    return trimMessages(value).map(raw => {
        const m = object(raw);
        const role = m.role === 'developer' ? 'system' : m.role;
        assert(role === 'system' || role === 'user' || role === 'assistant' || role === 'tool', 400, 'ROLE', 'Ruolo messaggio non valido.');
        const hasCalls = role === 'assistant' && Array.isArray(m.tool_calls) && m.tool_calls.length > 0;
        const message: Message = { role, ...messageContent(hasCalls ? m.content ?? null : m.content, role, maxChars) };
        if (role === 'tool') message.toolCallId = str(m.tool_call_id, 'Tool call ID', 200);
        if (m.tool_calls !== undefined) {
            assert(role === 'assistant' && Array.isArray(m.tool_calls) && m.tool_calls.length <= 128, 400, 'TOOLS', 'Tool calls non valide.');
            message.toolCalls = m.tool_calls.map(rawCall => {
                const call = object(rawCall);
                assert(call.type === undefined || call.type === 'function', 400, 'TOOLS', 'Tipo di tool call non supportato.');
                const fn = object(call.function);
                return { id: str(call.id, 'Call ID', 200), name: str(fn.name, 'Nome tool', 200), arguments: str(fn.arguments, 'Argomenti tool', maxChars, true) };
            });
        }
        if (m.reasoning_content != null) {
            assert(role === 'assistant', 400, 'REASONING', 'reasoning_content richiede un messaggio assistant.');
            message.reasoningContent = str(m.reasoning_content, 'Ragionamento', maxChars, true);
        }
        return message;
    });
}

export function chatTools(value: unknown): ToolDefinition[] {
    if (value === undefined) return [];
    assert(Array.isArray(value) && value.length <= 128, 400, 'TOOLS', 'Sono ammessi fino a 128 strumenti.');
    return value.map(raw => {
        const tool = object(raw);
        assert(tool.type === 'function', 400, 'TOOLS', 'Sono supportati function tools.');
        const fn = object(tool.function);
        const definition: ToolDefinition = {
            name: str(fn.name, 'Nome tool', 200),
            description: fn.description === undefined ? '' : str(fn.description, 'Descrizione tool', 100000, true),
            parameters: fn.parameters === undefined ? { type: 'object', properties: {} } : object(fn.parameters),
        };
        if (fn.strict != null) {
            assert(typeof fn.strict === 'boolean', 400, 'TOOLS', 'strict deve essere un booleano.');
            definition.strict = fn.strict;
        }
        return definition;
    });
}

export function generationOptions(input: Record<string, unknown>, tools: ToolDefinition[] = []): GenerationOptions {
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
    if (input.tool_choice != null) {
        const choice = input.tool_choice;
        if (choice === 'auto' || choice === 'none' || choice === 'required') {
            assert(choice !== 'required' || tools.length > 0, 400, 'TOOLS', 'tool_choice required richiede almeno uno strumento.');
            options.toolChoice = choice;
        } else {
            const spec = object(choice);
            assert(spec.type === 'function', 400, 'TOOLS', 'tool_choice non supportato.');
            const name = input.names instanceof Map
                ? (spec.namespace ? str(spec.namespace, 'Namespace') + '__' : '') + str(spec.name, 'Nome tool')
                : str(object(spec.function).name, 'Nome tool');
            assert(tools.some(tool => tool.name === name), 400, 'TOOLS', 'Lo strumento richiesto manca in tools.');
            options.toolChoice = { type: 'function', function: { name } };
        }
    }
    if (input.parallel_tool_calls != null) {
        assert(typeof input.parallel_tool_calls === 'boolean', 400, 'TOOLS', 'parallel_tool_calls deve essere un booleano.');
        options.parallelToolCalls = input.parallel_tool_calls;
    }
    return options;
}
