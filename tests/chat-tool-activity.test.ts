import assert from 'node:assert/strict';
import test from 'node:test';
import { FixtureApi, now, runFixture, setup } from './fixtures/control-room.ts';

const wire = '<tool_call>\n<function=web_search>\n<parameter=query>city gardens</parameter>\n</function>\n</tool_call>';

test('only bare legacy tool envelopes leave the local answer and clipboard', async t => {
  const api = new FixtureApi();
  const copied: string[] = [];
  Object.assign(api, {copyText: (text: string) => copied.push(text)});
  const conversation = api.state.conversations[0]!;
  conversation.messages[0]!.text = wire;
  const example = '```xml\n' + wire + '\n```';
  const answer = conversation.messages[1]!;
  Object.assign(answer, {status: 'complete', text: 'Esempio `<tool_call>`\n\n' + example + '\n\n' + wire + '\nConclusione', thinking: 'Private reasoning'});
  const {root, app} = await setup(t, api);
  const reply = () => root.querySelector<HTMLElement>('[data-message-id="m2"]')!;
  const body = () => reply().querySelector<HTMLElement>('.message-body')!;
  assert.match(root.querySelector('[data-message-id="m1"] .message-body')!.textContent!, /<function=web_search>/);
  assert.equal(body().querySelector('pre code')?.textContent, wire);
  assert.equal(body().querySelector('p code')?.textContent, '<tool_call>');
  assert.equal(body().textContent!.match(/<function=web_search>/g)?.length, 1);
  assert.match(body().textContent!, /Conclusione/);
  assert.match(body().textContent!, /formato testuale/);
  assert.doesNotMatch(reply().textContent!, /Private reasoning|Sintesi del ragionamento|Attività degli strumenti/);
  reply().querySelector<HTMLButtonElement>('.chat-message-copy')!.click();
  assert.equal(copied[0]?.match(/<function=web_search>/g)?.length, 1);
  assert.match(copied[0]!, /Conclusione/);
  assert.doesNotMatch(copied[0]!, /formato testuale/);

  answer.webResearch = {provider: 'Bing', observedAt: now, sources: [
    {title: 'Current time', url: 'https://clock.example/', excerpt: ''},
  ]};
  await app.refresh();
  assert.equal(reply().querySelector('.message-web-sources'), null);
  answer.text = '<tool_call>Descrizione di esempio</tool_call>';
  await app.refresh();
  assert.equal(body().textContent, answer.text);
  assert.match(reply().querySelector('.message-web-sources')!.textContent!, /Current time/);
  answer.text = wire;
  answer.routeId = 'remote';
  await app.refresh();
  assert.match(body().textContent!, /<function=web_search>/);
});

test('the chat shows observed tool state and sources without claiming private reasoning', async t => {
  const api = new FixtureApi();
  api.state.webSearchProvider = 'Brave';
  const chat = runFixture('executing');
  chat.mode = 'chat';
  chat.tasks = [chat.tasks[0]!];
  chat.tasks[0]!.actions = [{title: 'web_search', kind: 'tool', status: 'running'}];
  api.state.runs.push(chat);
  const answer = api.state.conversations[0]!.messages[1]!;
  Object.assign(answer, {runId: chat.id, text: '', status: 'streaming'});
  const {root, dom, app} = await setup(t, api);
  const reply = () => root.querySelector<HTMLElement>('[data-message-id="m2"]')!;
  const tools = () => reply().querySelector<HTMLDetailsElement>('.message-tool-activity')!;
  assert.match(reply().querySelector('.message-body')!.textContent!, /Ricerca sul web…/);
  assert.match(tools().textContent!, /Ricerca sul webIn corso/);
  assert.equal(tools().open, false);
  tools().open = true;
  tools().querySelector('summary')!.focus();

  chat.tasks[0]!.actions![0]!.status = 'succeeded';
  chat.webQuery = 'city gardens';
  chat.webResearch = {provider: 'Brave', observedAt: now, query: 'city gardens', sources: [
    {title: 'Garden', url: 'https://garden.example/', excerpt: 'A garden'},
    {title: 'Invalid source', url: 'javascript:alert(1)', excerpt: ''},
    {title: 'Private address', url: 'https://username:secret@invalid.example/', excerpt: ''},
  ]};
  await app.refresh();
  assert.match(tools().textContent!, /Completato/);
  assert.equal(tools().open, true);
  assert.equal(dom.window.document.activeElement, tools().querySelector('summary'));
  const sources = reply().querySelector<HTMLDetailsElement>('.message-web-sources')!;
  assert.equal(sources.open, false);
  assert.match(sources.textContent!, /Risultati della ricerca web · 1/);
  assert.equal(sources.querySelector('summary .web-source-provider')?.textContent, 'Brave');
  assert.equal(sources.querySelector('.web-source-query')?.textContent, 'city gardens');
  assert.equal(sources.querySelector('a')?.hostname, 'garden.example');
  assert.doesNotMatch(sources.textContent!, /Invalid source|Private address/);
  assert.equal(reply().querySelector('[data-trace-key^="summary-"]'), null);
  chat.webQuery = 'new topic';
  await app.refresh();
  assert.equal(reply().querySelector('.message-web-sources'), null);
});
