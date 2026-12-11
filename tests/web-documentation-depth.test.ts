import assert from 'node:assert/strict';
import test from 'node:test';
import { openWebSource, searchWeb } from '../src/web-search.ts';
import { publicDocumentTransport } from '../src/public-web-fetch.ts';

test.beforeEach(t=>{
    const previous=process.env.BRAVE_SEARCH_API_KEY;delete process.env.BRAVE_SEARCH_API_KEY;
    t.after(()=>{if(previous!==undefined)process.env.BRAVE_SEARCH_API_KEY=previous;});
    t.mock.method(publicDocumentTransport,'fetch',async(input:string|URL,signal:AbortSignal)=>({
        response:await fetch(input,{redirect:'error',signal,headers:{Accept:'text/html'}}),url:String(input),
    }));
});

test('expanded documentation preserves the public question and reads result pages rather than a fixed publisher list',async t=>{
    const query='Python hashlib sha256 technical reference';
    const page='https://docs.python.org/3/library/hashlib.html';
    const requests:string[]=[];
    t.mock.method(globalThis,'fetch',async(input:string|URL)=>{
        requests.push(String(input));const url=new URL(input);
        if(url.hostname==='html.duckduckgo.com'){
            assert.equal(url.searchParams.get('q'),query);
            return new Response(`<a class="result__a" href="${page}">Python hashlib sha256</a>`,{headers:{'Content-Type':'text/html'}});
        }
        assert.equal(String(input),page);
        return new Response('<title>Python hashlib</title><article><h2>sha256 constructor</h2><p>The constructor initializes a new hash object.</p><pre>hashlib.sha256(b"hello").hexdigest()</pre><a href="hashlib.html#hashlib.sha256">Constructor reference</a></article>',{headers:{'Content-Type':'text/html'}});
    });
    const research=await searchWeb(query,new AbortController().signal,true);
    assert.equal(requests.length,2);assert.equal(research.query,query);
    assert.equal(research.sources[0].retrieval,'page');assert.match(research.sources[0].excerpt,/```\nhashlib.sha256/);
    assert.deepEqual(research.sources[0].links,[{title:'Constructor reference',url:page+'#hashlib.sha256'}]);
    assert.equal(research.sources[0].readWindow?.truncated,false);
});

test('an index entry cannot become a page receipt when page fetching fails',async t=>{
    const query='documentation for OpenTelemetry JavaScript';
    t.mock.method(globalThis,'fetch',async(input:string|URL)=>{
        const url=new URL(input);
        if(url.hostname!=='html.duckduckgo.com')throw new Error('Document unavailable');
        assert.equal(url.searchParams.get('q'),query);
        return new Response('<a class="result__a" href="https://opentelemetry.io/docs/languages/js/">OpenTelemetry JavaScript guide</a>',{headers:{'Content-Type':'text/html'}});
    });
    await assert.rejects(searchWeb(query,new AbortController().signal,true),{code:'WEB_SEARCH_PAGE_UNAVAILABLE'});
});

test('prior references cannot replace a changed subject when the index is unavailable',async t=>{
    const fetched:string[]=[];
    t.mock.method(globalThis,'fetch',async(input:string|URL)=>{fetched.push(String(input));return new Response('',{status:202});});
    await assert.rejects(searchWeb('Node.js path.basename',new AbortController().signal,true,[
        {url:'https://nodejs.org/api/globals.html',title:'Node.js globals',excerpt:'Global objects'},
    ]),{code:'WEB_SEARCH_UNAVAILABLE'});
    assert.equal(fetched.length,1);assert.equal(new URL(fetched[0]).hostname,'html.duckduckgo.com');
});

test('a relevant earlier source is a declared fallback after an unavailable index',async t=>{
    const page='https://sqlite.org/wal.html';
    t.mock.method(globalThis,'fetch',async(input:string|URL)=>new URL(input).hostname==='html.duckduckgo.com'
        ? new Response('',{status:202})
        : new Response('<title>SQLite WAL</title><article><h2>SQLite WAL</h2><p>Write-ahead logging allows concurrent reads.</p></article>',{headers:{'Content-Type':'text/html'}}));
    const research=await searchWeb('SQLite WAL',new AbortController().signal,true,[{url:page,title:'SQLite WAL',excerpt:'Previously observed result'}]);
    assert.equal(research.provider,'Documentation');assert.match(research.summary??'',/Indice.*non disponibile/);
    assert.equal(research.sources[0].retrieval,'page');
});

test('opening a documentation page requires body content rather than metadata',async t=>{
    t.mock.method(globalThis,'fetch',async()=>new Response('<head><title>Documentation</title><meta name="description" content="Only metadata"></head><article></article>',{headers:{'Content-Type':'text/html'}}));
    await assert.rejects(openWebSource('https://docs.example.com/',new AbortController().signal),{code:'WEB_SOURCE_EMPTY'});
});
