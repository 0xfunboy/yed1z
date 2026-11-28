import type { AccountRoutingPolicy } from './contracts.ts';
import { assert, integer, object } from './util.ts';

/** Apply a complete edit of one account/model policy after (re)reading the authorized route.
 * Provider measurements remain in Account.quota. The revision prevents two tabs overwriting an edit. */
export function updateAccountRoutingPolicy(current: AccountRoutingPolicy | undefined, raw: unknown, at = Date.now()): AccountRoutingPolicy {
    const input = object(raw);
    assert(Object.keys(input).every(k => ['priority','reservePercent','estimate','expectedRevision'].includes(k)) &&
        input.priority !== undefined && input.reservePercent !== undefined && Object.hasOwn(input,'estimate') && Number.isSafeInteger(input.expectedRevision),
        400,'MODEL_POLICY','Indica priorità, riserva, stima e revisione della configurazione.');
    const priority = integer(input.priority,50,0,100);
    const reservePercent = integer(input.reservePercent,0,0,99);
    let estimate: AccountRoutingPolicy['estimate'];
    if (input.estimate !== null) {
        const e = object(input.estimate);
        assert(Object.keys(e).every(k => ['remainingPercent','validUntil'].includes(k)) &&
            Number.isFinite(e.remainingPercent) && Number(e.remainingPercent) >= 0 && Number(e.remainingPercent) <= 100 &&
            typeof e.validUntil === 'string' && Number.isFinite(Date.parse(e.validUntil)),400,'QUOTA_ESTIMATE','Quota percentuale o data di scadenza non valida.');
        estimate = {remainingPercent:Number(e.remainingPercent),validUntil:new Date(e.validUntil).toISOString()};
    }
    const sameEstimate = current?.estimate?.remainingPercent === estimate?.remainingPercent && current?.estimate?.validUntil === estimate?.validUntil;
    if (current && sameEstimate && current.priority === priority && current.reservePercent === reservePercent) return current;
    assert((current?.revision ?? 0) === input.expectedRevision,409,'POLICY_CONFLICT','La configurazione è cambiata. Rileggi i valori prima di salvare.');
    assert(!estimate || sameEstimate || Date.parse(estimate.validUntil) > at,400,'QUOTA_ESTIMATE','La scadenza della nuova stima deve essere futura.');
    return {priority,reservePercent,...(estimate ? {estimate} : {}),revision:(current?.revision ?? 0)+1,updatedAt:new Date(at).toISOString()};
}
