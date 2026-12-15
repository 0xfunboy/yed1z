import type { ConsultationPolicy, User } from '../contracts.ts';
import { notifyProjectMembers } from '../project-developers.ts';
import { consultationLimits, defaultConsultationPolicy, sameConsultationPolicy } from '../shared/consultation-policy.ts';
import type { Store } from '../store.ts';
import { assert, integer, now, object } from '../util.ts';

function validate(value: unknown): ConsultationPolicy {
    const input = object(value), { dataPolicy } = input;
    assert(Object.keys(input).length === 3 && input.maxCalls !== undefined && input.maxTokens !== undefined &&
        (dataPolicy === 'ask' || dataPolicy === 'local-only' || dataPolicy === 'cloud-allowed'),
        400, 'CONSULTATION', 'Specifica la destinazione dei dati e i due limiti per turno.');
    return {
        dataPolicy,
        maxCalls: integer(input.maxCalls, 0, 0, consultationLimits.maxCalls),
        maxTokens: integer(input.maxTokens, 0, 1, consultationLimits.maxTokens),
    };
}

export function changeConsultationPolicy(store: Store, userId: string, projectId: string, input: Record<string, unknown>) {
    const actor = store.require<User>('user', userId), project = store.projectFor(actor, projectId);
    assert(actor.role !== 'viewer' && actor.id === project.ownerId, 403, 'PROJECT_OWNER',
        'Solo il titolare del progetto può modificare i permessi di consultazione.');
    assert(Object.keys(input).length === 2, 400, 'CONSULTATION', 'Impostazioni delle consultazioni non valide.');
    const current = project.consultation ?? defaultConsultationPolicy, next = validate(input.policy);
    assert(sameConsultationPolicy(current, validate(input.expected)), 409, 'CONSULTATION_CHANGED',
        'Le impostazioni delle consultazioni sono cambiate. Riapri la finestra per verificarle.');
    if (!sameConsultationPolicy(current, next)) {
        store.put('project', { ...project, consultation: next, updatedAt: now() });
        notifyProjectMembers(store, actor, project, []);
    }
    return next;
}
