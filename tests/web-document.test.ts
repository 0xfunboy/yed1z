import assert from 'node:assert/strict';
import test from 'node:test';
import { htmlDocument,textDocument } from '../src/web-document.ts';

test('query and nested anchors find API sections beyond 24 KiB and preserve code, tables and Unicode',()=>{
    const filler=Array.from({length:400},(_,i)=>`<p>Overview paragraph ${i} describes an unrelated operation and its environment.</p>`).join('');
    const html='<title>Generic reference</title><main>'+filler+
        '<h3><span id="rare-api">Widget.resolve(value)</span></h3><p>Widget.resolve computes the requested value.</p>'+
        '<pre><code>const value = "東京";\n  Widget.resolve(value);\n</code></pre>'+
        '<table><tr><th>Parameter</th><th>Meaning</th></tr><tr><td>value</td><td>UTF-8 input</td></tr></table></main>';
    for(const options of [{query:'Widget.resolve UTF-8'},{query:'unrelated',startLine:401},{}]){
        const url=Object.keys(options).length?'https://docs.example.com/reference':'https://docs.example.com/reference#rare-api';
        const page=htmlDocument(html,url,options);
        assert.match(page.excerpt,/Widget.resolve/);assert.match(page.excerpt,/const value = "東京";\n  Widget.resolve\(value\);/);
        assert.match(page.excerpt,/Parameter \| Meaning\nvalue \| UTF-8 input/);
        assert.ok(page.readWindow!.startLine>390);assert.equal(page.readWindow!.truncated,true);
    }
});

test('extracted document windows are byte bounded and can be paged without losing lines',()=>{
    const text=Array.from({length:500},(_,i)=>`Line ${i+1}: `+'αβγ東京 '.repeat(10)).join('\n');
    const first=textDocument(text,'https://docs.example.com/text');
    assert.ok(Buffer.byteLength(first.excerpt)<=12*1024);assert.equal(first.readWindow?.startLine,1);
    assert.equal(first.readWindow?.truncated,true);assert.ok(first.readWindow?.nextLine);
    const second=textDocument(text,'https://docs.example.com/text',{startLine:first.readWindow!.nextLine});
    assert.equal(second.readWindow?.startLine,first.readWindow!.endLine+1);
    assert.match(second.excerpt,new RegExp('^Line '+second.readWindow!.startLine+':'));
    assert.equal(second.readWindow?.totalLines,500);
});

test('the HTML parser reads malformed paragraphs without executing or fetching content and records only public links',()=>{
    const page=htmlDocument('<title>Reference &amp; examples</title><nav>Navigation</nav><main><p>First paragraph<p>Second paragraph &lt;value&gt;'+
        '<script>SECRET_SCRIPT</script><div hidden>PRIVATE_HIDDEN</div><a href="/next#section">Next reference</a>'+
        '<a href="javascript:alert(1)">Script link</a><a href="https://private.internal/">Private link</a><a href="https://docs.example.com/path?token=secret">Credential link</a></main>',
        'https://docs.example.com/current');
    assert.equal(page.title,'Reference & examples');assert.match(page.excerpt,/First paragraph\nSecond paragraph <value>/);
    assert.doesNotMatch(page.excerpt,/SECRET_SCRIPT|PRIVATE_HIDDEN|Navigation/);
    assert.deepEqual(page.links,[{title:'Next reference',url:'https://docs.example.com/next#section'}]);
});

test('deeply nested HTML stays within iterative renderer traversal',()=>{
    const html='<main>'+'<div>'.repeat(5000)+'<p>Observed nested source text.</p>'+'</div>'.repeat(5000)+'</main>';
    assert.match(htmlDocument(html,'https://docs.example.com/deep').excerpt,/Observed nested source text/);
});

test('code blocks nested in lists and definition bodies retain exact whitespace and line endings',()=>{
    const code='digest = hashlib.sha256(b"hello")\n    print(digest.hexdigest())';
    const html='<main><dl><dt id="hashlib.sha256">hashlib.sha256(data)</dt><dd><p>Create a hash object.</p><div><pre>'+code+'</pre></div></dd></dl>'+
        '<ul><li>Example<ul><li><pre>  nested();\n    next();</pre></li></ul></li></ul></main>';
    const page=htmlDocument(html,'https://docs.example.com/hashes#hashlib.sha256');
    assert.ok(page.excerpt.includes('```\n'+code+'\n```'));
    assert.ok(page.excerpt.includes('```\n  nested();\n    next();\n```'));
});
