import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canVerifyWorkspacePaths, classifyRequest, requestsSoftwareDelivery, requestsWorkspaceChange } from '../src/intent.ts';
import { webSearchQuery } from '../src/shared/web-research.ts';

test('colloquial requests to create a folder go to the team; questions stay in chat', () => {
  for (const request of [
    'Ciao, mi fai una folder test qui? /home/operator/',
    'Buongiorno! Mi crei una cartella test?',
    'Could you create a folder named test?',
    'mkdir test'
  ]) {
    assert.equal(classifyRequest(request).mode, 'mission', request);
    assert.equal(classifyRequest(request, { mode: 'chat' }).service, 'delivery-guidance', request);
    assert.equal(requestsWorkspaceChange(request), true, request);
    assert.equal(requestsSoftwareDelivery(request), false, request);
  }
  for (const request of [
    'Ciao, come faccio a creare una cartella test?',
    'Hello, what does mkdir test do?',
    'Crea una cartella test, ma mostrami il comando solo in chat',
    'Spiega «mi fai una folder test?»'
  ]) assert.equal(classifyRequest(request).mode, 'chat', request);
});

test('Auto sends requests to produce working software to the team, independent of model', () => {
  for (const request of [
    'scrivi un sofware in C tipo minecraft',
    'Scrivimi un gioco in C tipo Minecraft!',
    'Puoi scrivere uno script di conversione?',
    'Vorrei sviluppare un sito per il negozio',
    'Could you write me a voxel game in C?',
    'Please create a Python package',
    'Modifica index.js per preservare le righe vuote',
    'Implementa la correzione definita nel Markdown nel solo index.js'
  ]) {
    assert.equal(requestsSoftwareDelivery(request), true, request);
    assert.equal(classifyRequest(request).mode, 'mission', request);
    assert.equal(classifyRequest(request, { attachmentCount: 1 }).mode, 'mission', request);
    assert.equal(classifyRequest(request, { mode: 'chat' }).service, 'delivery-guidance', request);
  }
});

test('Auto keeps questions, prose, snippets and requests for a chat answer in conversation', () => {
  for (const request of [
    'Come si scrive un gioco in C?',
    'How would you build a voxel game?',
    'Scrivi una poesia sul mare',
    'Scrivi un articolo sul software per videogiochi',
    'Scrivi qui in chat il codice del gioco',
    'Fammi vedere il codice del gioco',
    'Create an example of a game loop',
    'Write an example of a game loop',
    'Scrivi un programma ma mostrami solo il codice qui',
    'Crea un gioco, solo in chat',
    'Create a game, do not write any files'
  ]) {
    assert.equal(requestsSoftwareDelivery(request), false, request);
    assert.equal(classifyRequest(request).mode, 'chat', request);
  }
  assert.equal(classifyRequest('Scrivi una poesia', { mode: 'mission' }).mode, 'mission');
  assert.equal(requestsSoftwareDelivery('Esegui solo i test di index.js'), false);
});

test('delivery location questions read the conversation receipt without triggering a write', () => {
  for (const request of [
    'dove sta il minecraf che mi avevi promesso  ?',
    'Dove sono i file?',
    'Dov’è il progetto?',
    'Dove lo scarico?',
    'Where is the program you built?',
    'Where can I download the artifact?'
  ]) {
    assert.equal(requestsSoftwareDelivery(request), false, request);
    assert.equal(classifyRequest(request).service, 'delivery', request);
    assert.equal(classifyRequest(request, { mode: 'chat' }).service, 'delivery', request);
  }
  for (const request of ['Dove trovo il file di configurazione di Linux?', 'Where is Minecraft installed?', 'Dove sta Roma?']) {
    assert.equal(classifyRequest(request).kind, 'conversation', request);
  }
});

test('a search for documentation stays in chat while an explicit workspace objective keeps its workflow', () => {
  for (const prompt of ['Cerca sul web la documentazione OpenTelemetry', 'Fammi una ricerca sul web sulla documentazione OpenTelemetry', 'Esegui una ricerca sul web: OpenTelemetry']) {
    assert.equal(classifyRequest(prompt, { mode: 'auto' }).mode, 'chat', prompt);
    assert.equal(classifyRequest(prompt, { mode: 'chat' }).service, undefined, prompt);
  }
  const mixed = 'Fammi una ricerca sul web su OpenTelemetry e poi salva un file report.md nel workspace';
  assert.equal(classifyRequest(mixed, { mode: 'auto' }).mode, 'mission');
  assert.equal(classifyRequest(mixed, { mode: 'mission' }).mode, 'mission');
  assert.equal(requestsSoftwareDelivery(mixed), true);
});

test('research and delivery share the turn but give the public search only its subject', () => {
  for (const [request, query] of [
    ['Cerca sul web la documentazione OpenTelemetry, confronta le fonti e crea un report Markdown nel workspace.', 'la documentazione OpenTelemetry'],
    ['Cerca sul web React e Vue. Poi salva un report in report.md nella cartella di lavoro.', 'React e Vue'],
    ['Search the web for SQLite, compare the sources and write a Markdown report in the workspace.', 'SQLite'],
  ]) {
    assert.equal(webSearchQuery(request), query);
    assert.equal(classifyRequest(request).mode, 'mission');
    assert.equal(classifyRequest(request, { mode: 'chat' }).service, 'delivery-guidance');
    assert.equal(classifyRequest(request, { webSearch: false }).mode, 'mission');
    assert.equal(requestsSoftwareDelivery(request), true);
    assert.equal(canVerifyWorkspacePaths(request, {}), true);
    assert.equal(canVerifyWorkspacePaths(request, { workspaceIsolation: 'git-worktree' }), false);
  }
  const inline = 'Cerca sul web React e Vue, confronta le fonti e scrivi un esempio solo in chat.';
  assert.equal(webSearchQuery(inline), 'React e Vue');
  assert.equal(classifyRequest(inline).mode, 'chat');
  assert.equal(requestsSoftwareDelivery(inline), false);
});

test('project questions require a named file or an explicit location to open workspace tools', () => {
  for (const prompt of ['Explain the project', 'Spiegami il progetto', 'How does a workspace work?']) {
    assert.equal(classifyRequest(prompt, {mode:'chat'}).kind,'conversation',prompt);
  }
  for (const prompt of ['Explain package.json', 'Dove viene definita la funzione principale nel repo?', 'Where is the entry point in this project?']) {
    assert.equal(classifyRequest(prompt, {mode:'chat'}).workspaceInspection,true,prompt);
  }
});
