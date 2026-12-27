import { fullAccessGrants, nativeServerTurn, unattendedCommandTurn } from './full-access.ts';
import { turnAttachments } from './attachment-scope.ts';
import { checkTurnDestination } from './destination-precondition.ts';
import { isPrivateConversation } from './chat-archive.ts';
import type { Conversation, FollowupQueueView, Project, Run, User } from './contracts.ts';
import { MAX_MESSAGE_CHARS } from './message-limits.ts';
import type { Store } from './store.ts';
import type { WorkbenchServer } from './workbench-types.ts';
import { AppError, assert, hash, object, safeError, str, textList } from './util.ts';

type Body = Record<string, unknown>;
interface Entry {
    id: string;
    revision: number;
    body: Body;
    scope: string;
    guideRun?:string;
    canGuide?:true;
}
interface Queue {
    id: string;
    conversationId: string;
    ownerId: string;
    projectId: string;
    entries: Entry[];
    afterRunId?: string;
    paused?: string;
}
type Admit = (user: User, chatId: string, input: Body, commit: (run: Run) => void) => Promise<Run>;

const kind = 'followup-queue';
const receiptKind = 'followup-receipt';
const queueId = (chatId: string) => 'followup-queue:' + chatId;
const inactive = new Set(['failed', 'cancelled', 'paused', 'interrupted', 'blocked']);
const fields = ['text', 'mode', 'routeId', 'mediaModelId', 'routing', 'attachmentIds', 'permissions', 'fullAccessGrantId', 'maxIterations', 'maxParallel',
    'workspaceIsolation', 'useSelectedWorkspaceModel', 'webSearch', 'reasoningEffort', 'background', 'parentRunId', 'editorScope', 'expectedWorkspace'];

function requestDigest(body: Body): string {
    if (!body.editorScope) return hash(JSON.stringify(body));
    const { sessionId: _session, automaticTurn, ...destination } = object(body.editorScope);
    // A client retry may reconnect its editor window to the same directory.
    // Dispatch still validates the original live session bound to the queued turn.
    return hash(JSON.stringify({...body, editorScope:destination, ...(automaticTurn ? {automaticTurn:true} : {})}));
}

function requireManual(body: Body): void {
    if (body.editorScope) delete object(body.editorScope).automaticTurn;
    delete body.fullAccessGrantId;
    body.permissions = {write:false,commands:false,deploy:false};
}

function view(queue?: Queue): FollowupQueueView {
    return { items: (queue?.entries ?? []).map(({id, revision, body, guideRun, canGuide}) =>
        ({ id, revision, text: String(body.text).slice(0, 160),...(canGuide && {canGuide}),...(guideRun && {guideRun}) })), paused: queue?.paused };
}

export class FollowupQueues {
    private readonly store: Store;
    private readonly admit: Admit;
    private readonly definitionDigest: (project: Project) => string | undefined;
    private readonly active = new Map<string, Promise<void>>();
    private readonly dirty = new Set<string>();
    private closing = false;

    constructor(store: Store, admit: Admit, definitionDigest: (project: Project) => string | undefined) {
        this.store = store;
        this.admit = admit;
        this.definitionDigest = definitionDigest;
        for (const queue of store.all<Queue>(kind)) {
            if (queue.entries.length && !queue.paused) {
                queue.paused = 'Coordinator riavviato. Controlla il turno precedente e riprendi la coda.';
                store.put(kind, queue);
            }
        }
    }

    private authorize(user: User, chatId: string, write = true): Conversation {
        const chat = this.store.own<Conversation>(user, 'conversation', chatId);
        this.store.projectFor(user, chat.projectId);
        assert(!write || user.role !== 'viewer', 403, 'FORBIDDEN', 'Serve il permesso di inviare messaggi.');
        return chat;
    }

    private scope(user: User, chat: Conversation): string {
        assert(isPrivateConversation(this.store, chat.id), 409, 'QUEUE_PRIVATE', 'La coda è disponibile nelle conversazioni private.');
        const project = this.store.projectFor(user, chat.projectId);
        const serverId = chat.serverScope?.serverId ?? project.serverId;
        const server = serverId && this.store.get<WorkbenchServer>('workbench-server', serverId);
        return hash(JSON.stringify([server && [server.targetId, server.rootPath, server.defaultPath, server.observation?.machineIdentity,
            server.observation?.directoryIdentity], this.definitionDigest(project), project.serverDirectory, project.targetId, project.workspace, project.editorFolder,
            project.serverId, chat.serverScope, chat.editorChatFolder]));
    }

    private notify(queue: Queue): void {
        this.store.emit({ownerId: queue.ownerId, projectId: queue.projectId, type: 'state.changed'});
    }

    private save(queue: Queue): void {
        if (queue.entries.length) this.store.put(kind, queue);
        else this.store.remove(kind, queue.id);
    }

    summaries(user: User, projects: Set<string>): Record<string, FollowupQueueView> {
        const result: Record<string, FollowupQueueView> = {};
        const rows = this.store.db.prepare(`SELECT json_extract(q.data,'$.conversationId') AS chatId, q.project, json_extract(q.data,'$.paused') AS paused,
            json_extract(e.value,'$.id') AS entryId, json_extract(e.value,'$.revision') AS revision,
            json_extract(e.value,'$.guideRun') AS guideRun, json_extract(e.value,'$.canGuide') AS canGuide,
            substr(json_extract(e.value,'$.body.text'),1,160) AS preview
            FROM entities q, json_each(q.data,'$.entries') e WHERE q.kind=? AND q.owner=?
            ORDER BY q.id, CAST(e.key AS INTEGER)`).all(kind, user.id);
        for (const row of rows) {
            if (!projects.has(String(row.project))) continue;
            const queue = result[String(row.chatId)] ??= {items:[], ...(row.paused ? {paused:String(row.paused)} : {})};
            queue.items.push({id:String(row.entryId), revision:Number(row.revision), text:String(row.preview),...(row.guideRun ? {guideRun:String(row.guideRun)} : {}),...(row.canGuide ? {canGuide:true as const} : {})});
        }
        return result;
    }

    item(user: User, chatId: string, id: string) {
        this.authorize(user, chatId, false);
        const entry = this.store.get<Queue>(kind, queueId(chatId))?.entries.find(item => item.id === id);
        assert(entry, 404, 'QUEUE_CHANGED', 'Il messaggio è già partito o è stato rimosso.');
        return {id:entry.id, revision:entry.revision, text:String(entry.body.text)};
    }

    read(user: User, chatId: string): FollowupQueueView {
        this.authorize(user, chatId, false);
        return view(this.store.get<Queue>(kind, queueId(chatId)));
    }

    assertEmpty(user: User, chatId: string): void {
        this.authorize(user, chatId);
        assert(!this.store.get<Queue>(kind, queueId(chatId))?.entries.length, 409, 'QUEUE_PENDING', 'Sono presenti messaggi in coda. Accoda la richiesta o svuota la coda.');
    }

    enqueue(user: User, chatId: string, input: Body, fromBrowser = false): { queued: true; id: string } {
        const chat = this.authorize(user, chatId);
        const scope = this.scope(user, chat);
        const options = object(input.queue);
        const id = str(options.id, 'Identificativo messaggio', 100);
        assert(/^[a-zA-Z0-9_-]+$/u.test(id), 400, 'INVALID', 'Identificativo messaggio non valido.');
        str(input.text, 'Messaggio', MAX_MESSAGE_CHARS);
        if (input.mediaModelId !== undefined) str(input.mediaModelId, 'Generatore', 120);
        const attachments = input.attachmentIds === undefined ? [] : textList(input.attachmentIds, 12);
        const body = Object.fromEntries(fields.filter(key => input[key] !== undefined).map(key => [key, input[key]]));
        const digest = requestDigest(body), receiptId = 'followup-receipt:' + chatId + '/' + id;
        const previous = this.store.get<{digest:string}>(receiptKind, receiptId);
        if (previous) {
            assert(previous.digest === digest, 409, 'QUEUE_DUPLICATE', 'Identificativo già usato per un altro messaggio.');
            return {queued:true, id};
        }
        turnAttachments(this.store, user, chat, attachments);
        checkTurnDestination(this.store, user, chatId, input.expectedWorkspace, fromBrowser);
        let queue = this.store.get<Queue>(kind, queueId(chatId));
        let predecessor:Run|undefined;
        if (!queue) {
            predecessor = this.store.own<Run>(user, 'run', str(options.afterRunId, 'Turno precedente', 150));
            const lastTurn = chat.messages.findLast(message => message.role === 'user' && message.runId);
            assert(predecessor.conversationId === chatId && predecessor.mode === 'chat' &&
                (lastTurn?.runId === predecessor.id || !['succeeded','failed','cancelled'].includes(predecessor.status)),
                409, 'QUEUE_PREDECESSOR', 'Il turno è cambiato. Aggiorna la conversazione.');
            queue = {id:queueId(chatId), conversationId:chatId, ownerId:user.id, projectId:chat.projectId, entries:[], afterRunId:predecessor.id};
        }
        assert(queue.entries.length < 16, 409, 'QUEUE_FULL', 'La coda contiene già 16 messaggi.');
        const canGuide=!!input.queue && options.offerGuidance===true && !attachments.length && !body.editorScope &&
            !body.mediaModelId && !body.background && ['chat','auto'].includes(String(body.mode)) && String(body.text).length<=4000 &&
            this.compatibleGuidance(predecessor ?? (queue.afterRunId ? this.store.get<Run>('run',queue.afterRunId) : undefined),body);
        queue.entries.push({id, revision:1, body, scope,...(canGuide && {canGuide:true as const})});
        this.store.transaction(() => {
            this.store.put(receiptKind, {id:receiptId, conversationId:chatId, ownerId:user.id, projectId:chat.projectId, digest});
            this.store.put(kind, queue);
        });
        this.notify(queue);
        this.wake(chatId);
        return {queued:true, id};
    }

    change(user: User, chatId: string, id: string, input: Body, remove: boolean): void {
        this.authorize(user, chatId);
        const queue = this.store.require<Queue>(kind, queueId(chatId));
        const entry = queue.entries.find(entry => entry.id === id);
        assert(entry && entry.revision === input.revision, 409, 'QUEUE_CHANGED', 'Il messaggio è cambiato o è già partito.');
        if (!remove && typeof input.guideRun==='string') {
            assert(!queue.paused && queue.entries[0]===entry && entry.canGuide,409,'QUEUE_CHANGED','È possibile integrare solo il primo messaggio di testo in coda.');
            if (!input.guideRun) delete entry.guideRun;
            else {
                const run=this.store.own<Run>(user,'run',input.guideRun);
                assert(run.id===queue.afterRunId && this.eligible(run,entry),409,'QUEUE_CHANGED','Il turno è cambiato o non accetta istruzioni. Il messaggio resta in coda.');
                entry.guideRun=run.id;
            }
            entry.revision++;
        } else if (remove) queue.entries = queue.entries.filter(item => item !== entry);
        else {
            const text = str(input.text, 'Messaggio', MAX_MESSAGE_CHARS);
            if (text !== entry.body.text && (entry.body.fullAccessGrantId || entry.body.editorScope && object(entry.body.editorScope).automaticTurn)) {
                // Editing the queued request must not transfer its original local grant.
                requireManual(entry.body);
            }
            delete entry.guideRun;
            if(text.length>4000 || queue.afterRunId && !this.compatibleGuidance(this.store.get<Run>('run',queue.afterRunId),entry.body)) delete entry.canGuide;
            entry.body.text = text;
            entry.revision++;
        }
        this.save(queue);
        this.notify(queue);
        this.wake(chatId);
    }

    // The active execution target cannot change isolation during the turn.
    // Without the exact same explicit grant, keep the message as a follow-up.
    private compatibleGuidance(run:Run|undefined,body:Body) {
        if(run?.fullAccess?.serverExecution!=='native-v1' && !run?.fullAccess?.commandPolicy) return true;
        const permissions=body.permissions as Partial<Run['permissions']>|undefined;
        return body.fullAccessGrantId===run.fullAccess.grantId && permissions?.commands===true &&
            (!run.permissions.write || permissions.write===true) && !permissions.deploy;
    }

    private eligible(run:Run,entry:Entry) {
        const task=run.tasks.at(-1);
        if(run.fullAccess?.serverExecution==='native-v1' && (!this.compatibleGuidance(run,entry.body) ||
            !task || !run.spec?.targetId || !nativeServerTurn(this.store,run,task,run.spec.targetId))) return false;
        if(run.fullAccess?.commandPolicy && (!this.compatibleGuidance(run,entry.body) || !task ||
            !unattendedCommandTurn(this.store,run,task)))return false;
        return run.mode==='chat' && run.status==='executing' && !run.spec?.editorWorkspace && !run.spec?.editorChatFolder &&
            !run.spec?.terminal && !run.spec?.mediaRequest && !run.background &&
            (!entry.body.routeId || run.routeId===entry.body.routeId) &&
            (run.guidance??[]).reduce((n,g)=>n+g.text.length,0)+String(entry.body.text).length<=12000;
    }

    /** Consume the owner's explicit selection only at a quiescent tool boundary.
     * If no such boundary occurs the original request remains a normal follow-up. */
    takeGuidance(run:Run) {
        if(this.closing || run.mode!=='chat' || run.status!=='executing')return;
        const queue=this.store.get<Queue>(kind,queueId(run.conversationId));
        const first=queue?.entries[0];
        if(!queue || queue.paused || queue.ownerId!==run.ownerId || queue.projectId!==run.projectId ||
            queue.afterRunId!==run.id || !first?.canGuide || first.guideRun!==run.id || !this.eligible(run,first))return;
        const actor=this.store.require<User>('user',run.ownerId);
        const chat=this.authorize(actor,run.conversationId);
        if(first.scope!==this.scope(actor,chat))return;
        const note={id:first.id,text:String(first.body.text),createdAt:new Date().toISOString()};
        const guidance=[...(run.guidance??[]),note];
        // Only matching, separately authorized direct requests retain their
        // existing permissions. Never inherit an ordinary automatic approval.
        const permissions=run.fullAccess?.serverExecution==='native-v1' || run.fullAccess?.commandPolicy ? {...run.permissions,deploy:false} :
            {write:false,commands:false,deploy:false};
        this.store.transaction(()=>{
            queue.entries.shift();
            this.save(queue);
            this.store.put('run',{...run,permissions,guidance});
        });
        Object.assign(run,{permissions,guidance});
        this.notify(queue);
        return note;
    }

    resume(user: User, chatId: string): void {
        this.authorize(user, chatId);
        const queue = this.store.require<Queue>(kind, queueId(chatId));
        if (!queue.paused) return;
        const prior = queue.afterRunId && this.store.get<Run>('run', queue.afterRunId);
        assert((!queue.afterRunId || !!prior) && (!prior || prior.mode==='chat' && prior.status==='cancelled' ||
            !['interrupted','paused','blocked'].includes(prior.status) && !prior.operations?.some(op => op.state === 'uncertain')),
            409, 'QUEUE_PREDECESSOR', 'Concludi o annulla il turno precedente prima di riprendere la coda.');
        if (prior && ['failed','cancelled'].includes(prior.status)) delete queue.afterRunId;
        delete queue.paused;
        this.save(queue);
        this.notify(queue);
        this.wake(chatId);
    }

    wake(chatId: string): void {
        if (this.closing) return;
        if (this.active.has(chatId)) { this.dirty.add(chatId); return; }
        const work = Promise.resolve().then(() => this.dispatch(chatId)).finally(() => {
            this.active.delete(chatId);
            if (this.dirty.delete(chatId)) this.wake(chatId);
        });
        this.active.set(chatId, work);
    }

    private async dispatch(chatId: string): Promise<void> {
        const queue = this.store.get<Queue>(kind, queueId(chatId));
        const head = queue?.entries[0];
        if (!queue || !head || queue.paused || this.closing) return;
        try {
            if (queue.afterRunId) {
                const prior = this.store.get<Run>('run', queue.afterRunId);
                assert(prior && !inactive.has(prior.status) && !prior.operations?.some(op => op.state === 'uncertain'),
                    409, 'QUEUE_PREDECESSOR', 'Il turno precedente è stato sospeso o interrotto. Verificalo e riprendi la coda.');
                if (prior.status !== 'succeeded') return;
            }
            const actor = () => {
                const user = this.store.require<User>('user', queue.ownerId);
                const chat = this.authorize(user, chatId);
                assert(head.scope === this.scope(user, chat), 409, 'QUEUE_SCOPE', 'La destinazione è cambiata. Rimuovi e reinvia il messaggio per usare il nuovo percorso.');
                return user;
            };
            const user = actor();
            // Expiration during a long wait only removes autonomy. Never substitute a newer grant.
            if (head.body.fullAccessGrantId && !fullAccessGrants(this.store,user).some(grant =>
                grant.id===head.body.fullAccessGrantId && grant.conversationId===chatId)) {
                requireManual(head.body);
                this.save(queue);
            }
            const run = await this.admit(user, chatId, head.body, started => {
                const live = this.store.require<Queue>(kind, queueId(chatId));
                assert(!this.closing && !live.paused && live.entries[0]?.id === head.id && live.entries[0]?.revision === head.revision,
                    409, 'QUEUE_CHANGED', 'Il messaggio accodato è cambiato.');
                assert(actor().role === user.role, 409, 'QUEUE_AUTHORITY', 'I permessi sono cambiati. Controlla e riprendi la coda.');
                live.entries.shift();
                live.afterRunId = started.id;
                this.save(live);
            });
            this.notify(queue);
            if (run.status === 'succeeded') this.dirty.add(chatId);
        } catch (error) {
            const live = this.store.get<Queue>(kind, queueId(chatId));
            if (this.closing || !live || live.entries[0]?.id !== head.id || live.entries[0]?.revision !== head.revision ||
                error instanceof AppError && error.code === 'QUEUE_CHANGED') return;
            // Routing may have awaited a classifier after the first check.
            // Only a pre-commit grant rejection can re-enter admission. The
            // atomic commit removes the head, and we discard its grant once.
            if (error instanceof AppError && error.code === 'FULL_ACCESS_INVALID' && head.body.fullAccessGrantId) {
                requireManual(live.entries[0].body);
                this.save(live);
                this.dirty.add(chatId);
                return;
            }
            live.paused = safeError(error);
            this.save(live);
            this.notify(live);
        }
    }

    async close(): Promise<void> {
        this.closing = true;
        await Promise.allSettled(this.active.values());
    }
}
