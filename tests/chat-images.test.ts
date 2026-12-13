import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { FixtureApi, now, setup } from './fixtures/control-room.ts';
import { rasterBytes } from '../src/shared/attachment-formats.ts';

const content = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Uyy0oUAAAAASUVORK5CYII=';
const binary = Buffer.from(content, 'base64');
const file = { id: 'art_picture', kind: 'attachment', ownerId: 'u1', projectId: 'p1', name: 'screen one.png',
  createdAt: now, encoding: 'base64', mime: 'image/png', bytes: binary.length, sha256: createHash('sha256').update(binary).digest('hex') } as const;

class ImageApi extends FixtureApi {
  invalid = false;
  override async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (path !== '/api/artifacts/' + file.id) return super.request<T>(method, path, body);
    this.calls.push({method,path});
    if (this.invalid) return {...file, id:'other', content} as T;
    return {...file,content} as T;
  }
}

for (const native of [false,true]) test('chat previews only the current message’s image attachments and retains downloads in ' + (native ? 'VS Code' : 'Web'), async t => {
  const api = new ImageApi();
  api.native = native;
  api.state.artifacts.push(file, {...file,id:'other',name:'other.png'});
  const [user, answer] = api.state.conversations[0]!.messages;
  user!.attachmentIds = [file.id, 'doc1'];
  answer!.attachmentIds = [file.id];
  answer!.text = '![Result](./screen%20one.png) ![Other](artifact:other) ![Remote](https://example.test/other.png)';
  const { root, dom, app, flush } = await setup(t, api);
  await flush();
  const images = root.querySelectorAll<HTMLImageElement>('.message-image-preview img');
  assert.equal(images.length, 2);
  assert.ok(images[0]!.closest('.user .message-image-gallery'));
  assert.ok(root.querySelector('.user .message-attachments .context-chip'));
  assert.ok(images[1]!.closest('.assistant .message-body'));
  assert.equal(images[1]!.alt, 'Result');
  for (const image of images) assert.equal(image.src, 'data:image/png;base64,' + content);
  const card = images[1]!.closest<HTMLElement>('.message-image-preview')!;
  const open = card.querySelector<HTMLButtonElement>('.message-image-open')!;
  assert.ok(open.disabled);
  images[1]!.dispatchEvent(new dom.window.Event('load'));
  open.focus();
  answer!.text += ' Updated.';
  await app.refresh();
  assert.equal(dom.window.document.activeElement, open);
  assert.equal(api.calls.filter(c => c.path.startsWith('/api/artifacts/')).length, 2);
  open.click();
  const dialog = root.querySelector<HTMLDialogElement>('.message-image-dialog[open]')!;
  assert.equal(dialog.getAttribute('aria-label'), file.name);
  assert.equal(dialog.querySelector('img')?.src, images[1]!.src);
  dialog.querySelector<HTMLButtonElement>('.message-image-download')!.click();
  assert.deepEqual(api.downloads, [['/api/artifacts/art_picture/download', file.name]]);
  dialog.querySelector<HTMLButtonElement>('.message-image-close')!.click();
  assert.equal(dom.window.document.activeElement, open);
  open.click();
  api.state.artifacts = [];
  await app.refresh();
  assert.equal(root.querySelector('.message-image-dialog, .message-image-preview'), null);
});

test('preview rejects a mismatched reply and can retry a failed image without losing the download', async t => {
  const api = new ImageApi();
  api.invalid = true;
  api.state.artifacts.push(file);
  api.state.conversations[0]!.messages[1]!.attachmentIds = [file.id];
  const {root, flush, dom} = await setup(t, api);
  await flush();
  const card = root.querySelector<HTMLElement>('.message-image-preview')!;
  assert.equal(card.dataset.state, 'error');
  assert.equal(card.querySelector('img[src]'), null);
  assert.ok(card.querySelector('.message-image-download:enabled'));
  api.invalid = false;
  card.querySelector('button')!.click();
  await flush();
  assert.equal(card.querySelector('img')!.src, 'data:image/png;base64,' + content);
  card.querySelector('img')!.dispatchEvent(new dom.window.Event('error'));
  assert.equal(card.dataset.state, 'error');
});

test('only validated, bounded assistant raster embeds are shown and saved', async t => {
  const api = new ImageApi();
  api.native = true;
  const text = '![diagram](data:image/png;base64,' + content + ') ![wrong](data:image/gif;base64,' + content +
    ') ![bad](data:image/svg+xml;base64,PHN2Zy8+) ![bad](data:image/png;base64,PHN2Zy8+)';
  for (const message of api.state.conversations[0]!.messages) message.text = text;
  const {root,dom} = await setup(t, api);
  const image = root.querySelector<HTMLImageElement>('.assistant .message-body img')!;
  assert.equal(root.querySelectorAll('.message-body img').length,1);
  assert.equal(image.src,'data:image/png;base64,' + content);
  assert.ok(!root.querySelector('.assistant .message-body')!.textContent!.includes(content));
  image.dispatchEvent(new dom.window.Event('load'));
  root.querySelector<HTMLButtonElement>('.message-image-download')!.click();
  assert.deepEqual(api.saved, {name:'image-1.png',content});
  assert.equal(rasterBytes(content,'image/png',binary.length - 1),undefined);
  assert.equal(rasterBytes(content.slice(0,-2) + 'J=','image/png'),undefined);
});
