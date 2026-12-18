import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fetchPublicDocument, isPublicDocumentAddress, publicDocumentTransport, publicDocumentUrl } from '../src/public-web-fetch.ts';
import { pinnedLookup, type pinnedFetch } from '../src/adapters/vendor/providers/transport.ts';
import { openWebSource, searchWeb } from '../src/web-search.ts';

const signal = () => new AbortController().signal;
const publicAddress = {address:'93.184.216.34',family:4};

test('public document policy excludes private, local, metadata, mapped and special address ranges', () => {
    for (const address of ['1.1.1.1', '8.8.8.8', '93.184.216.34', '2001:4860:4860::8888', '2606:4700:4700::1111'])
        assert.equal(isPublicDocumentAddress(address), true, address);
    for (const address of ['0.0.0.0','10.1.2.3','100.100.100.200','127.0.0.1','169.254.169.254','172.16.0.1','192.0.2.1','192.168.1.1',
        '198.18.0.1','198.51.100.1','203.0.113.1','224.0.0.1','255.255.255.255','::','::1','::ffff:127.0.0.1','64:ff9b::a00:1',
        'fd00:ec2::254','fe80::1','fe80::1%eth0','2001:db8::1','2002:a00:1::1','3fff::1','invalid'])
        assert.equal(isPublicDocumentAddress(address), false, address);
    for (const url of ['http://docs.example.com/','https://127.0.0.1/','https://[::1]/','https://docs.local/','https://docs.home.arpa/',
        'https://metadata.google.internal/','https://metadata.tencentyun.com/','https://user:password@docs.example.com/',
        'https://docs.example.com:8443/','https://docs.example.com/?access_token=private'])
        assert.equal(publicDocumentUrl(url), undefined, url);
    assert.equal(publicDocumentUrl('https://docs.example.com/reference?version=2#section')?.href, 'https://docs.example.com/reference?version=2');
});

test('public DNS records are validated together and the reused transport pins one resolution for the connection', async () => {
    let resolutions = 0, transferred = 0;
    const fetch: typeof pinnedFetch = async (input, init, transport) => {
        assert.equal(new URL(input).hostname, 'docs.example.com');
        assert.equal(init?.redirect, 'manual');
        assert.equal(transport?.boundedBody, true);
        assert.equal(new Headers(init?.headers).has('Authorization'), false);
        const pinned = pinnedLookup(transport!.resolve);
        const addresses = () => new Promise<unknown>((resolve, reject) => pinned('docs.example.com', {all:true}, (error, rows) => error ? reject(error) : resolve(rows)));
        assert.deepEqual(await addresses(), [publicAddress]);
        assert.deepEqual(await addresses(), [publicAddress]);
        transferred++;
        return new Response('public', {headers:{'Content-Type':'text/plain'}});
    };
    const received = await fetchPublicDocument('https://docs.example.com/reference', signal(), {fetch,resolve:async () => {resolutions++;return [publicAddress];}});
    assert.equal(await received.response.text(), 'public');
    assert.equal(resolutions, 1);
    assert.equal(transferred, 1);
    await assert.rejects(fetchPublicDocument('https://docs.example.com/reference', signal(), {fetch,resolve:async () => [publicAddress,{address:'10.0.0.1',family:4}]}), {code:'WEB_SOURCE_ADDRESS'});
    assert.equal(transferred, 1, 'No transport effect occurs for a mixed public/private DNS answer.');
});

test('each redirect is revalidated and repinned; private destinations and redirect loops never become document reads', async () => {
    const contacted: string[] = [], resolutions: string[] = [];
    const resolve = async (hostname: string) => {resolutions.push(hostname);return hostname.startsWith('private.') ? [{address:'127.0.0.1',family:4}] : [publicAddress];};
    const fetch: typeof pinnedFetch = async (input, _init, transport) => {
        const url = new URL(input);
        await transport!.resolve!(url.hostname);
        contacted.push(url.href);
        if (url.pathname === '/start') return new Response(null,{status:302,headers:{Location:'https://cdn.example.com/final'}});
        if (url.pathname === '/private') return new Response(null,{status:302,headers:{Location:'https://private.example.com/document'}});
        if (url.pathname === '/local') return new Response(null,{status:302,headers:{Location:'http://127.0.0.1/document'}});
        if (url.pathname === '/loop') return new Response(null,{status:302,headers:{Location:'/loop'}});
        return new Response('read final public text', {headers:{'Content-Type':'text/plain'}});
    };
    const page = await fetchPublicDocument('https://docs.example.com/start',signal(),{resolve,fetch});
    assert.equal(page.url,'https://cdn.example.com/final');
    assert.deepEqual(contacted,['https://docs.example.com/start','https://cdn.example.com/final']);
    assert.deepEqual(resolutions,['docs.example.com','cdn.example.com']);
    await assert.rejects(fetchPublicDocument('https://docs.example.com/private',signal(),{resolve,fetch}),{code:'WEB_SOURCE_ADDRESS'});
    assert.ok(!contacted.some(url=>url.includes('private.example.com')));
    await assert.rejects(fetchPublicDocument('https://docs.example.com/local',signal(),{resolve,fetch}),{code:'WEB_SOURCE_REDIRECT'});
    assert.ok(!contacted.some(url=>url.includes('127.0.0.1')));
    const before = contacted.length;
    await assert.rejects(fetchPublicDocument('https://docs.example.com/loop',signal(),{resolve,fetch}),{code:'WEB_SOURCE_REDIRECT'});
    assert.equal(contacted.length,before+1);
});

test('redirect count and an already cancelled request bound outbound work', async () => {
    let calls=0;
    const fetch: typeof pinnedFetch = async (input,_init,transport) => {
        const url=new URL(input);await transport!.resolve!(url.hostname);calls++;
        return new Response(null,{status:302,headers:{Location:'/step-'+calls}});
    };
    await assert.rejects(fetchPublicDocument('https://docs.example.com/start',signal(),{fetch,resolve:async()=>[publicAddress]}),{code:'WEB_SOURCE_REDIRECT'});
    assert.equal(calls,4);
    const aborted = AbortSignal.abort(new Error('Stopped by test'));
    await assert.rejects(fetchPublicDocument('https://docs.example.com/start',aborted,{fetch,resolve:async()=>[publicAddress]}),/Stopped by test/);
    assert.equal(calls,4);
});

test('an observed HTTPS source outside publisher shortcuts yields actual page text and final URL', async t => {
    t.mock.method(globalThis,'fetch',async()=>{throw new Error('Public index unavailable in this fixture');});
    t.mock.method(publicDocumentTransport,'fetch',async(input:string|URL) => {
        assert.equal(String(input),'https://opentelemetry.io/docs/languages/js/');
        return {url:'https://opentelemetry.io/docs/languages/js/getting-started/',response:new Response(
            '<html><head><title>OpenTelemetry JavaScript</title></head><body><nav><p>Navigation must not be included in the observed excerpt.</p></nav>'+
            '<script>SECRET_SCRIPT_MARKER</script><h2>Getting started</h2><p>The JavaScript SDK collects traces and exports them to a configured collector.</p></body></html>',
            {headers:{'Content-Type':'text/html'}})};
    });
    const page=await openWebSource('https://opentelemetry.io/docs/languages/js/#setup',signal());
    assert.equal(page.retrieval,'page');assert.equal(page.url,'https://opentelemetry.io/docs/languages/js/getting-started/');
    assert.match(page.excerpt,/JavaScript SDK collects traces/);assert.doesNotMatch(page.excerpt,/SECRET_SCRIPT|Navigation/);
    const followup=await searchWeb('OpenTelemetry JavaScript',signal(),true,[{url:'https://opentelemetry.io/docs/languages/js/',title:'OpenTelemetry JavaScript',excerpt:'index excerpt'}]);
    assert.equal(followup.provider,'Documentation');assert.equal(followup.sources[0].retrieval,'page');
});

test('large HTML references keep bounded excerpts and reject oversize declared and streamed bodies', async t => {
    const url='https://docs.example.com/api/streams.html';
    const html='<nav>'+'n'.repeat(860000)+'</nav><main><p>High water mark in bytes.</p></main>';
    const mock=t.mock.method(publicDocumentTransport,'fetch',async()=>({url,response:new Response(html,{headers:{'Content-Type':'text/html'}})}));
    const page=await openWebSource(url,signal());
    assert.equal(page.retrieval,'page');
    assert.equal(page.document?.bytes,Buffer.byteLength(html));
    assert.match(page.excerpt,/High water mark/);
    assert.ok(Buffer.byteLength(page.excerpt)<=12*1024);
    for (const declared of [true,false]) {
        const headers=new Headers({'Content-Type':'text/html'});
        if (declared) headers.set('Content-Length',String(2*1024*1024+1));
        mock.mock.mockImplementation(async()=>({url,response:new Response(declared?html:'x'.repeat(2*1024*1024+1),{headers})}));
        await assert.rejects(openWebSource(url,signal()),{code:'WEB_SOURCE_LIMIT'});
    }
});

test('public document byte limit and unsupported content cannot be reported as a successful page read', async t => {
    const mock=t.mock.method(publicDocumentTransport,'fetch',async(input:string|URL)=>({url:String(input),response:new Response('x'.repeat(256*1024+1),{headers:{'Content-Type':'text/plain'}})}));
    await assert.rejects(openWebSource('https://docs.example.com/reference',signal()),{code:'WEB_SOURCE_LIMIT'});
    mock.mock.mockImplementation(async(input:string|URL)=>({url:String(input),response:new Response('synthetic binary',{headers:{'Content-Type':'application/pdf'}})}));
    await assert.rejects(openWebSource('https://docs.example.com/reference.pdf',signal()),{code:'WEB_SOURCE_PDF'});
});

test('a CLI query reads a late Python declaration in a large source, with bounded, verifiable pagination', async t => {
    const url='https://docs.example.com/source/cli.py';
    const code='# --import-model mentioned in a comment\r\n\r\n'+('# '+'x'.repeat(210)+'\r\n').repeat(5100)+
        '\r\ndef import_model(args):\r\n'+Array.from({length:400},(_,i)=>'    process('+i+')').join('\r\n');
    const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
    const bytes=Buffer.byteLength(code);
    assert.ok(bytes>1024*1024);
    const headers=new Headers({'Content-Type':'text/plain; charset=utf-8','Content-Length':String(bytes)});
    t.mock.method(publicDocumentTransport,'fetch',async()=>({url,response:new Response(code,{headers})}));
    const page=await openWebSource(url,signal(),{query:'import-model',render:'static'});
    assert.match(page.excerpt,/^def import_model\(args\):/u);
    assert.ok(Buffer.byteLength(page.excerpt)<=12*1024);
    assert.deepEqual(page.readWindow,{startLine:5104,endLine:5263,totalLines:5504,truncated:true,nextLine:5264});
    assert.deepEqual(page.document,{method:'static',bytes,contentSha256:hash(code),extractedSha256:hash(page.excerpt)});
    headers.delete('Content-Length');
    headers.set('Content-Type','text/x-python');
    const next=await openWebSource(url,signal(),{query:'import-model',startLine:page.readWindow!.nextLine});
    assert.equal(next.readWindow?.startLine,5264);
    assert.match(next.excerpt,/^process\(159\)/u);
    assert.equal(next.document?.contentSha256,page.document?.contentSha256);
    assert.equal(next.document?.extractedSha256,hash(next.excerpt));
});

test('targeted large text reads support late hits but cancel declared and streamed oversize sources', async t => {
    const url='https://docs.example.com/reference.txt';
    const headers=new Headers({'Content-Type':'text/plain'});
    const text='line of unrelated text\n'.repeat(14000)+'a unique keyword here';
    const mock=t.mock.method(publicDocumentTransport,'fetch',async()=>({url,response:new Response(text,{headers})}));
    const page=await openWebSource(url,signal(),{query:'keyword'});
    assert.match(page.excerpt,/unique keyword/u);
    assert.equal(page.readWindow?.truncated,true);
    assert.equal(page.readWindow?.endLine,14001);
    for (const declared of [true,false]) {
        let cancelled=false;
        if (declared) headers.set('Content-Length',String(4*1024*1024+1));
        else headers.delete('Content-Length');
        const body=new ReadableStream<Uint8Array>({
            pull(controller){controller.enqueue(new Uint8Array(512*1024));},
            cancel(){cancelled=true;},
        });
        mock.mock.mockImplementation(async()=>({url,response:new Response(body,{headers})}));
        await assert.rejects(openWebSource(url,signal(),{query:'keyword'}),{code:'WEB_SOURCE_LIMIT'});
        assert.equal(cancelled,true);
    }
});
