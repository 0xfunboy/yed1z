import type { IntelligentPolicy, RoutingPreferences, RoutingPreferencesInput, User } from './contracts.ts';
import type { Catalog } from './catalog.ts';
import { assert, integer, object, textList } from './util.ts';

import { defaultIntelligence } from './shared/intelligent.ts';

export function intelligence(value: unknown): IntelligentPolicy {
  const raw = object(value), defaults = defaultIntelligence();
  assert(Object.keys(raw).every(k => Object.hasOwn(defaults,k)),400,'ROUTING','Impostazione di orchestrazione sconosciuta.');
  const policy = {...defaults,...raw};
  assert(['balanced','prefer-local','local-only'].includes(policy.preference) &&
    [policy.saveQuota,policy.resume,policy.parallel,policy.switchModel,policy.compact].every(flag=>typeof flag==='boolean') &&
    Number.isInteger(policy.reservePercent) && policy.reservePercent>=0 && policy.reservePercent<=100 &&
    Number.isInteger(policy.reevaluateSeconds) && policy.reevaluateSeconds>=1 && policy.reevaluateSeconds<=120,
    400,'ROUTING','Impostazioni di orchestrazione non valide.');
  return policy;
}

export function routingPreferences(user: User, catalog: Catalog, value: unknown, defaults?: RoutingPreferences): RoutingPreferences {
  const input = value === undefined ? {} : object(value);
  const strategy = input.strategy ?? defaults?.strategy ?? 'auto';
  assert(strategy === 'auto' || strategy === 'pinned', 400, 'ROUTING', 'Strategia di routing non valida.');
  assert(input.intentRouting === undefined || typeof input.intentRouting === 'boolean', 400, 'ROUTING', 'La scelta automatica del modello richiede un valore booleano.');
  const intentRouting = input.intentRouting ?? (input.strategy === undefined ? defaults?.intentRouting : undefined);
  assert(intentRouting === undefined || (typeof intentRouting === 'boolean' && (!intentRouting || strategy === 'auto')), 400, 'ROUTING', 'La scelta per richiesta richiede il routing Auto.');
  const accountSelection = input.accountSelection ?? (input.strategy === undefined ? defaults?.accountSelection : undefined);
  assert(accountSelection === undefined || (accountSelection === 'same-model' && strategy === 'auto'), 400, 'ROUTING', 'La selezione automatica degli account richiede il routing Auto.');
  const waitOnly=input.waitOnly ?? (input.strategy===undefined ? defaults?.waitOnly : undefined);
  assert(waitOnly===undefined || typeof waitOnly==='boolean' && (!waitOnly || strategy==='pinned'),400,'ROUTING','Attesa non valida.');
  const intelligent = input.intelligent !== undefined ? intelligence(input.intelligent) :
      input.strategy === undefined && !accountSelection ? defaults?.intelligent : undefined;
  assert(!intelligent || strategy==='auto' && !accountSelection,400,'ROUTING','Seleziona un solo comportamento per il modello.');
  const explicitAlternatives = input.fallbackRouteIds !== undefined;
  const requestedAlternatives = [...new Set(explicitAlternatives ? textList(input.fallbackRouteIds, 32) : accountSelection ? [] : defaults?.fallbackRouteIds ?? [])];
  assert(!accountSelection || !requestedAlternatives.length, 400, 'ROUTING', 'La selezione del modello consente solo account dello stesso modello.');
  const visible = new Set(catalog.models(user).map(route => route.id));
  // A shared project may inherit its owner's private routes. They are not
  // authorized for a member and must not prevent that member's own chat.
  if (explicitAlternatives) assert(requestedAlternatives.every(routeId => visible.has(routeId)), 404, 'NOT_FOUND', 'Una delle alternative di routing non è disponibile per questo account.');
  const fallbackRouteIds = requestedAlternatives.filter(routeId => visible.has(routeId));
  const maxWaitMs = input.maxWaitMs === null ? undefined : input.maxWaitMs === undefined ? defaults?.maxWaitMs : integer(input.maxWaitMs, 8000, 0, 120000);
  const optimization = input.optimization === null ? undefined : input.optimization ?? defaults?.optimization;
  assert(optimization === undefined || ['ordered', 'least-cost', 'fastest'].includes(String(optimization)), 400, 'ROUTING', 'Ottimizzazione del routing non valida.');
  const inputTokensEstimate = input.inputTokensEstimate === null ? undefined : input.inputTokensEstimate === undefined ? defaults?.inputTokensEstimate : integer(input.inputTokensEstimate, 4096, 0, 10_000_000);
  const outputTokensEstimate = input.outputTokensEstimate === null ? undefined : input.outputTokensEstimate === undefined ? defaults?.outputTokensEstimate : integer(input.outputTokensEstimate, 1024, 0, 1_000_000);
  const minimumQualityTier = input.minimumQualityTier === null ? undefined : input.minimumQualityTier === undefined ? defaults?.minimumQualityTier : integer(input.minimumQualityTier, 0, 0, 10);
  return { strategy, fallbackRouteIds, ...(waitOnly && {waitOnly}), ...(intelligent && {intelligent}), ...(intentRouting === undefined ? {} : { intentRouting }), ...(accountSelection ? {accountSelection} : {}), ...(maxWaitMs === undefined ? {} : { maxWaitMs }),
    ...(optimization === undefined ? {} : { optimization: optimization as RoutingPreferences['optimization'] }),
    ...(inputTokensEstimate === undefined ? {} : { inputTokensEstimate }),
    ...(outputTokensEstimate === undefined ? {} : { outputTokensEstimate }),
    ...(minimumQualityTier === undefined ? {} : { minimumQualityTier }) };
}

/** Validate at the HTTP boundary without losing explicit resets before the
 * orchestrator merges the request with conversation/project defaults. */
export function routingInput(user: User, catalog: Catalog, value: unknown): RoutingPreferencesInput {
  const raw = object(value);
  const normalized = routingPreferences(user, catalog, raw);
  assert(raw.turnOnly===undefined || typeof raw.turnOnly==='boolean',400,'ROUTING','Durata della scelta non valida.');
  const input: Record<string, unknown> = raw.turnOnly ? {turnOnly:true} : {};
  for (const key of ['strategy','fallbackRouteIds','accountSelection','maxWaitMs','inputTokensEstimate','outputTokensEstimate','minimumQualityTier','optimization','intentRouting','intelligent','waitOnly'] as const) {
    // Preserve omission as inheritance; a partial reset must not introduce the
    // default Auto strategy or erase a project's existing authorized pool.
    if (raw[key] !== undefined) input[key] = raw[key] === null ? null : normalized[key];
  }
  return input as RoutingPreferencesInput;
}
