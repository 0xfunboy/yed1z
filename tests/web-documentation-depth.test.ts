import assert from 'node:assert/strict';
import test from 'node:test';
import { openWebSource, searchWeb } from '../src/web-search.ts';
import { publicDocumentTransport } from '../src/public-web-fetch.ts';

test.beforeEach(t => {
    t.mock.method(publicDocumentTransport, 'fetch', async (input: string | URL, signal: AbortSignal) => ({
        response: await fetch(input, {redirect:'error', signal, headers:{Accept:'text/html'}}), url:String(input),
    }));
});

const publisher = 'https://docs.robinhood.com/chain/';
const publisherPages = new Map([
    ['', '<h2>Predictable Transaction Ordering</h2><p>The sequencer receives transactions and orders them in arrival order.</p>'],
    ['connecting/', '<h2>Node access</h2><p>The node exposes standard access through JSON-RPC and WebSockets.</p>'],
    ['differences-from-ethereum/', '<h2>Architecture</h2><p>The chain publishes transaction data on Ethereum for data availability.</p>'],
    ['gas-and-fees/', '<h2>Gas</h2><p>The chain distinguishes execution fees from publication fees.</p>'],
    ['transaction-finality/', '<h2>Finality</h2><p>A sequencer confirmation and settlement in the parent chain are different stages.</p>' +
        '<table><tr><th>Stage</th><th>Meaning</th></tr><tr><td>Soft confirmation</td><td>Recorded by the sequencer</td></tr></table>'],
]);

test('a documentation follow-up retrieves allowlisted technical pages and section excerpts', async t => {
    const fetched: string[] = [];
    t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
        fetched.push(url);
        assert.equal(init.redirect, 'error');
        assert.ok(url.startsWith(publisher));
        const content = publisherPages.get(url.slice(publisher.length));
        assert.ok(content, 'Only the known publisher paths are eligible for a direct fetch');
        return new Response(`<html><head><title>Topic – Robinhood Chain Documentation</title>
            <meta name="description" content="Only an overview."></head><body>
            <article><nav><p>Unrelated navigation that mentions the sequencing model.</p></nav>
            <a href="https://unrelated.example/path">Unrelated</a>
            ${content}<pre>This is a code example, not a document passage.</pre></article></body></html>`,
        { headers:{'Content-Type':'text/html'} });
    });

    const query = 'la docs ufficiale di robinhood chain';
    const initial = await searchWeb(query, new AbortController().signal);
    assert.deepEqual(fetched, [publisher, publisher + 'connecting/']);
    assert.equal(initial.sources[0]?.excerpt, 'Only an overview.');
    fetched.length = 0;

    const followup = await searchWeb(query, new AbortController().signal, true);
    assert.equal(followup.provider, 'Documentation');
    assert.equal(followup.query, query);
    assert.deepEqual(fetched, [...publisherPages.keys()].map(path => publisher + path));
    assert.deepEqual(followup.sources.map(item => item.url), fetched);
    assert.match(followup.sources[0]!.excerpt, /Predictable Transaction Ordering.*orders them in arrival order/u);
    assert.match(followup.sources[4]!.excerpt, /Finality.*different stages/u);
    assert.match(followup.sources[4]!.excerpt, /Stage \| Meaning · Soft confirmation \| Recorded by the sequencer/u);
    assert.ok(followup.sources.every(item => item.retrieval === 'page' && item.excerpt.length <= 1400 && !/Unrelated navigation|code example/u.test(item.excerpt)));
    fetched.length = 0;
    const byReference = await searchWeb('the platform architecture', new AbortController().signal, true, [
        { title:'Developer reference', url:publisher + 'connecting/#networks', excerpt:'Old search snippet' },
    ]);
    assert.deepEqual(fetched, [...publisherPages.keys()].map(path => publisher + path));
    assert.match(byReference.sources[1]!.excerpt, /WebSockets/u);
});

test('a documentation follow-up cannot report the index entry as a page read', async t => {
    const previousKey = process.env.BRAVE_SEARCH_API_KEY;
    delete process.env.BRAVE_SEARCH_API_KEY;
    t.after(() => { if (previousKey !== undefined) process.env.BRAVE_SEARCH_API_KEY = previousKey; });
    t.mock.method(globalThis, 'fetch', async (input: URL) => {
        assert.equal(input.origin, 'https://html.duckduckgo.com');
        assert.equal(input.searchParams.get('q'), 'OpenTelemetry JavaScript documentation technical guide');
        return new Response('<a class="result__a" href="https://opentelemetry.io/docs/languages/js/">OpenTelemetry JavaScript guide</a>',
            { headers:{'Content-Type':'text/html'} });
    });
    const query = 'documentation for OpenTelemetry JavaScript';
    await assert.rejects(searchWeb(query, new AbortController().signal, true), {code:'WEB_SEARCH_PAGE_UNAVAILABLE'});
});

test('opening a documentation page requires readable body content', async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response(
        '<head><title>Robinhood Chain Documentation</title><meta name="description" content="Overview from metadata"></head><article></article>',
        {headers:{'Content-Type':'text/html'}}));
    await assert.rejects(openWebSource(publisher, new AbortController().signal), {code:'WEB_SOURCE_EMPTY'});
});
