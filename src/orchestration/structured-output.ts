import { AppError, assert } from '../util.ts';
import { DEFAULT_LOGICAL_TASKS, MAX_LOGICAL_TASKS } from '../shared/turn-limits.ts';

export function canonicalToolArguments(value: string): Record<string, unknown> | undefined {
    try {
        const args: unknown = JSON.parse(value);
        if (!args || typeof args !== 'object' || Array.isArray(args)) return;
        return Object.fromEntries(Object.entries(args).sort(([a], [b]) => a.localeCompare(b)));
    } catch {
        return;
    }
}
function jsonObject(text: string): Record<string, unknown> { const start = text.indexOf('{'), end = text.lastIndexOf('}'); assert(start >= 0 && end >= start, 502, 'FORMAT', 'Risposta strutturata dell’agente non valida.'); try {
    const value = JSON.parse(text.slice(start, end + 1));
    assert(value && typeof value === 'object' && !Array.isArray(value), 502, 'FORMAT', 'JSON oggetto richiesto.');
    return value;
}
catch {
    throw new AppError(502, 'FORMAT', 'L’agente non ha restituito JSON valido.');
} }
export function parsePlan(text: string, options: { maxTasks?: number; roles?: import('../team-contracts.ts').RoleDefinition[] } = {}): Array<{
    modelKey?: string;
    assignedModel?: import('../contracts.ts').PlannedModel;
    id: string;
    title: string;
    role: 'researcher' | 'coder' | 'reviewer';
    roleId?: string;
    roleDefinition?: import('../team-contracts.ts').RoleDefinition;
    instruction: string;
    dependsOn: string[];
}> {
    const parsed = jsonObject(text);
    const maximum = Math.min(MAX_LOGICAL_TASKS, options.maxTasks ?? DEFAULT_LOGICAL_TASKS);
    assert(Array.isArray(parsed.tasks) && parsed.tasks.length > 0 && parsed.tasks.length <= maximum, 502, 'PLAN', `Piano con 1–${maximum} task richiesto.`);
    const tasks = parsed.tasks.map(raw => {
        const t = raw as Record<string,unknown>;
        const definition = options.roles?.find(role => role.id === t?.role);
        const validRole = options.roles ? !!definition : t?.role === 'researcher' || t?.role === 'coder';
        assert(t && typeof t === 'object' && typeof t.id === 'string' && /^[a-zA-Z0-9_-]{1,60}$/.test(t.id) && typeof t.title === 'string' && t.title.length <= 200 && typeof t.instruction === 'string' && t.instruction.length > 0 && t.instruction.length <= 12000 && validRole && Array.isArray(t.dependsOn) && t.dependsOn.every(d=>typeof d === 'string'),502,'PLAN','Task del piano non valido: controlla ID, ruolo offerto, titolo, istruzione e dependsOn.');
        assert(!['routeId','accountId','model','providerId','assignedModel','plannerModel'].some(k=>Object.hasOwn(t,k)) &&
            (t.modelKey === undefined || (typeof t.modelKey === 'string' && /^m_[a-f0-9]{24}$/.test(t.modelKey))),
            409,'PLAN_MODEL_DENIED','Il piano può scegliere solo la chiave modello offerta per il ruolo.');
        const role = definition ? definition.authority === 'write' ? 'coder' : definition.authority === 'review' ? 'reviewer' : 'researcher' : t.role as 'researcher' | 'coder';
        return {id:t.id,title:t.title,role:role as 'researcher'|'coder'|'reviewer',...(definition ? {roleId:definition.id,roleDefinition:structuredClone(definition)} : {}),instruction:t.instruction,dependsOn:t.dependsOn as string[],...(t.modelKey ? {modelKey:t.modelKey as string} : {})};
    });
    const ids = new Set(tasks.map(t => t.id));
    assert(ids.size === tasks.length && tasks.every(t => t.dependsOn.every(d => ids.has(d) && d !== t.id)), 502, 'PLAN', 'Dipendenze o ID non validi.');
    const done = new Set<string>();
    for (let n = 0; n < tasks.length; n++)
        for (const t of tasks)
            if (t.dependsOn.every(d => done.has(d)))
                done.add(t.id);
    assert(done.size === tasks.length, 502, 'PLAN', 'Il piano contiene un ciclo.');
    return tasks;
}
export interface ReviewAssessment {
    approved: boolean;
    issues: string[];
    summary: string;
    notes?: string[];
    methodCandidate?: {
        title: string;
        content: string;
    };
}

/** Decode the review without interpreting or changing its decision. Transport
 * decoders retain a contradictory decision for the bounded domain repair. */
export function parseReviewShape(text: string): ReviewAssessment {
    const r = jsonObject(text);
    const boundedList = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 30 &&
        value.every(item => typeof item === 'string' && item.length <= 2000);
    assert(Object.keys(r).every(key => ['approved', 'issues', 'summary', 'notes', 'methodCandidate'].includes(key)) &&
        typeof r.approved === 'boolean' && boundedList(r.issues) && typeof r.summary === 'string' && r.summary.length <= 20000 &&
        (r.notes === undefined || boundedList(r.notes)), 502, 'REVIEW', 'Revisione strutturata non valida.');
    const out: ReviewAssessment = { approved: r.approved, issues: [...r.issues], summary: r.summary,
        ...(r.notes !== undefined ? { notes: [...r.notes] } : {}) };
    if (r.methodCandidate !== undefined && r.methodCandidate !== null) {
        const method = r.methodCandidate;
        assert(typeof method === 'object' && !Array.isArray(method) &&
            Object.keys(method).every(key => ['title', 'content'].includes(key)), 502, 'REVIEW', 'Metodo della revisione non valido.');
        const m = method as Record<string, unknown>;
        assert(typeof m.title === 'string' && m.title.length <= 200 && typeof m.content === 'string' && m.content.length <= 10000,
            502, 'REVIEW', 'Metodo della revisione non valido.');
        out.methodCandidate = { title: m.title, content: m.content };
    }
    return out;
}

/** Issues are blockers; notes never decide approval. Contradictions require a
 * new explicit review decision and must not silently become success or failure. */
export function parseReview(text: string): ReviewAssessment {
    const assessment = parseReviewShape(text);
    assert(!(assessment.approved && assessment.issues.length), 502, 'REVIEW_DECISION_CONFLICT',
        'Decisione di revisione incoerente: approved=true richiede issues vuoto. Usa notes per osservazioni non bloccanti; un difetto bloccante richiede approved=false.');
    return assessment;
}
