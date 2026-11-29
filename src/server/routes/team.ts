import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Catalog } from '../../catalog.ts';
import type { User } from '../../contracts.ts';
import type { Orchestrator } from '../../orchestrator.ts';
import { accessibleRun, assertRunRevision, replaceRunGrants, runAccessView } from '../../run-access.ts';
import type { Store } from '../../store.ts';
import { getTeamProfile, updateTeamProfile } from '../../team-profile.ts';
import { assert, integer } from '../../util.ts';
import { body, json } from '../http.ts';

interface TeamRoutes {
    store: Store; catalog: Catalog; orchestrator: Orchestrator;
    changed(user: User, projectId?: string): void;
}

/** Product team APIs share the coordinator's authority. A browser can select
 * registered identities and task IDs, never provide an executor or tool grant. */
export async function teamRoutes(context: TeamRoutes, req: IncomingMessage, res: ServerResponse, user: User, url: URL): Promise<boolean> {
    const parts = url.pathname.split('/').filter(Boolean), method = req.method;
    if (parts[0] !== 'api') return false;
    if (parts[1] === 'projects' && parts.length === 4 && parts[3] === 'team-profile') {
        if (method === 'GET') { json(res, 200, getTeamProfile(context.store, user, parts[2])); return true; }
        if (method === 'PUT') {
            const {expectedVersion, ...input} = await body(req);
            const profile = updateTeamProfile(context.catalog, user, parts[2], input, expectedVersion);
            context.changed(user, parts[2]); json(res, 200, profile); return true;
        }
    }
    if (parts[1] !== 'runs') return false;
    const runId = parts[2];
    if (parts.length === 4 && parts[3] === 'grants') {
        if (method === 'GET') { json(res, 200, runAccessView(context.store, user, runId)); return true; }
        if (method === 'PUT') { json(res, 200, replaceRunGrants(context.store, user, runId, await body(req))); return true; }
    }
    if (parts[3] !== 'tasks') return false;
    const page = () => ({cursor: url.searchParams.get('cursor') ?? undefined,
        limit: integer(url.searchParams.has('limit') ? Number(url.searchParams.get('limit')) : undefined, 24, 1, 100)});
    if (method === 'GET' && parts.length === 4) { json(res, 200, context.orchestrator.taskPage(user, runId, page())); return true; }
    const taskId = parts[4], action = parts[5];
    if (parts.length !== 6) return false;
    if (method === 'GET' && action === 'messages') { json(res, 200, context.orchestrator.taskMessages(user, runId, taskId, page())); return true; }
    if (method !== 'POST' || !['messages', 'delegate', 'cancel-branch'].includes(action)) return false;
    const {expectedUpdatedAt, ...input} = await body(req);
    assertRunRevision(accessibleRun(context.store, user, runId, 'steer'), user, expectedUpdatedAt);
    if (action === 'messages') {
        assert(!('senderTaskId' in input) && (!('recipientTaskId' in input) || input.recipientTaskId === taskId), 400, 'TASK_MESSAGE', 'Il mittente è l’operatore autenticato; il destinatario è il task selezionato.');
        json(res, 201, context.orchestrator.sendTaskMessage(user, runId, undefined, {...input, recipientTaskId: taskId}));
    } else if (action === 'delegate') json(res, 201, context.orchestrator.delegateTask(user, runId, taskId, input));
    else {
        assert(Object.keys(input).length === 0, 400, 'TASK_CONTROL', 'Annulla il ramo selezionato senza altri parametri.');
        json(res, 200, context.orchestrator.cancelTaskBranch(user, runId, taskId));
    }
    return true;
}
