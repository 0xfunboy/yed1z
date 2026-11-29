import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createNativeApi, type HostContext } from '../web/api.ts';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('native client preserves editor metadata separately from coordinator authority', t => {
  const dom = new JSDOM('<html lang="it"><body></body></html>');
  const sent: unknown[] = [], observed: HostContext[] = [];
  const api = createNativeApi(dom.window, { postMessage: value => sent.push(value) });
  t.after(() => { api.dispose?.(); dom.window.close(); });
  const unsubscribe = api.onHost!(value => observed.push(value));
  assert.deepEqual(sent, [{ type: 'host-context' }]);
  const metadata = {
    type: 'host-context', endpoint: 'https://gateway.test', host: 'Host remoto (ssh-remote)',
    scope: 'editor', machine: 'dev-one', remoteName: 'ssh-remote', workspace: 'Gateway',
    folders: [{ name: 'Gateway', path: '/home/team/Gateway', scheme: 'file' }],
  };
  dom.window.dispatchEvent(new dom.window.MessageEvent('message', { data: {
    ...metadata, targetId: 'not-an-authorized-target', canExecute: true,
  } }));
  const { type: _type, ...expected } = metadata;
  assert.deepEqual(observed, [expected]);
  assert.equal(sent.length, 1, 'Displaying editor metadata must not mutate or probe the coordinator.');
  const replayed: HostContext[] = [];
  api.onHost!(value => replayed.push(value));
  assert.deepEqual(replayed, [expected]);
  unsubscribe();
  dom.window.dispatchEvent(new dom.window.MessageEvent('message', { data: { ...metadata, folders: [] } }));
  assert.equal(observed.length, 1);
  assert.deepEqual(replayed.at(-1)?.folders, []);
});

test('native client accepts legacy editor hosts and drops malformed folder metadata', t => {
  const dom = new JSDOM('<body></body>');
  const observed: HostContext[] = [];
  const api = createNativeApi(dom.window, { postMessage() {} });
  t.after(() => { api.dispose?.(); dom.window.close(); });
  api.onHost!(value => observed.push(value));
  const emit = (data: unknown) => dom.window.dispatchEvent(new dom.window.MessageEvent('message', { data }));
  emit({ type: 'host-context', endpoint: 'https://gateway.test', host: 'Host locale', workspace: 'old-host' });
  assert.deepEqual(observed.at(-1), { endpoint: 'https://gateway.test', host: 'Host locale', workspace: 'old-host', scope: 'editor' });
  emit({ type: 'host-context', endpoint: 'https://gateway.test', host: 'Host locale', scope: 'executor', machine: {}, remoteName: 5, folders: [
    null, [], { name: 'No path' }, { name: 'Bad path', path: '/x\0y', scheme: 'file' },
    { name: 'Valid virtual', path: '/repository', scheme: 'github', secret: 'must-not-be-copied' },
  ] });
  assert.deepEqual(observed.at(-1), {
    endpoint: 'https://gateway.test', host: 'Host locale', scope: 'editor',
    folders: [{ name: 'Valid virtual', path: '/repository', scheme: 'github' }],
  });
  emit({ type: 'host-context', endpoint: {}, host: 'Host locale' });
  emit({ type: 'host-context', endpoint: 'https://gateway.test', host: '\0' });
  assert.equal(observed.length, 2);
});
