import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import path from 'node:path';

function validWindow(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 128 && value <= 2_000_000;
}

export function advertisedWindow(row: Record<string, unknown>): number | undefined {
    return [row.contextWindow, row.context_window, row.maxContextTokens, row.contextLength, row.context_length,
        row.inputTokenLimit, row.max_input_tokens].find(validWindow);
}

// model/list can omit the default context window even when the official CLI
// has recorded it in its own local catalogue. Never infer it from another
// account, an upgrade, or max_context_window (an optional extended mode).
const MAX_CATALOG_BYTES = 4 * 1024 * 1024;
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;

function readWindows(base: string, accountId: string, now: number): Map<string, number> {
    const accounts = path.join(base, 'accounts'), directory = path.join(accounts, accountId);
    if (!/^[a-zA-Z0-9_-]+$/u.test(accountId) || !lstatSync(accounts).isDirectory() || !lstatSync(directory).isDirectory())
        return new Map();
    const fd = openSync(path.join(directory, 'models_cache.json'), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const stat = fstatSync(fd);
        if (!stat.isFile() || stat.size > MAX_CATALOG_BYTES || stat.nlink !== 1) return new Map();
        const buffer = Buffer.alloc(stat.size);
        if (readSync(fd, buffer) !== stat.size) return new Map();
        const data = JSON.parse(buffer.toString('utf8'));
        const age = now - Date.parse(data?.fetched_at);
        if (!Number.isFinite(age) || age < -60_000 || age > MAX_AGE || !Array.isArray(data.models) || data.models.length > 2000)
            return new Map();
        const windows = new Map<string, number>();
        for (const model of data.models) {
            if (typeof model?.slug !== 'string' || !validWindow(model.context_window)) continue;
            if (windows.has(model.slug)) return new Map();
            windows.set(model.slug, model.context_window);
        }
        return windows;
    } finally { closeSync(fd); }
}

/** Per coordinator. Retain only public model IDs and limits, including a short
 * negative cache so unavailable metadata cannot slow down every route lookup. */
export class CodexModelWindows {
    private readonly catalogs = new Map<string, { expires: number; windows: Map<string, number> }>();
    forModel(directory: string, accountId: string, model: string): number | undefined {
        const now = Date.now();
        const key = JSON.stringify([directory, accountId]);
        let cached = this.catalogs.get(key);
        if (!cached || now >= cached.expires) {
            let windows = new Map<string, number>();
            try { windows = readWindows(directory, accountId, now); } catch { /* Optional, never block discovery. */ }
            cached = { expires: now + 30_000, windows };
            this.catalogs.set(key, cached);
        }
        return cached.windows.get(model);
    }
}

/** Defaults for known Claude Code model IDs when the CLI omits metadata.
 * https://code.claude.com/docs/en/model-config#extended-context
 * A configured or observed limit always takes precedence. */
export function claudeDefaultWindow(model: string): number | undefined {
    if (/^claude-[a-z0-9-]+\[1m\]$/u.test(model)) return 1_000_000;
    if (/^claude-(?:(?:fable|opus|sonnet)-5(?:-\d+)?|haiku-5-5|opus-4-[78])$/u.test(model)) return 1_000_000;
    if (/^claude-(?:(?:opus|sonnet)-4(?:-[56])?|haiku-4-5)$/u.test(model)) return 200_000;
}
