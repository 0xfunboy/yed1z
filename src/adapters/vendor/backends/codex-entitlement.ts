import { createHash } from 'node:crypto';
import { record } from './rpc.ts';

const personalPlans = new Set(['free', 'go', 'plus', 'pro', 'prolite']);
const missing = 'Codex non ha comunicato quota inclusa e saldo crediti verificabili. Riprova dopo l’aggiornamento dell’account.';
const creditsAvailable = 'Codex segnala crediti extra disponibili. L’uso incluso richiede saldo extra a zero e ricarica automatica disattivata.';

export type CodexIncludedUsage = { eligible: true } | { eligible: false; reason: string };

export function codexAccountIdentity(accountRead: unknown): string | undefined {
  const account = record(record(accountRead).account);
  const email = typeof account.email === 'string' ? account.email.trim().toLowerCase() : '';
  if (account.type === 'chatgpt' && email && email.length <= 320)
    return createHash('sha256').update(email).digest('hex');
}

export function codexIncludedUsage(accountRead: unknown, limits: unknown): CodexIncludedUsage {
  const account = record(record(accountRead).account);
  if (account.type !== 'chatgpt' || !personalPlans.has(String(account.planType)))
    return { eligible: false, reason: 'Accedi a Codex con un piano ChatGPT personale nel profilo ufficiale di YED1Z.' };

  const response = record(limits);
  const byLimit = record(response.rateLimitsByLimitId);
  const baseline = record(response.rateLimits ?? byLimit.codex);
  const credits = record(baseline.credits ?? record(byLimit.codex).credits);
  for (const observation of [credits, ...Object.values(byLimit).map(value => record(record(value).credits))]) {
    if (observation.hasCredits === true || observation.unlimited === true
      || (typeof observation.balance === 'string' && Number(observation.balance) > 0)) {
      return { eligible: false, reason: creditsAvailable };
    }
  }
  if (credits.hasCredits !== false || credits.unlimited !== false
    || (credits.balance != null && (typeof credits.balance !== 'string' || !/^0+(?:\.0+)?$/u.test(credits.balance))))
    return { eligible: false, reason: missing };
  if (baseline.planType != null && !personalPlans.has(String(baseline.planType)))
    return { eligible: false, reason: missing };

  const windows = [baseline.primary, baseline.secondary].filter(window => window != null).map(window => record(window).usedPercent);
  if (baseline.spendControlReached === true || typeof baseline.rateLimitReachedType === 'string'
    || windows.some(value => typeof value === 'number' && value >= 100)) {
    return { eligible: false, reason: 'La quota inclusa di Codex è esaurita. Attendi il ripristino indicato nell’account.' };
  }
  if (!windows.length || windows.some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0))
    return { eligible: false, reason: missing };
  return { eligible: true };
}
