import assert from 'node:assert/strict';
import test from 'node:test';
import { FixtureApi, setup } from './fixtures/control-room.ts';

for (const native of [false, true]) {
  test((native ? 'VS Code' : 'Web') + ' copies completed Markdown and individual code blocks byte for byte', async t => {
    const api = new FixtureApi();
    api.native = native;
    const copied: string[] = [];
    let deny = false;
    const write = async (text: string) => {
      if (deny) throw new Error('test clipboard permission denied');
      copied.push(text);
    };
    if (native) Object.assign(api, {copyText:write});

    const code = ['  const markup = "<b>&</b>";', '', '  ' + 'x'.repeat(2500)].join('\n');
    const second = '  echo second';
    const prefix = '## Risultato **verificato**\n\n```ts\n' + code;
    const tail = '\n```\n\n```sh\n' + second + '\n```\n';
    const message = api.state.conversations[0]!.messages[1]!;
    Object.assign(message, {text:prefix,status:'streaming'});
    const {root,app,flush} = await setup(t, api, win => {
      if (!native) Object.defineProperty(win.navigator, 'clipboard', {value:{writeText:write}});
    });

    const article = () => root.querySelector<HTMLElement>('[data-message-id="m2"]')!;
    const copyReply = () => article().querySelector<HTMLButtonElement>('.chat-message-copy');
    const blocks = () => [...article().querySelectorAll<HTMLButtonElement>('.message-code-tools button')];
    assert.equal(copyReply(), null);
    assert.deepEqual(blocks(), []);
    api.emit({type:'message.delta',data:{messageId:message.id,offset:prefix.length,delta:tail}});
    await new Promise(resolve => setTimeout(resolve,30));
    assert.equal(article().querySelectorAll('pre code').length,2);
    assert.equal(copyReply(), null);
    assert.deepEqual(blocks(), []);

    message.status = 'complete';
    message.text = prefix + tail;
    await app.refresh();
    assert.equal(blocks().length, 2);
    copyReply()!.click();
    blocks()[0]!.click();
    blocks()[1]!.click();
    await flush();
    assert.deepEqual(copied, [prefix+tail, code, second]);

    deny = true;
    blocks()[0]!.click();
    await flush();
    const banner = root.querySelector<HTMLElement>('#banner')!;
    assert.equal(banner.hidden, false);
    assert.match(banner.textContent!, /Appunti non disponibili/);
    assert.equal(blocks()[0]!.disabled, false);
    assert.deepEqual(copied, [prefix+tail, code, second]);
  });
}
