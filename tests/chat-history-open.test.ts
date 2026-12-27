import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { archiveIndex, messagePage } from '../src/chat-archive.ts';
import { Store } from '../src/store.ts';
import { FixtureApi, now, setup } from './fixtures/control-room.ts';

async function openArchive(t: test.TestContext, native = false, split = false) {
  const directory = await mkdtemp(join(tmpdir(), 'yed1z-chat-open-'));
  const store = new Store(directory);
  t.after(async () => { store.close(); await rm(directory, { recursive:true, force:true }); });
  const reads: string[] = [];
  class ArchiveApi extends FixtureApi {
    windowedHistory = true;
    hold?: Promise<void>;
    override async request<T>(method: string, path: string, body?: unknown): Promise<T> {
      if (path.startsWith('/api/bootstrap?')) return { ...structuredClone(this.state), ...archiveIndex(store,this.state.user) } as T;
      const url = new URL(path,'https://portal.test');
      const match = /^\/api\/conversations\/([^/]+)\/window$/.exec(url.pathname);
      if (!match) return super.request<T>(method,path,body);
      const limit = url.searchParams.get('limit');
      const page = messagePage(store,this.state.user,match[1]!,url.searchParams.get('before'),limit === null ? undefined : Number(limit));
      reads.push(page.messages[0]!.id);
      await this.hold;
      return page as T;
    }
  }
  const api = new ArchiveApi();
  api.native = native;
  store.put('project',api.state.projects[0]!);
  // Two legacy entries hit the real archive byte ceiling. Projection removes
  // their padding before rendering, keeping the test independent of Markdown.
  const padding = split ? 'x'.repeat(540 * 1024) : undefined;
  for (const [id,length] of [['c1',24],['exact',10],['short',9],['extra',11]] as const) {
    store.put('conversation', { ...api.state.conversations[0]!, id, title:id,
      messages:Array.from({ length }, (_,i) => ({
        id:id+'-'+i, text:'Message '+i, role:i%2 ? 'assistant' : 'user', createdAt:now,
        thinking:i === 15 || i === 16 ? padding : undefined,
      })) });
  }
  const ui = await setup(t,api,undefined,'');
  const log = ui.root.querySelector<HTMLElement>('#messages')!;
  const rows = () => Array.from(log.querySelectorAll<HTMLElement>('[data-message-id]'));
  const ids = () => rows().map(row => row.dataset.messageId);
  const more = () => log.querySelector<HTMLButtonElement>('.history-more');
  // Model the scroll range including the button that disappears on the last page.
  const buttonHeight = () => more() ? 42 : 0;
  let top = 0;
  Object.defineProperties(log,{
    clientHeight:{value:230, configurable:true},
    scrollHeight:{get:() => buttonHeight()+rows().length*64},
    scrollTop:{get:() => top, set:(y:number) => { top = Math.max(0,Math.min(y,log.scrollHeight-log.clientHeight)); }},
  });
  const scrollUp = async () => {
    log.scrollTop = 0;
    log.dispatchEvent(new ui.dom.window.Event('scroll'));
    await ui.flush();
  };
  const home = () => { ui.click('#open-home'); ui.click('#native-start [data-start-project="p1"]'); };
  const select = async (id: string, fromHome = false) => {
    ui.click((fromHome ? '#home-history' : '#history') + ' [data-conversation-id="'+id+'"]');
    await ui.flush();
  };
  home();
  await select('c1',true);
  return { ...ui, api, reads, log, rows, ids, more, buttonHeight, scrollUp, select, home };
}

const range = (id: string, start: number, end: number) => Array.from({length:end-start},(_,i) => id+'-'+(start+i));

for (const native of [false,true]) test(`${native ? 'VS Code' : 'Web'} loads history only on request and reopens the same chat at its newest ten messages`, async t => {
  const f = await openArchive(t,native);
  const checkNewest = () => {
    assert.deepEqual(f.ids(),range('c1',14,24));
    assert.equal(f.log.scrollTop+f.log.clientHeight,f.log.scrollHeight);
  };
  checkNewest();
  for (const first of [14,4]) {
    const before = f.reads.length;
    await f.scrollUp();
    assert.equal(f.reads.length,before);
    const button = f.more()!;
    assert.equal(button,f.log.firstElementChild);
    assert.ok(!button.hidden && !button.disabled);
    assert.equal(button.getAttribute('aria-controls'),f.log.id);
    assert.equal(button.textContent?.trim(),'Carica i ' + Math.min(first,10) + ' messaggi precedenti');
    const anchor = f.rows()[0]!;
    anchor.getBoundingClientRect = () => {
      const top = f.buttonHeight()+f.rows().indexOf(anchor)*64-f.log.scrollTop;
      return { top,bottom:top+64 } as DOMRect;
    };
    const position = anchor.getBoundingClientRect().top;
    button.click();
    await f.flush();
    assert.deepEqual(f.ids(),range('c1',Math.max(0,first-10),24));
    assert.equal(anchor.getBoundingClientRect().top,position);
  }
  assert.deepEqual(f.reads,['c1-14','c1-4','c1-0']);
  assert.equal(f.more(),null);
  await f.scrollUp();
  await f.select('c1');
  checkNewest();
  await f.scrollUp();
  f.more()!.click();
  await f.flush();
  assert.equal(f.ids().length,20);
  f.home();
  await f.select('c1',true);
  checkNewest();
});

test('a late page cannot expand a later visit or move a different chat away from its last row', async t => {
  const f = await openArchive(t);
  await f.scrollUp();
  const gate = Promise.withResolvers<void>();
  t.after(gate.resolve);
  f.api.hold = gate.promise;
  const more = f.more()!;
  more.click();
  assert.ok(more.disabled);
  assert.equal(more.getAttribute('aria-busy'),'true');
  more.click();
  await f.flush();
  assert.deepEqual(f.reads,['c1-14','c1-4']);
  f.api.hold = undefined;
  await f.select('exact');
  gate.resolve();
  await f.flush();
  for (const [id,count] of [['exact',10],['short',9],['extra',11],['c1',24]] as const) {
    if (id !== 'exact') await f.select(id);
    assert.deepEqual(f.ids(),range(id,Math.max(0,count-10),count));
    assert.equal(!!f.more(),count>10);
    if (count === 11) assert.equal(f.more()!.textContent?.trim(),'Carica il messaggio precedente');
    assert.equal(f.log.scrollTop+f.log.clientHeight,f.log.scrollHeight);
  }
});

test('a byte-limited opening reads only the missing rows and leaves earlier history for the button', async t => {
  const f = await openArchive(t,false,true);
  assert.deepEqual(f.ids(),range('c1',14,24));
  assert.equal(f.log.scrollTop+f.log.clientHeight,f.log.scrollHeight);
  assert.deepEqual(f.reads,['c1-16','c1-14']);
  await f.scrollUp();
  f.more()!.click();
  await f.flush();
  assert.deepEqual(f.ids(),range('c1',4,24));
  assert.deepEqual(f.reads,['c1-16','c1-14','c1-4']);
});

test('a refresh keeps the earlier button in reach when a tall viewport nearly fits the entire page', async t => {
  const f = await openArchive(t);
  Object.defineProperty(f.log,'clientHeight',{value:f.log.scrollHeight-60});
  await f.scrollUp();
  const button = f.more()!;
  button.focus();
  await f.app.refresh();
  assert.equal(f.log.scrollTop,0);
  assert.equal(f.dom.window.document.activeElement,button);
  assert.deepEqual(f.reads,['c1-14']);
});
