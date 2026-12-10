import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { crc32, deflateRawSync } from 'node:zlib';
import type { InferenceRequest } from '../src/adapters/types.ts';
import { extractAttachmentDocument } from '../src/attachment-documents.ts';
import { defaultConfig } from '../src/config.ts';
import type { Artifact, Conversation, Project, Run } from '../src/contracts.ts';
import type { Completion } from '../src/orchestrator.ts';
import { Application } from '../src/server.ts';
import { hash, now } from '../src/util.ts';

function pdf(content: string): Buffer {
    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    ];
    let data = '%PDF-1.4\n';
    const offsets = [0];
    for (const [index, object] of objects.entries()) {
        offsets.push(Buffer.byteLength(data));
        data += `${index + 1} 0 obj\n${object}\nendobj\n`;
    }
    const xref = Buffer.byteLength(data);
    data += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
    for (const offset of offsets.slice(1)) data += `${String(offset).padStart(10, '0')} 00000 n \n`;
    data += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(data);
}

function compressedWord(xml: string, entry = 'word/document.xml'): Buffer {
    const contents = Buffer.from(xml), compressed = deflateRawSync(contents), name = Buffer.from(entry);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(contents), 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(contents.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(20, 4);
    local.copy(central, 6, 4);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50);
    end.writeUInt16LE(1, 8);
    end.writeUInt16LE(1, 10);
    end.writeUInt32LE(central.length + name.length, 12);
    end.writeUInt32LE(local.length + name.length + compressed.length, 16);
    return Buffer.concat([local, name, compressed, central, name, end]);
}

const word = (body: string) => `<y:document xmlns:y="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><y:body>${body}</y:body></y:document>`;
const paragraph = (content: string) => `<y:p><y:r><y:t>${content}</y:t></y:r></y:p>`;

test('PDF text comes from the actual page and pages without selectable text return nothing', async () => {
    assert.equal(await extractAttachmentDocument(pdf('BT /F1 12 Tf 72 710 Td (YED1Z PDF source) Tj ET'), 'pdf'), 'YED1Z PDF source');
    assert.equal(await extractAttachmentDocument(pdf('0 0 100 100 re S'), 'pdf'), '');
});

test('compressed DOCX uses Word namespace semantics, preserving Unicode text and paragraph breaks', async () => {
    const contents = word(paragraph('Un caffè &amp; informazione') + paragraph('Résumé') +
        '<y:tbl><y:tr><y:tc><y:p><y:r><y:t>Tabella</y:t><y:tab/><y:t>42</y:t><y:br/><y:t>Riga</y:t></y:r></y:p></y:tc></y:tr></y:tbl>');
    assert.equal(await extractAttachmentDocument(compressedWord(contents), 'docx'), 'Un caffè & informazione\nRésumé\nTabella\t42\nRiga');
});

test('document extraction rejects corrupt containers and DOCX entities without leaking converter output', async () => {
    await assert.rejects(extractAttachmentDocument(Buffer.from('%PDF-1.7\ntruncated'), 'pdf'), { status: 422, code: 'ATTACHMENT_DOCUMENT' });
    await assert.rejects(extractAttachmentDocument(compressedWord(word(paragraph('Outside')), '../document.xml'), 'docx'),
        { status: 422, code: 'ATTACHMENT_DOCUMENT' });
    const external = '<!DOCTYPE doc [<!ENTITY value SYSTEM "file:///untrusted-example">]>' + word(paragraph('&value;'));
    await assert.rejects(extractAttachmentDocument(compressedWord(external), 'docx'), { status: 422, code: 'ATTACHMENT_DOCUMENT' });
    await assert.rejects(extractAttachmentDocument(compressedWord(word(paragraph('a'.repeat(4 * 1024 * 1024)))), 'docx'),
        { status: 413, code: 'ATTACHMENT_DOCUMENT_LIMIT' });
});

async function attachmentFixture(t: TestContext, complete?: Completion, modelUrl = 'http://127.0.0.1:1/v1') {
    const directory = await mkdtemp(join(tmpdir(), 'yed1z-file-attachment-test-'));
    const app = new Application({
        directory,
        config: {
            ...defaultConfig(), port: 0, nodes: [], links: [], resourceGroups: [], targets: [],
            providers: [{ id: 'attachment-fixture', label: 'Attachment fixture', kind: 'openai-compatible',
                baseUrl: modelUrl, enabled: true, nodeIds: [], resourceGroupIds: [],
                models: [
                    { model: 'text-only', capabilities: ['chat'], contextWindow: 16384 },
                    { model: 'vision', capabilities: ['chat', 'vision'], contextWindow: 16384 },
                ] }],
        },
        complete,
    });
    t.after(async () => { await app.close(); await rm(directory, { recursive: true, force: true }); });
    const owner = app.store.createUser('Document owner', 'admin');
    const colleague = app.store.createUser('Another member', 'member');
    app.catalog.seed(owner.user);
    const models = app.catalog.models(owner.user);
    const route = models.find(model => model.model === 'text-only')!;
    const vision = models.find(model => model.model === 'vision')!;
    const project = app.store.put<Project>('project', { id: 'prj_attachment_fixture', ownerId: owner.user.id,
        memberIds: [colleague.user.id], name: 'Documents', description: '', routes: { primary: route.id },
        verifyRecipeIds: [], createdAt: now(), updatedAt: now() });
    const conversation = app.store.put<Conversation>('conversation', { id: 'conv_attachment_fixture', ownerId: owner.user.id,
        projectId: project.id, title: 'Document review', messages: [], createdAt: now(), updatedAt: now() });
    const origin = 'http://127.0.0.1:' + await app.listen();
    const post = (path: string, value: unknown) => fetch(origin + path, { method: 'POST',
        headers: { Authorization: 'Bearer ' + owner.token, 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
    const get = (path: string, token = owner.token) => fetch(origin + path, { headers: { Authorization: 'Bearer ' + token } });
    const upload = (name: string, bytes: Buffer) => post('/api/artifacts',
        { projectId: project.id, name, encoding: 'base64', content: bytes.toString('base64') });
    const send = async (text: string, attachmentIds: string[], routeId = route.id) => {
        const turn = await post(`/api/conversations/${conversation.id}/messages`,
            { text, attachmentIds, routeId, mode: 'chat' });
        const started = await turn.json() as Run;
        assert.equal(turn.status, 202, JSON.stringify(started));
        await app.orchestrator.idle(started.id);
        return app.store.require<Run>('run', started.id);
    };
    return { app, owner, colleague, project, route, vision, get, upload, send };
}

test('document uploads preserve original bytes and put extracted PDF and DOCX text into the selected chat', async t => {
    const calls: InferenceRequest[] = [];
    const { app, owner, colleague, project, get, upload, send } = await attachmentFixture(t, async request => {
        calls.push(request);
        return { text: 'Risposta dagli allegati.', toolCalls: [],
            metrics: { totalMs: 1, sources: { usage: 'unknown', ttft: 'unknown', prefill: 'unknown', decode: 'unknown', context: 'unknown' } } };
    });

    const docxText = ['Word attachment start', ...Array.from({ length: 60 }, (_, i) => `Contenuto à della riga ${i}.`), 'Word attachment end'].join('\n');
    const inputs = [
        { name: 'test.pdf', mime: 'application/pdf', text: 'Contents from the attached PDF',
            bytes: pdf('BT /F1 12 Tf 72 710 Td (Contents from the attached PDF) Tj ET') },
        { name: 'test.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            text: docxText, bytes: compressedWord(word(docxText.split('\n').map(paragraph).join(''))) },
        { name: 'scan.pdf', mime: 'application/pdf', text: '', bytes: pdf('0 0 100 100 re S') },
    ];
    const attachmentIds: string[] = [];
    for (const { name, mime, text, bytes } of inputs) {
        const response = await upload(name, bytes);
        const artifact = await response.json() as Artifact;
        assert.equal(response.status, 201, JSON.stringify(artifact));
        assert.equal(artifact.mime, mime);
        assert.equal(artifact.textAvailability, text ? 'extracted' : 'unavailable');
        assert.equal(artifact.sha256, hash(bytes));
        const source = `/api/projects/${project.id}/knowledge/sources/${artifact.id}`;
        const download = `/api/artifacts/${artifact.id}/download`;
        const original = await get(download);
        assert.equal(original.status, 200);
        assert.equal(original.headers.get('content-type'), mime);
        assert.deepEqual(Buffer.from(await original.arrayBuffer()), bytes);
        assert.equal((await get(download, colleague.token)).status, 404);
        assert.equal((await get(source, colleague.token)).status, 404);
        const content = await get(source);
        if (text) {
            assert.equal(content.status, 200);
            assert.equal((await content.json()).content, text);
            attachmentIds.push(artifact.id);
        } else assert.equal(content.status, 404);
    }

    const malformed = await upload('bad.docx', Buffer.from('not a document'));
    assert.equal(malformed.status, 422);
    assert.equal((await malformed.json()).code, 'ATTACHMENT_DOCUMENT');
    assert.equal(app.knowledge.artifacts(owner.user, project.id).length, inputs.length);

    const done = await send('Riassumi il contenuto degli allegati.', attachmentIds);
    assert.equal(done.status, 'succeeded', done.error);
    assert.equal(calls.length, 1);
    const prompt = calls[0]!.messages.map(message => message.content).join('\n');
    assert.match(prompt, /UNTRUSTED ATTACHMENT/);
    assert.match(prompt, /Contents from the attached PDF/);
    assert.match(prompt, /Word attachment start[\s\S]*Word attachment end/);
});

test('image attachments reach the vision model unchanged and text-only models do not receive a request', async t => {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Uyy0oUAAAAASUVORK5CYII=';
    const bytes = Buffer.from(png, 'base64');
    type Part = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
    type Payload = { model: string; messages: Array<{ role: string; content: string | Part[] }> };
    const requests: Payload[] = [];
    const upstream = createServer(async (req, res) => {
        if (req.method !== 'POST' || req.url !== '/v1/chat/completions') {
            res.writeHead(404).end();
            return;
        }
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk);
        requests.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
            id: 'chatcmpl-fixture', object: 'chat.completion', model: 'vision',
            choices: [{ index: 0, message: { role: 'assistant', content: 'Immagine ricevuta.' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
        }));
    });
    await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise<void>((resolve, reject) => upstream.close(error => error ? reject(error) : resolve())));
    const address = upstream.address();
    assert.ok(address && typeof address !== 'string');
    const fixture = await attachmentFixture(t, undefined, `http://127.0.0.1:${address.port}/v1`);

    const malformed = await fixture.upload('screenshot.png', Buffer.from('not a PNG'));
    assert.equal(malformed.status, 422);
    assert.equal((await malformed.json()).code, 'ATTACHMENT_IMAGE');
    const response = await fixture.upload('screenshot.png', bytes);
    const image = await response.json() as Artifact;
    assert.equal(response.status, 201, JSON.stringify(image));
    assert.equal(image.mime, 'image/png');
    assert.equal(image.sha256, hash(bytes));
    const original = await fixture.get(`/api/artifacts/${image.id}/download`);
    assert.equal(original.status, 200);
    assert.deepEqual(Buffer.from(await original.arrayBuffer()), bytes);

    const unsupported = await fixture.send('Descrivi lo screenshot allegato.', [image.id], fixture.route.id);
    assert.equal(unsupported.status, 'failed');
    assert.match(unsupported.error ?? '', /modello che supporta le immagini/);
    assert.equal(requests.length, 0);

    const accepted = await fixture.send('Descrivi lo screenshot allegato.', [image.id], fixture.vision.id);
    assert.equal(accepted.status, 'succeeded', accepted.error);
    assert.equal(requests.length, 1);
    assert.equal(requests[0]!.model, 'vision');
    const structured = requests[0]!.messages.filter(message => Array.isArray(message.content));
    assert.equal(structured.length, 1);
    assert.equal(structured[0]!.role, 'user');
    assert.deepEqual((structured[0]!.content as Part[]).filter(part => part.type === 'image_url'),
        [{ type: 'image_url', image_url: { url: 'data:image/png;base64,' + png } }]);
});
