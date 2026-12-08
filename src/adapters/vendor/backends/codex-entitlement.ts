import { createHash } from 'node:crypto';
import { record } from './rpc.ts';

const personalPlans = new Set(['free', 'go', 'plus', 'pro', 'prolite']);
const missing = 'Codex non ha comunicato quota inclusa e saldo crediti verificabili. Riprova dopo l’aggiornamento dell’account.';
const creditsAvailable = 'Codex segnala crediti extra disponibili. L’uso incluso richiede saldo extra a zero e ricarica automatica disattivata.';

export type CodexIncludedUsage = { eligible: true } | { eligible: false; reason: string; quotaExhausted?: true };

export function codexAccountIdentity(accountRead: unknown): string | undefined {
  const account = record(record(accountRead).account);
  const email = typeof account.email === 'string' ? account.email.trim().toLowerCase() : '';
  if (account.type === 'chatgpt' && email && email.length <= 320)
    return createHash('sha256').update(email).digest('hex');
}

/** Dispatch reads the included-plan windows again immediately before opening a turn. */
export function codexQuotaReserveRemaining(limits: unknown, reserve: number, at = Date.now()): number | undefined {
  if (!Number.isFinite(reserve) || reserve <= 0) return;
  const response = record(limits);
  const baseline = record(response.rateLimits ?? record(response.rateLimitsByLimitId).codex);
  const current = [baseline.primary, baseline.secondary].map(record).flatMap(window => {
    const {usedPercent, resetsAt} = window;
    if (typeof usedPercent !== 'number' || !Number.isFinite(usedPercent) || usedPercent < 0 || usedPercent > 100) return [];
    if (resetsAt != null && (typeof resetsAt !== 'number' || !Number.isFinite(resetsAt) || resetsAt * 1000 <= at)) return [];
    return [100 - usedPercent];
  });
  const remaining = Math.min(...current);
  if (remaining <= reserve) return remaining;
}

export function codexIncludedUsage(accountRead: unknown, limits: unknown, extraCreditsAuthorized = false): CodexIncludedUsage {
  const account = record(record(accountRead).account);
  if (account.type !== 'chatgpt' || !personalPlans.has(String(account.planType)))
    return { eligible: false, reason: 'Accedi a Codex con un piano ChatGPT personale nel profilo ufficiale di YED1Z.' };

  const response = record(limits);
  const byLimit = record(response.rateLimitsByLimitId);
  const baseline = record(response.rateLimits ?? byLimit.codex);
  const credits = record(baseline.credits ?? record(byLimit.codex).credits);
  const hasExtraCredits = [credits, ...Object.values(byLimit).map(value => record(record(value).credits))].some(observation =>
    observation.hasCredits === true || observation.unlimited === true
    || (typeof observation.balance === 'string' && Number(observation.balance) > 0));
  if (hasExtraCredits && !extraCreditsAuthorized) return { eligible: false, reason: creditsAvailable };
  if (!hasExtraCredits && (credits.hasCredits !== false || credits.unlimited !== false
    || (credits.balance != null && (typeof credits.balance !== 'string' || !/^0+(?:\.0+)?$/u.test(credits.balance)))))
    return { eligible: false, reason: missing };
  if (baseline.planType != null && !personalPlans.has(String(baseline.planType)))
    return { eligible: false, reason: missing };

  const windows = [baseline.primary, baseline.secondary].filter(window => window != null).map(window => record(window).usedPercent);
  const confirmedExtraBalance = extraCreditsAuthorized && credits.hasCredits === true && credits.unlimited === false
    && typeof credits.balance === 'string' && /^\d+(?:\.\d+)?$/u.test(credits.balance)
    && Number.isFinite(Number(credits.balance)) && Number(credits.balance) > 0;
  if (baseline.spendControlReached === true || typeof baseline.rateLimitReachedType === 'string'
    || !confirmedExtraBalance && windows.some(value => typeof value === 'number' && value === 100)) {
    return { eligible: false, reason: 'La quota inclusa di Codex è esaurita. Attendi il ripristino indicato nell’account.', quotaExhausted: true };
  }
  if (!windows.length || windows.some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100))
    return { eligible: false, reason: missing };
  return { eligible: true };
}
