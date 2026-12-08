import { translator } from './language.ts';
import type { RouteReadiness } from '../src/connection-types.ts';
import { ANTIGRAVITY_VERIFICATION_DETAIL } from '../src/shared/provider-status.ts';

export function readinessLabel(value?: RouteReadiness): string {
  if (!value) return 'Capacità da verificare';
  if (value.checks.chat.state === 'failed' && value.stage === 'catalog') return 'Catalogo disponibile · ultima risposta non riuscita';
  return { catalog: 'Catalogo verificato · risposta da provare', chat: 'Risposta verificata', tools: 'Risposta e strumenti verificati', unavailable: 'Collegamento da riparare', unknown: 'Capacità da verificare' }[value.stage];
}
export function readinessElement(document: Document, value: RouteReadiness): HTMLElement {
  const t = translator(document);
  const english = document.documentElement.lang === 'en';
  const details = document.createElement('details'); details.className = 'connection-readiness';
  const summary = document.createElement('summary');
  summary.textContent = english && value.checks.chat.state === 'failed' && value.stage === 'catalog' ? 'Catalogue available · last reply failed' : t(readinessLabel(value));
  details.append(summary);
  const labels: Record<keyof RouteReadiness['checks'], string> = { reachability: 'Servizio', identity: 'Accesso', catalog: 'Catalogo', chat: 'Risposta', tools: 'Strumenti', cancellation: 'Arresto del lavoro remoto', metrics: 'Metriche', readOnly: 'Sola lettura' };
  const status = { verified: 'Verificato', declared: 'Dichiarato', unknown: 'Da verificare', unavailable: 'Non disponibile', failed: 'Non riuscito' };
  for (const [key, check] of Object.entries(value.checks)) {
    const row = document.createElement('div'); row.className = 'readiness-check'; row.dataset.state = check.state;
    const title = document.createElement('strong'); title.textContent = t(labels[key as keyof typeof labels]);
    const state = document.createElement('span'); state.textContent = t(status[check.state]);
    const detail = document.createElement('small');
    detail.textContent = (english && check.detail === ANTIGRAVITY_VERIFICATION_DETAIL ? 'Google requires verification in the official Antigravity client.' : t(check.detail)) + (check.observedAt ? ` · ${new Date(check.observedAt).toLocaleString(document.documentElement.lang || 'it')}` : '');
    row.append(title, state, detail); details.append(row);
  }
  return details;
}
