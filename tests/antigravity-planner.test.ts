import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { serialDeliveryPlan } from '../src/adapters/planner-policy.ts';
import type { InferenceResult } from '../src/adapters/types.ts';
import { defaultConfig } from '../src/config.ts';
import type { Conversation, Project, Run } from '../src/contracts.ts';
import { parsePlan } from '../src/orchestrator.ts';
import { Application } from '../src/server.ts';
import { id, now } from '../src/util.ts';

test('single-writer plan keeps the original goal and bounded repair feedback; explicitly different teamwork requires a capable planner', () => {
    for (const goal of ['scrivi un sofware in C tipo minecraft', 'Crea tre guide in Markdown']) {
        const [writer] = parsePlan(serialDeliveryPlan(goal, true, 'Aggiungi il documento mancante.'));
        assert.equal(writer.role, 'coder');
        assert.match(writer.instruction, /tutti i file/);
        assert.match(writer.instruction, /documento mancante/);
    }
    for (const goal of ['Crea il software con due coder', 'Usa un researcher e un coder per i file', 'Crea i documenti in parallelo', 'Crea un programma e pianifica con Flash']) {
        assert.throws(() => serialDeliveryPlan(goal, true, ''), { code: 'PLANNER_CAPABILITY' });
    }
    assert.throws(() => serialDeliveryPlan('Ispeziona il workspace', false, ''), { code: 'PLANNER_CAPABILITY' });
});

test('Antigravity delivery planning never starts ACP or consumes a model call; independent review and disk checks still gate the file', async t => {
    const root = await mkdtemp(path.join(tmpdir(), 'yed1z-planner-fixture-'));
    const workspace = path.join(root, 'work');
    await mkdir(workspace);
    const acp = path.join(root, 'unrestricted-acp');
    const sentinel = path.join(root, 'native-started');
    await writeFile(acp, '#!/bin/sh\ntouch "' + sentinel + '"\nexit 1\n', { mode: 0o700 });
    const roles: string[] = [];
    const config = defaultConfig();
    config.providers = [
        { id: 'native-flash', label: 'Flash', kind: 'antigravity', tag: 'remote', command: acp, enabled: true, nodeIds: [], resourceGroupIds: [], models: [{ model: 'flash', label: 'Flash', capabilities: ['chat', 'tools'] }] },
        { id: 'http-team', label: 'Coder e revisore', kind: 'openai-compatible', tag: 'remote', baseUrl: 'http://127.0.0.1:1/v1', enabled: true, nodeIds: [], resourceGroupIds: [], models: ['coder','reviewer'].map(model => ({ model, label: model, capabilities: ['chat','tools'] })) }
    ];
    config.targets = [{ id: 'disk', kind: 'local', workspaceRoot: workspace, commands: [{ id: 'verify', label: 'Read document', verification: true,
        argv: [process.execPath, '-e', 'if(require("fs").readFileSync("guida.md","utf8")!=="consegna")process.exit(1)'] }], deployments: [] }];
    const app = new Application({ config, directory: path.join(root, 'state'), complete: async req => {
        roles.push(req.model.id);
        const result: InferenceResult = { text: '', toolCalls: [], metrics: { totalMs: 1, sources: { usage: 'unknown', ttft: 'gateway', prefill: 'unknown', decode: 'unknown', context: 'unknown' } }, quota: { state:'unknown', source:'unknown', observedAt:now() } };
        if (req.model.id === 'reviewer') result.text = JSON.stringify({ approved: true, issues: [], summary: 'Reviewed.' });
        else if (req.model.id === 'coder' && !req.messages.some(message => message.role === 'tool')) result.toolCalls.push({ id: 'file', name: 'write_file', arguments: JSON.stringify({ path: 'guida.md', content: 'consegna' }) });
        else result.text = 'Documento prodotto.';
        return result;
    } });
    t.after(async () => { await app.close(); await rm(root, { recursive:true, force:true }); });
    const { user } = app.store.createUser('Operatore', 'admin');
    app.catalog.seed(user);
    const catalogued = app.catalog.models(user).find(route => route.model === 'flash')!;
    app.store.put('model', { ...catalogued, discoveryStatus: 'present', enabled: true });
    const routes = Object.fromEntries(app.catalog.models(user).map(route => [route.model, route.id]));
    const project: Project = { id: id('prj'), name: 'Piano', description: '', ownerId: user.id, memberIds: [], routes: { primary: routes.flash, coder: routes.coder, reviewer: routes.reviewer },
        targetId: 'disk', workspace: '.', verifyRecipeIds: ['verify'], createdAt: now(), updatedAt: now() };
    app.store.put('project', project);
    const conversation: Conversation = { id: id('conv'), ownerId: user.id, projectId: project.id, title: 'Consegna', messages: [], createdAt: now(), updatedAt: now() };
    app.store.put('conversation', conversation);
    const started = app.orchestrator.start(user, conversation.id, { routeId: routes.flash, text:'Crea il file guida.md con il testo consegna', mode:'auto', permissions:{ write:true }, maxIterations:1 });
    await app.orchestrator.idle(started.id);
    const run = app.store.require<Run>('run', started.id);
    assert.equal(run.status, 'succeeded', run.error);
    assert.deepEqual(roles, ['coder','coder','reviewer']);
    assert.equal(run.budget.callsUsed, roles.length);
    assert.equal(run.tasks[0].routeId, 'service');
    assert.equal(run.tasks[0].metrics, undefined);
    assert.deepEqual(run.verification?.outputFiles?.map(f => f.path), ['guida.md']);
    await assert.rejects(readFile(sentinel), { code:'ENOENT' });
});
