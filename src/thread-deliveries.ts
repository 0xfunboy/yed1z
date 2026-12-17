import { crc32 } from 'node:zlib';
import type { Artifact, Conversation, ConversationDeliveries, ConversationDeliveryFile, Run, User } from './contracts.ts';
import type { Knowledge } from './knowledge.ts';
import type { Store } from './store.ts';
import { assert, hash } from './util.ts';

function portableName(part: string): string {
    let name = part.normalize('NFKC').replace(/[\u0000-\u001f\u007f<>:"/\\|?*\u202a-\u202e\u2066-\u2069]/gu, '_').replace(/[ .]+$/u, '');
    if (!name || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(name)) name = '_' + name;
    return name;
}

/** Only assistant delivery receipts in the visible history establish membership.
 * This also respects the message boundary when a conversation has been branched. */
export function threadDeliveries(store: Store, user: User, conversationId: string): ConversationDeliveries {
    const conversation = store.own<Conversation>(user, 'conversation', conversationId);
    return conversationDeliveries(store, user, conversation);
}

export function conversationDeliveries(store: Store, user: User, conversation: Conversation): ConversationDeliveries {
    assert(conversation.ownerId === user.id, 404, 'NOT_FOUND', 'Conversazione non disponibile.');
    store.projectFor(user, conversation.projectId);
    const files: ConversationDeliveryFile[] = [];
    const seen = new Set<string>();
    const requests = new Set<string>();
    let unavailableCount = 0;
    let sequence = 0;
    for (const message of conversation.messages) {
        if (message.role === 'user') requests.add(message.id);
        if (message.role !== 'assistant' || !message.attachmentIds?.length || (message.status !== undefined && message.status !== 'complete')) continue;
        const manual = message.source === 'service' && !!message.deliveryForMessageId && requests.has(message.deliveryForMessageId);
        if (message.source === 'service' && !manual) continue; // A receipt lookup can repeat the same files.
        const run = !manual && message.runId ? store.get<Run>('run', message.runId) : undefined;
        if (!manual && (!run || run.mode !== 'mission' || run.ownerId !== user.id || run.projectId !== conversation.projectId || !requests.has(run.sourceMessageId ?? ''))) continue;
        const paths = new Map(run?.verification?.outputFiles?.map(file => [file.artifactId, file]));
        const group = String(++sequence).padStart(3, '0');
        const usedFiles = new Set<string>(), usedDirs = new Set<string>();
        for (const key of message.attachmentIds) {
            if (seen.has(key)) continue;
            const artifact = store.get<Artifact>('artifact', key);
            const output = paths.get(key);
            if (artifact && (artifact.ownerId !== user.id || artifact.projectId !== conversation.projectId)) continue;
            if (!artifact) { seen.add(key); unavailableCount++; continue; }
            if (manual ? artifact.kind !== 'attachment' : artifact.kind !== 'deliverable' || artifact.runId !== run?.id || output && output.sha256 !== artifact.sha256) continue;
            seen.add(key);
            const path = output?.path ?? artifact.path ?? artifact.name;
            const components = path.split('/').map(portableName);
            let archivePath = '';
            for (let version = 1; ; version++) {
                const prefix = version === 1 ? group : group + '-' + version;
                const parts = [prefix, ...components];
                archivePath = parts.join('/');
                const folded = archivePath.toLowerCase();
                const parents = parts.slice(1).map((_, index) => parts.slice(0, index + 1).join('/').toLowerCase());
                if (usedFiles.has(folded) || usedDirs.has(folded) || parents.some(parent => usedFiles.has(parent))) continue;
                usedFiles.add(folded);
                for (const parent of parents) usedDirs.add(parent);
                break;
            }
            files.push({ artifactId: key, path, archivePath, bytes: artifact.bytes, sha256: artifact.sha256, mime: artifact.mime,
                source: manual ? 'operator' : 'mission', messageId: message.id, ...(run ? { runId: run.id } : {}), createdAt: message.createdAt });
        }
    }
    return { conversationId: conversation.id, files, unavailableCount, revision: hash(JSON.stringify([conversation.id, files, unavailableCount])) };
}

/** ZIP32 STORE, UTF-8 names. Check every immutable blob before sending the HTTP headers. */
export function deliveryZip(knowledge: Knowledge, user: User, manifest: ConversationDeliveries): { chunks: Buffer[]; length: number } {
    assert(manifest.files.length > 0, 404, 'NO_DELIVERIES', 'Nessun file consegnato disponibile.');
    return zipEntries(manifest.files.map(entry=>{
        const { artifact, bytes } = knowledge.artifactBytes(user, entry.artifactId);
        assert(bytes.length === entry.bytes && artifact.sha256 === entry.sha256, 409, 'DELIVERY_INTEGRITY', 'Il file scaricato non coincide con la consegna.');
        return {archivePath:entry.archivePath,bytes};
    }));
}

export function zipEntries(files:readonly {archivePath:string;bytes:Buffer}[]) {
    const local: Buffer[] = [], central: Buffer[] = [];
    let offset = 0, directorySize = 0;
    for (const entry of files) {
        const bytes=entry.bytes;
        const name = Buffer.from(entry.archivePath, 'utf8');
        assert(name.length <= 0xffff, 413, 'ZIP_PATH', 'Nome del file troppo lungo.');
        const header = Buffer.alloc(30);
        header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x800, 6);
        header.writeUInt16LE(0x21, 12); // 1980-01-01 00:00, independent of the server time zone
        header.writeUInt32LE(crc32(bytes), 14); header.writeUInt32LE(bytes.length, 18); header.writeUInt32LE(bytes.length, 22);
        header.writeUInt16LE(name.length, 26);
        const directory = Buffer.alloc(46);
        directory.writeUInt32LE(0x02014b50); directory.writeUInt16LE(20, 4);
        header.copy(directory, 6, 4, 30); directory.writeUInt32LE(offset, 42);
        local.push(header, name, bytes); central.push(directory, name);
        offset += header.length + name.length + bytes.length;
        directorySize += directory.length + name.length;
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(directorySize, 12); end.writeUInt32LE(offset, 16);
    return { chunks: [...local, ...central, end], length: offset + directorySize + end.length };
}
