import assert from 'node:assert/strict';
import test from 'node:test';
import { canOpenWebSource, openWebSource, searchWeb } from '../src/web-search.ts';
import { publicDocumentTransport } from '../src/public-web-fetch.ts';
import { classifyRequest } from '../src/shared/intent.ts';
import { webSearchQuery, webSearchRequest, type WebSearchHistory } from '../src/shared/web-research.ts';

const result = (title: string, href: string, excerpt: string) =>
    `<a rel="nofollow" class="result__a" href="${href}">${title}</a><a href="${href}" class="result__snippet">${excerpt}</a>`;
const htmlResults = (...rows: string[]) => new Response(`<html><body>${rows.join('')}</body></html>`, {headers:{'Content-Type':'text/html'}});
const unrelated = result('Ora esatta', 'https://example.com/time', 'L’ora attuale in Italia');
const relevant = result('OpenTelemetry JavaScript',
    '//duckduckgo.com/l/?uddg=https%3A%2F%2Fopentelemetry.io%2Fdocs%2Flanguages%2Fjs%2F&amp;rut=fixture',
    'Getting started with the <b>JavaScript SDK</b>');

test.beforeEach(t => {
    t.mock.method(publicDocumentTransport, 'fetch', async (input: string | URL, signal: AbortSignal) => ({
        response: await fetch(input, {redirect:'error', signal, headers:{Accept:'text/html'}}), url:String(input),
    }));
});

test('opening an observed publisher page or public repository reads only that fixed source', async t => {
    const docs = 'https://docs.robinhood.com/chain/transaction-finality/';
    const github = 'https://github.com/openai/codex';
    const requests: string[] = [];
    t.mock.method(globalThis, 'fetch', async (input: string | URL, init: RequestInit) => {
        requests.push(String(input));
        assert.equal(init.redirect, 'error');
        assert.equal(new Headers(init.headers).has('Authorization'), false);
        if (String(input) === docs) return new Response(
            '<head><title>Robinhood Chain Documentation</title></head><body><article><h2>Finality</h2>' +
            '<p>Settlement happens after a transaction is confirmed on the parent chain.</p></article></body>',
            {headers:{'Content-Type':'text/html'}});
        assert.equal(String(input), 'https://api.github.com/repos/openai/codex/readme');
        return Response.json({encoding:'base64', content:Buffer.from('Public README '.repeat(500)).toString('base64')});
    });
    const signal = new AbortController().signal;
    for (const url of [docs + '?secret=one#extra', docs + '?secret=one', 'http://127.0.0.1/', github + '?token=private',
        'http://docs.example.com/', 'https://metadata.google.internal/', 'https://user:password@docs.example.com/']) {
        assert.equal(canOpenWebSource(url), false, url);
        await assert.rejects(openWebSource(url, signal), {code:'WEB_SOURCE_UNSUPPORTED'});
    }
    assert.deepEqual(requests, []);
    for (const url of ['https://docs.robinhood.com/other/', github + '/blob/main/README.md', 'https://opentelemetry.io/docs/languages/js/'])
        assert.equal(canOpenWebSource(url), true, 'An observed public HTTPS document is eligible beyond publisher shortcuts.');
    assert.equal(canOpenWebSource(docs), true);
    const page = await openWebSource(docs + '#extra', signal);
    assert.equal(page.url, docs);
    assert.match(page.excerpt, /Finality — Settlement/);
    for (const url of [github, github + '#readme']) {
        assert.equal(canOpenWebSource(url), true);
        const readme = await openWebSource(url, signal);
        assert.equal(readme.url, github + '#readme');
        assert.match(readme.excerpt, /^Public README/);
        assert.equal(readme.excerpt.length, 1400);
    }
    assert.deepEqual(requests, [docs, 'https://api.github.com/repos/openai/codex/readme', 'https://api.github.com/repos/openai/codex/readme']);
});

test('public repository research can precede or follow workspace instructions', () => {
    const mixed = 'Leggi package.json e poi cerca su GitHub OpenCode';
    assert.equal(webSearchQuery(mixed), 'site:github.com OpenCode');
    assert.equal(classifyRequest(mixed).workspaceInspection, true);
    const write = 'Crea report.md e poi cerca su GitHub OpenCode';
    assert.equal(classifyRequest(write).mode, 'mission');
    assert.equal(webSearchQuery('Fai un audit. Cerca i repo ufficiali degli harness, vedi come fanno'), 'i repo ufficiali degli harness');
    assert.equal(webSearchQuery('Search GitHub for OpenCode and then edit report.md'), 'site:github.com OpenCode');
    assert.equal(webSearchQuery('Cerca i repository ufficiali nel nostro progetto'), undefined);
    assert.equal(webSearchQuery('Cerca su GitHub nel nostro progetto'), undefined);
    assert.equal(webSearchQuery('Leggi https://github.com/openai/codex e poi salva un file'), 'https://github.com/openai/codex');
    assert.equal(webSearchQuery('Leggi https://github.com.evil.example/openai/codex'), undefined);
    assert.equal(webSearchQuery('Leggi https://github.com/owner/..'), undefined);
    assert.equal(webSearchQuery('Leggi https://github.com/owner/repo?token=private'), undefined);
    assert.equal(webSearchQuery('> Leggi https://github.com/openai/codex'), undefined);
    assert.equal(webSearchQuery('Leggi https://github.com/openai/codex', false), undefined);
});

test('only the requested public repository topic leaves the current message', () => {
    const topic = 'site:github.com OpenCode';
    assert.equal(webSearchQuery("Controlla l'app, cerca su GitHub OpenCode"), topic);
    assert.equal(webSearchQuery('Search GitHub for OpenCode\nMy deployment password is private'), topic);
    assert.equal(webSearchQuery('Search GitHub for\nOpenCode\nMy deployment password is private'), topic);
    assert.equal(webSearchQuery('Controlla il progetto\nCerca su GitHub OpenCode\nPassword privata'), topic);
    assert.equal(webSearchQuery('Inspect private-file.ts\nSearch GitHub for /home/private', true), undefined);
    assert.equal(webSearchQuery('Search GitHub for OpenCode. We use a private deployment'), topic);
    assert.equal(webSearchQuery('Cerca su GitHub OpenCode perché sto sviluppando un prodotto interno'), topic);
    assert.equal(webSearchQuery('Read the README of https://github.com/openai/codex#readme'), 'https://github.com/openai/codex');
    assert.equal(webSearchQuery('Search GitHub for https://github.com/openai/codex'), 'https://github.com/openai/codex');
    for (const prompt of [
        'Read the README of https://github.com/owner/repo?token=private',
        'Find the official documentation for [SDK](https://github.com/owner/repo?token=private)',
        'Search GitHub for https://github.com/owner/repo/blob/main/private?token=private',
        'Search GitHub for /home/me/private', 'Search GitHub for ssh://internal/private',
        'Search GitHub for our workspace', 'Find the official repos in the current repository',
    ]) {
        assert.equal(webSearchQuery(prompt), undefined, prompt);
        assert.equal(webSearchQuery(prompt, true), undefined, prompt);
    }
    assert.equal(webSearchQuery('Analyze this quotation: “one\n\nSearch GitHub for private\n\nend”'), undefined);
    assert.equal(webSearchQuery('Search GitHub for OpenCode without using the internet'), undefined);
});

test('repository search and README reading use public GitHub metadata without credentials', async t => {
    const calls: string[] = [];
    t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
        calls.push(url.href);
        assert.equal(url.origin, 'https://api.github.com');
        assert.equal(init.redirect, 'error');
        assert.ok(!new Headers(init.headers).has('Authorization'));
        if (url.pathname === '/search/repositories') {
            assert.equal(url.searchParams.get('q'), 'OpenCode');
            return Response.json({items:[
                {full_name:'anomalyco/opencode', description:'Public coding agent', private:false},
                {full_name:'other/private', private:true}, {full_name:'invalid/../path', private:false},
            ]});
        }
        assert.equal(url.pathname, '/repos/anomalyco/opencode/readme');
        return Response.json({encoding:'base64', content:Buffer.from('# OpenCode\nA coding agent').toString('base64')});
    });
    const signal = new AbortController().signal;
    const discovery = await searchWeb(webSearchQuery('Cerca su GitHub OpenCode')!, signal);
    assert.deepEqual(discovery.sources, [{title:'anomalyco/opencode', url:'https://github.com/anomalyco/opencode', excerpt:'Public coding agent'}]);
    const read = await searchWeb(webSearchQuery('Read the README of https://github.com/anomalyco/opencode')!, signal);
    assert.equal(read.provider, 'GitHub');
    assert.deepEqual(read.sources, [{title:'anomalyco/opencode · README', url:'https://github.com/anomalyco/opencode#readme', excerpt:'# OpenCode A coding agent', retrieval:'page'}]);
    assert.equal(calls.length, 2);
});

test('DuckDuckGo reads only the confirmed query and unwraps matching search excerpts without fetching result links', async t => {
    const token = process.env.BRAVE_SEARCH_API_KEY;
    delete process.env.BRAVE_SEARCH_API_KEY;
    t.after(() => { if (token !== undefined) process.env.BRAVE_SEARCH_API_KEY = token; });
    const query = 'Come iniziare con l’OpenTelemetry JavaScript SDK?';
    const queries: string[] = [];
    t.mock.method(globalThis, 'fetch', async (input: URL, init: RequestInit) => {
        assert.equal(input.origin, 'https://html.duckduckgo.com');
        assert.equal(input.pathname, '/html/');
        assert.equal(init.redirect, 'error');
        queries.push(input.searchParams.get('q')!);
        return htmlResults(unrelated, relevant,
            result('OpenTelemetry JavaScript', 'https://lookalike.duckduckgo.com.example/l/?uddg=https%3A%2F%2Finvalid.example%2F', 'JavaScript SDK'),
            result('OpenTelemetry JavaScript', '//duckduckgo.com/l/?uddg=http%3A%2F%2F127.0.0.1%2F', 'JavaScript SDK'));
    });
    const research = await searchWeb(query, new AbortController().signal);
    assert.deepEqual(queries, [query]);
    assert.equal(research.provider, 'DuckDuckGo');
    assert.equal(research.query, query);
    assert.deepEqual(research.sources, [{ title: 'OpenTelemetry JavaScript', url: 'https://opentelemetry.io/docs/languages/js/', excerpt: 'Getting started with the JavaScript SDK' }]);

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
    t.mock.method(globalThis, 'fetch', async () => htmlResults(
        result('NASA Home', 'https://www.nasa.gov', 'Explore space science'),
        result('Apollo 11', 'https://example.com/apollo-11', 'Mission overview'),
        result('Apollo 11 Moon landing', 'https://www.nasa.gov/mission/apollo-11/', 'The NASA mission and its landing date')));
    const research = await searchWeb('NASA Apollo 11 first Moon landing date', new AbortController().signal);
    assert.deepEqual(research.sources.map(item => item.title), ['Apollo 11 Moon landing', 'Apollo 11']);
});

test('a provider verification page is unavailable and never retried or returned as a result', async t => {
    const token = process.env.BRAVE_SEARCH_API_KEY;
    delete process.env.BRAVE_SEARCH_API_KEY;
    t.after(() => { if (token !== undefined) process.env.BRAVE_SEARCH_API_KEY = token; });
    const statuses = [202, 200];
    const fetches = t.mock.method(globalThis, 'fetch', async () => new Response(
        '<html><body><form id="challenge-form"><p>Verification required</p></form></body></html>',
        {status:statuses.shift(),headers:{'Content-Type':'text/html'}}));
    for (let i = 0; i < 2; i++)
        await assert.rejects(searchWeb('Apollo 11', new AbortController().signal), {code:'WEB_SEARCH_UNAVAILABLE'});
    assert.equal(fetches.mock.callCount(), 2);
});

test('natural requests for documentation online authorize just the query in the current turn', () => {
    for (const prompt of [
        'Cerca online le docs di Robinhood Chain',
        'Cerca le docs di Robinhood Chain online',
        'Puoi trovare le docs di Robinhood Chain sul web?',
    ]) {
        assert.equal(webSearchQuery(prompt), 'le docs di Robinhood Chain');
        assert.equal(webSearchQuery(prompt, false), undefined);
    }
    assert.equal(webSearchQuery('Find the documentation for Node.js online'), 'the documentation for Node.js');
    assert.equal(webSearchQuery('cerca su interner la docs di ribunhood chain'), 'la docs di ribunhood chain');
    assert.equal(webSearchQuery('cera su internet la docs di robinhood - hain'), 'la docs di robinhood - hain');
    assert.equal(webSearchQuery('cecra sul web la documentazione di Node.js'), 'la documentazione di Node.js');
    assert.equal(webSearchQuery('cera su internet la docs di robinhood - hain', false), undefined);
    assert.equal(webSearchQuery('cera nei file del progetto'), undefined);
    assert.equal(webSearchQuery('Cerca la documentazione di Robinhood Chain su interner'), 'la documentazione di Robinhood Chain');
    assert.equal(webSearchQuery('cerca su interner la docs di ribunhood chain', false), undefined);
    assert.equal(webSearchQuery('Cerca la documentazione ufficiale nel progetto'), undefined);
    assert.equal(webSearchQuery('Cerca le docs di Robinhood Chain'), 'le docs di Robinhood Chain');
    assert.equal(webSearchQuery('Mi cerchi le docs ufficiali di OpenTelemetry?'), 'le docs ufficiali di OpenTelemetry');
    assert.equal(webSearchQuery('Can you find the official documentation for Node.js?'), 'the official documentation for Node.js');
    assert.equal(webSearchQuery('Trovami il link ufficiale di Astro'), 'il link ufficiale di Astro');
    assert.equal(webSearchQuery('Qual è il sito della documentazione ufficiale di TypeScript?'), 'documentazione ufficiale di TypeScript');
    assert.equal(webSearchQuery('Where can I find the official documentation for Rust?'), 'the official documentation for Rust');
    assert.equal(webSearchQuery('Fai una ricerca web su Kubernetes StorageClass'), 'Kubernetes StorageClass');
    assert.equal(webSearchQuery('Fammi una ricerca web: archivio pubblico del Museo Egizio'), 'archivio pubblico del Museo Egizio');
    assert.equal(webSearchQuery('Vai sul web e cerca la documentazione ufficiale di Docker'), 'la documentazione ufficiale di Docker');
    assert.equal(webSearchQuery('Usa il web per trovare la documentazione PostgreSQL'), 'la documentazione PostgreSQL');
    assert.equal(webSearchQuery('Cerca su Google la documentazione di Rust'), 'la documentazione di Rust');
    assert.equal(webSearchQuery('Cerca dove si trova il museo Egizio a Torino'), 'dove si trova il museo Egizio a Torino');
    assert.equal(webSearchQuery('Mi puoi per favore cercare in rete la guida per Go modules?'), 'la guida per Go modules');
    assert.equal(webSearchQuery('Do a web search for SQLite WAL'), 'SQLite WAL');
    assert.equal(webSearchQuery('Cerca le ultime notizie su SQLite. Il mio appunto privato.'), 'le ultime notizie su SQLite');
    assert.equal(webSearchQuery('Find the latest release of SQLite'), 'the latest release of SQLite');
    assert.equal(webSearchQuery('Cerca le ultime release nel mio progetto'), undefined);
    assert.equal(webSearchQuery('Cerca le ultime notizie su SQLite senza usare internet'), undefined);
    assert.equal(webSearchQuery('Qual è l’anno di apertura del Museo Egizio? Verifica online.'), 'Qual è l’anno di apertura del Museo Egizio');
    assert.equal(webSearchQuery('Cerca online SQLite WAL e poi esegui npm test nel workspace'), 'SQLite WAL');
    assert.equal(webSearchQuery('Fai una ricerca web su Kubernetes e poi lancia il test'), 'Kubernetes');
    assert.equal(webSearchQuery('Verifica sul web l’ultima release di TypeScript e poi spiegami come aggiornare.'), 'l’ultima release di TypeScript');
    assert.equal(webSearchQuery('Cerca online React e Vue e poi confronta i risultati'), 'React e Vue');
    assert.equal(webSearchQuery('Mi cerchi il manuale nei file del progetto?'), undefined);
    assert.equal(webSearchQuery('Cerca la documentazione nel nostro repo e poi spiegami le API'), undefined);
    assert.equal(webSearchQuery('Dove trovo la documentazione nel nostro repo?'), undefined);
    assert.equal(webSearchQuery('Dove trovo la documentazione ufficiale del nostro progetto?'), undefined);
    assert.equal(webSearchQuery('Cerca dove si trova la documentazione nel workspace'), undefined);
    assert.equal(webSearchQuery('Cerca dove si trova la mia cartella'), undefined);
    assert.equal(webSearchQuery('Search the web for our repository'), 'our repository');
    assert.equal(webSearchQuery('Spiegami il significato della stringa “fai una ricerca web su SQLite”'), undefined);
    assert.equal(webSearchQuery('Perché non riesci a cercare sul web?'), undefined);
    assert.equal(webSearchQuery('Non cercare sul web la documentazione.'), undefined);
});

test('multiline lookups send the public request paragraph without surrounding prose or code', () => {
    assert.equal(webSearchQuery('Cerca la documentazione ufficiale di\nNode.js streams'), 'la documentazione ufficiale di Node.js streams');
    assert.equal(webSearchQuery('What are SQLite\nwrite-ahead logs?', true), 'What are SQLite write-ahead logs');
    assert.equal(webSearchQuery('What are SQLite\n\nwrite-ahead logs?', true), 'What are SQLite write-ahead logs');
    const request = 'Cerca online la docs ufficiale di robinhood chain';
    const query = 'la docs ufficiale di robinhood chain';
    assert.equal(webSearchQuery(`Test\n\n${request}`), query);
    assert.equal(webSearchQuery(`Test\r\n\r\n${request}\r\n\r\nAnalizza anche il nostro server.`), query);
    assert.equal(webSearchQuery(`Test\n\n${request}`, true), query);
    assert.equal(webSearchQuery(`Test\n\n${request}`, false), undefined);
    assert.equal(webSearchQuery(`Senza internet.\n\n${request}`), undefined);
    assert.equal(webSearchQuery(`Analizza questo esempio:\n\n> ${request}`), undefined);
    assert.equal(webSearchQuery(`> Il messaggio da analizzare continua sotto\n${request}`), undefined);
    assert.equal(webSearchQuery(`Analizza questo esempio:\n\n    ${request}`), undefined);
    assert.equal(webSearchQuery(`Analizza questo esempio:\n\n\`\`\`text\n\n${request}\n\n\`\`\``), undefined);
    assert.equal(webSearchQuery(`Analizza questo esempio:\n\n~~~text\n${request}\n~~~\n\nCerca online la guida per Go modules`), 'la guida per Go modules');
});

test('natural follow-ups reuse a recent public lookup without sending the conversation or its purpose', () => {
    const source = {url:'https://docs.robinhood.com/chain/', title:'Robinhood Chain Documentation', excerpt:'Source content stays out of the query.'};
    const research = {provider:'Documentation' as const, observedAt:'2026-12-10T13:31:04Z',
        query:'e recupera la docs di robinhood chain', sources:[source]};
    const history: WebSearchHistory = [{role:'user'}, {role:'assistant', status:'complete', webResearch:research}];
    const prompt = 'recupera tutte le info della chain perche voglio fare un defi bot per essa.';
    assert.equal(webSearchQuery(prompt, undefined, history), 'la docs di robinhood chain');
    assert.equal(webSearchQuery('Now gather the technical details about that chain', undefined, history), 'la docs di robinhood chain');
    assert.equal(webSearchQuery('Recupera le informazioni su quella chain', true, history), 'la docs di robinhood chain');
    assert.equal(webSearchQuery(prompt, false, history), undefined);
    assert.equal(webSearchQuery(prompt), undefined);
    assert.equal(webSearchQuery('Recupera le informazioni della cartella', undefined, history), undefined);
    assert.equal(webSearchQuery('Recupera le informazioni della chain senza internet', undefined, history), undefined);
    assert.equal(webSearchQuery('Recupera la documentazione di Node.js senza internet', undefined, history), undefined);
    assert.equal(webSearchQuery('Riassumi le informazioni della chain', undefined, history), undefined);
    assert.equal(webSearchQuery('Gather information about that', undefined, [...history, {role:'user'}, {role:'assistant'}]), undefined);
    assert.equal(webSearchQuery(prompt, undefined, [{role:'assistant', status:'streaming', webResearch:research}]), undefined);
    assert.equal(webSearchQuery(prompt, undefined, [{role:'assistant', status:'complete', webResearch:{
        ...research, query:'la documentazione della chain nel nostro progetto'
    }}]), undefined);
});

test('a follow-up asking to use the official documentation reuses only the prior public lookup', () => {
    const query = 'la docs ufficiale di robinhood chain';
    const history: WebSearchHistory = [{role:'user'}, {role:'assistant', status:'complete', webResearch:{
        provider:'Documentation', observedAt:'2026-12-10T15:40:00Z', query, sources:[
            {url:'https://docs.robinhood.com/chain/', title:'Robinhood Chain Documentation', excerpt:'Source text stays private to this conversation.'},
        ],
    }}];
    const followup = 'approfondisci come funziona la chain usando la sua docs ufficiale';
    assert.deepEqual(webSearchRequest(followup, undefined, history), {query, expandDocumentation: true});
    const afterMissedLookup: WebSearchHistory = [...history, {role:'user'}, {role:'assistant', status:'complete'}];
    assert.deepEqual(webSearchRequest(followup, undefined, afterMissedLookup), {query, expandDocumentation: true});
    assert.equal(webSearchQuery(followup, false, history), undefined);
    assert.equal(webSearchQuery(followup), undefined);
    assert.equal(webSearchQuery('approfondisci come funziona la chain usando i file del nostro progetto', undefined, history), undefined);
    assert.equal(webSearchQuery(`Senza internet.\n\n${followup}`, undefined, history), undefined);
    assert.equal(webSearchQuery(`> ${followup}`, undefined, history), undefined);
});

test('browsing the docs reopens the referenced public topic even after related turns without web receipts', () => {
    const query = 'la documentazione di SQLite';
    const receipt = {provider:'DuckDuckGo' as const, observedAt:'2026-12-10T20:00:00Z', query:`cerca ${query}`, sources:[
        {url:'https://sqlite.org/docs.html', title:'SQLite Documentation', excerpt:'An excerpt already seen.'},
    ]};
    const history: WebSearchHistory = [{role:'user', text:'Cerca la documentazione di SQLite'}, {role:'assistant', status:'complete', webResearch:receipt}];
    const request = 'sfoglia la docs per approfondire al massimo gli aspetti tecnici e riportali qui.';
    const expected = {query, expandDocumentation:true};
    assert.deepEqual(webSearchRequest(request, undefined, history), expected);
    assert.deepEqual(webSearchRequest('Puoi aprire la documentazione ufficiale e spiegarmela?', undefined, history), expected);
    assert.deepEqual(webSearchRequest('Read the technical documentation in detail to explain the API.', undefined, history), expected);
    const after = (userText: string): WebSearchHistory => [...history,
        {role:'user', text:userText}, {role:'assistant', status:'complete', text:'Private-user-example: never search for this.'},
        {role:'user', text:'Approfondisci.'}, {role:'assistant', status:'complete'},
    ];
    assert.deepEqual(webSearchRequest(request, undefined, after('Come funziona SQLite?')), expected);
    assert.deepEqual(webSearchRequest(request, undefined, [...history,
        {role:'user',text:request}, {role:'assistant',status:'complete',text:'Posso leggere solo gli estratti già riportati in chat.'},
    ]), expected);
    assert.deepEqual(webSearchRequest(request, undefined, [{role:'assistant',webResearch:{...receipt,query:'SQLite',
        sources:[{title:'Getting started',url:'https://sqlite.org/docs.html',excerpt:''}]}}]),
        {query:'documentation for SQLite',expandDocumentation:true});
    assert.deepEqual(webSearchRequest('Open the docs for PostgreSQL to compare transaction isolation.'), {query:'documentation for PostgreSQL', expandDocumentation:true});
    assert.equal(webSearchRequest(request, undefined, after('Come funziona DuckDB?')), undefined);
    assert.equal(webSearchRequest(request, undefined, after('Cambiamo argomento, da SQLite passiamo a DuckDB.')), undefined);
    assert.equal(webSearchRequest(request, undefined, after('Apri la cartella nel nostro progetto SQLite')), undefined);
    assert.equal(webSearchRequest(request, false, history), undefined);
    assert.equal(webSearchRequest('Senza internet.\n\n' + request, undefined, history), undefined);
    assert.equal(webSearchRequest('> ' + request, undefined, history), undefined);
    assert.equal(webSearchRequest('Consulta la docs per spiegare PRIVATE', true), undefined);
    assert.equal(webSearchRequest('Sfoglia la documentazione del nostro server', undefined, history), undefined);
    assert.equal(webSearchRequest('Leggi la documentazione di API_KEY RISERVATA', undefined, history), undefined);
    assert.equal(webSearchRequest(request, undefined, [{role:'assistant', webResearch:{...receipt, query:'meteo a Torino', sources:[]}}]), undefined);
    assert.equal(webSearchRequest(request, undefined, [{role:'assistant', webResearch:{...receipt, query:'meteo a Torino', sources:[
        {url:'https://weather.example/', title:'Previsioni meteo', excerpt:'Meteo in Piemonte.'},
    ]}}]), undefined);
});

test('identified documentation returns observed metadata from fixed official URLs', async t => {
    const fetched: string[] = [];
    t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
        fetched.push(input);
        assert.equal(init.redirect, 'error');
        const parameters = input.endsWith('/connecting/') ? '<table><tr><th>Property</th><th>Example network</th></tr><tr><td>Chain ID</td><td>123</td></tr></table>' : '';
        return new Response(`<html><head><title>Robinhood Chain Documentation</title></head>
            <body><a href="https://unrelated.example/path">Unrelated</a>
            <article><p>Official documentation for Robinhood Chain</p>${parameters}</article></body></html>`, { headers:{'Content-Type':'text/html'} });
    });
    const query = webSearchQuery('cera su internet la docs di robinhood - hain')!;
    const research = await searchWeb(query, new AbortController().signal);
    assert.equal(research.query, query);
    assert.equal(research.provider, 'Documentation');
    assert.deepEqual(fetched, ['https://docs.robinhood.com/chain/', 'https://docs.robinhood.com/chain/connecting/']);
    assert.deepEqual(research.sources.map(item => item.url), fetched);
    assert.ok(research.sources.every(item => /Official documentation for Robinhood Chain/u.test(item.excerpt)));
    assert.match(research.sources[1]!.excerpt, /Property \| Example network · Chain ID \| 123/u);
});

test('known documentation parses generated reference layouts without fabricating excerpts', async t => {
    const fetches = t.mock.method(globalThis, 'fetch', async (url: string) => {
        assert.match(url, /^https:\/\/nodejs\.org\/api\/(?:index|globals)\.html$/);
        const index = url.endsWith('/index.html');
        return new Response(`<html><title>${index ? 'Index' : 'Globals'} | Node.js Documentation</title><body>
            <nav><p>Unrelated navigation inserted before main</p></nav><div role=main id=apicontent>
            ${index ? '<ul><li>Buffer</li><li>Console</li></ul>' :
                '<section><p>These objects are available in all modules.<p>Some variables only exist inside CommonJS modules.</section>'}
            </div></body></html>`, { headers:{'Content-Type':'text/html'} });
    });
    const research = await searchWeb('the documentation for Node.js', new AbortController().signal);
    assert.equal(research.provider, 'Documentation');
    assert.equal(fetches.mock.callCount(), 2);
    assert.deepEqual(research.sources.map(item => item.excerpt), [
        'Buffer · Console', 'These objects are available in all modules. Some variables only exist inside CommonJS modules.',
    ]);
});

test('valid empty or irrelevant results get one smaller query without changing the research evidence', async t => {
    const token = process.env.BRAVE_SEARCH_API_KEY;
    delete process.env.BRAVE_SEARCH_API_KEY;
    t.after(() => { if (token !== undefined) process.env.BRAVE_SEARCH_API_KEY = token; });
    const input = 'maggiori informazioni su SQLite WAL';
    const queries: string[] = [];
    t.mock.method(globalThis, 'fetch', async (url: URL) => {
        assert.equal(url.origin, 'https://html.duckduckgo.com');
        queries.push(url.searchParams.get('q')!);
        return queries.length === 1 ? htmlResults(unrelated) : htmlResults(
            result('SQLite WAL', 'https://sqlite.org/wal.html', 'Write-Ahead Logging'));
    });
    const research = await searchWeb(input, new AbortController().signal);
    assert.deepEqual(queries, [input, 'sqlite wal']);
    assert.equal(research.query, input);
    assert.deepEqual(research.sources.map(item => item.url), ['https://sqlite.org/wal.html']);
});

test('unknown documentation searches lead with the product and discard unrelated docs', async t => {
    const token = process.env.BRAVE_SEARCH_API_KEY;
    delete process.env.BRAVE_SEARCH_API_KEY;
    t.after(() => { if (token !== undefined) process.env.BRAVE_SEARCH_API_KEY = token; });
    t.mock.method(globalThis, 'fetch', async (url: URL) => {
        assert.equal(url.origin, 'https://html.duckduckgo.com');
        assert.equal(url.searchParams.get('q'), 'OpenTelemetry JavaScript documentation');
        return htmlResults(result('Google Docs', 'https://docs.google.com/', 'Online documents'), relevant);
    });
    const research = await searchWeb('le docs di OpenTelemetry JavaScript', new AbortController().signal);
    assert.equal(research.query, 'le docs di OpenTelemetry JavaScript');
    assert.deepEqual(research.sources.map(item => item.url), ['https://opentelemetry.io/docs/languages/js/']);
});
