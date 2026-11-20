import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyRequest, requestsSoftwareDelivery } from '../src/intent.ts';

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
