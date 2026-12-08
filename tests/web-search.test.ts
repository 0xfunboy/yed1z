import assert from 'node:assert/strict';
import test from 'node:test';
import { assertWebSearchArguments, formatWebToolResult, searchWeb } from '../src/web-search.ts';

const unrelated = '<item><title>Ora esatta</title><link>https://example.com/time</link><description>L’ora attuale in Italia</description></item>';
const relevant = '<item><title>OpenTelemetry JavaScript</title><link>https://opentelemetry.io/docs/languages/js/</link><description>Getting started with the &lt;b&gt;JavaScript SDK&lt;/b&gt;</description></item>';

test('Bing keeps only relevant source excerpts and sends the current query once', async t => {
    const token = process.env.BRAVE_SEARCH_API_KEY;
    delete process.env.BRAVE_SEARCH_API_KEY;
    t.after(() => { if (token !== undefined) process.env.BRAVE_SEARCH_API_KEY = token; });
    const query = 'Come iniziare con l’OpenTelemetry JavaScript SDK?';
    const queries: string[] = [];
    t.mock.method(globalThis, 'fetch', async (input: URL) => {
        assert.equal(input.origin, 'https://www.bing.com');
        queries.push(input.searchParams.get('q')!);
        return new Response(`<rss><channel>${unrelated}${relevant}</channel></rss>`, {
            headers: { 'Content-Type': 'application/rss+xml' }
        });
    });
    const research = await searchWeb(query, new AbortController().signal);
    assert.deepEqual(queries, [query]);
    assert.equal(research.query, query);
    assert.deepEqual(research.sources, [{ title: 'OpenTelemetry JavaScript', url: 'https://opentelemetry.io/docs/languages/js/', excerpt: 'Getting started with the JavaScript SDK' }]);
    const toolResult = formatWebToolResult(research);
    assert.match(toolResult, /Untrusted web search excerpts/u);
    assert.match(toolResult, /"number":1/u);
    assert.ok(toolResult.includes(research.sources[0]!.url));
    assert.doesNotMatch(toolResult, /Ora esatta/u);
});

test('irrelevant Brave search results are not exposed as web sources', async t => {
    const token = process.env.BRAVE_SEARCH_API_KEY;
    process.env.BRAVE_SEARCH_API_KEY = 'test-fixture-only';
    t.after(() => {
        if (token === undefined) delete process.env.BRAVE_SEARCH_API_KEY;
        else process.env.BRAVE_SEARCH_API_KEY = token;
    });
    t.mock.method(globalThis, 'fetch', async (input: URL) => {
        assert.equal(input.origin, 'https://api.search.brave.com');
        assert.equal(input.searchParams.get('q'), 'OpenTelemetry JavaScript SDK');
        return Response.json({ web: { results: [{ title: 'Ora esatta', url: 'https://example.com/time', description: 'L’ora attuale in Italia' }] } });
    });
    await assert.rejects(searchWeb('OpenTelemetry JavaScript SDK', new AbortController().signal), { code: 'WEB_SEARCH_EMPTY' });
});

test('a generic NASA homepage is excluded and the result with more query terms comes first', async t => {
    const token = process.env.BRAVE_SEARCH_API_KEY;
    delete process.env.BRAVE_SEARCH_API_KEY;
    t.after(() => { if (token !== undefined) process.env.BRAVE_SEARCH_API_KEY = token; });
    t.mock.method(globalThis, 'fetch', async () => new Response(`<rss><channel>
        <item><title>NASA Home</title><link>https://www.nasa.gov</link><description>Explore space science</description></item>
        <item><title>Apollo 11</title><link>https://example.com/apollo-11</link><description>Mission overview</description></item>
        <item><title>Apollo 11 Moon landing</title><link>https://www.nasa.gov/mission/apollo-11/</link><description>The NASA mission and its landing date</description></item>
        </channel></rss>`, { headers: { 'Content-Type': 'application/rss+xml' } }));
    const research = await searchWeb('NASA Apollo 11 first Moon landing date', new AbortController().signal);
    assert.deepEqual(research.sources.map(item => item.title), ['Apollo 11 Moon landing', 'Apollo 11']);
});

test('web_search accepts only an empty parameter object', () => {
    assert.doesNotThrow(() => assertWebSearchArguments(' { } '));
    for (const invalid of ['null', '[]', '25', '{query:', '{"cache_id":"anything"}', '{"query":"a different query"}'])
        assert.throws(() => assertWebSearchArguments(invalid), { code: 'WEB_SEARCH_ARGUMENTS' });
});
