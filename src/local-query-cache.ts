import { createHmac, randomBytes } from 'node:crypto';
import type { EmbedRequest, EmbeddingResult } from './adapters/types.ts';

type Invoke = NonNullable<EmbedRequest['invokeBatch']>;
type Entry = { vector: Float64Array; until: number; timer: NodeJS.Timeout };
const model = 'paraphrase-multilingual-MiniLM-L12-v2';
const ttlMs = 30_000;
const capacity = 96;

/** Cache only exact, unsplit Knowledge queries for this coordinator's local MiniLM.
 * Keep authorization, admission and quota accounting on the normal dispatch path. */
export class LocalQueryCache {
    readonly #entries = new Map<string, Entry>();
    readonly #key = randomBytes(32);

    wrap(request: EmbedRequest, invoke: Invoke, userId: string, routeId: string, queryProjectId?: string): Invoke {
        const { connection, texts, signal, maxEmbeddingChars } = request;
        if (!queryProjectId || !userId || !routeId || !connection.accountId ||
            connection.id !== 'local-encoder' || connection.kind !== 'openai-compatible' ||
            connection.baseUrl !== 'http://127.0.0.1:18462/v1' || connection.admissionOrigin ||
            request.model !== model || texts.length !== 1 || !texts[0] ||
            texts[0].length > Math.min(120, maxEmbeddingChars ?? 120)) return invoke;

        const digest = createHmac('sha256', this.#key).update(JSON.stringify([
            userId, queryProjectId, routeId, connection.accountId, maxEmbeddingChars, texts[0],
        ])).digest('hex');
        return async (tokens, send) => {
            let fresh: EmbeddingResult | undefined;
            const result = await invoke(tokens, async () => {
                signal.throwIfAborted();
                const hit = this.#entries.get(digest);
                if (hit && hit.until > performance.now()) {
                    this.#entries.delete(digest);
                    this.#entries.set(digest, hit);
                    return { model, dimensions: 384, vectors: [Array.from(hit.vector)], inputTokens: 0 };
                }
                if (hit) this.#forget(digest);
                fresh = await send();
                return fresh;
            });
            if (fresh === result && !signal.aborted && result.model === model && !result.quota &&
                result.dimensions === 384 && result.vectors.length === 1 &&
                result.vectors[0].length === 384 && result.vectors[0].every(Number.isFinite)) {
                this.#remember(digest, result.vectors[0]);
            }
            return result;
        };
    }

    #remember(digest: string, values: number[]): void {
        this.#forget(digest);
        if (this.#entries.size >= capacity) this.#forget(this.#entries.keys().next().value!);
        this.#entries.set(digest, {
            vector: Float64Array.from(values), until: performance.now() + ttlMs,
            timer: setTimeout(this.#forget.bind(this, digest), ttlMs).unref(),
        });
    }

    #forget(digest: string): void {
        const entry = this.#entries.get(digest);
        if (!entry) return;
        clearTimeout(entry.timer);
        entry.vector.fill(0);
        this.#entries.delete(digest);
    }

    clear(): void {
        for (const digest of this.#entries.keys()) this.#forget(digest);
    }
}
