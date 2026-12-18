import { parse, type DefaultTreeAdapterTypes as Html } from 'parse5';
import { publicDocumentUrl } from './public-web-fetch.ts';
import type { WebSource } from './shared/web-research.ts';
import { AppError } from './util.ts';

export interface DocumentReadOptions { query?: string; startLine?: number; render?: 'auto' | 'static' | 'javascript'; }
const maximumExcerpt=12*1024, maximumLines=160, maximumLinks=32;
const skipped=new Set(['script','style','noscript','nav','header','footer','template','svg','form']);
const words=(text:string)=>text.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().match(/[\p{L}\p{N}_]+/gu)??[];
const noise=new Set('the and for from with this that documentation documentazione docs official ufficiale read leggi cerca search online reference page pagina how come using usa della delle degli alla nella nel'.split(' '));
const keywords=(query:string)=>[...new Set(words(query).filter(word=>word.length>2&&!noise.has(word)))];
const children=(node:Html.Node):Html.ChildNode[]=>'childNodes' in node?node.childNodes:[];
const tag=(node:Html.Node)=>'tagName' in node?node.tagName:'';
const attribute=(node:Html.Node,name:string)=>'attrs' in node?node.attrs.find(item=>item.name===name)?.value:undefined;
const hidden=(node:Html.Node)=>skipped.has(tag(node))||attribute(node,'hidden')!==undefined||attribute(node,'aria-hidden')==='true';
const normalized=(value:string)=>value.replace(/\s+/gu,' ').trim();

function textContent(node:Html.Node):string {
    const stack:Html.Node[]=[node], output:string[]=[];
    while(stack.length){
        const current=stack.pop()!;
        if(hidden(current))continue;
        if(current.nodeName==='#text')output.push((current as Html.TextNode).value);
        else if(tag(current)==='br')output.push('\n');
        else stack.push(...children(current).toReversed());
    }
    return output.join('');
}

function publicLink(value:string,base:string):string|undefined {
    const resolved=URL.parse(value,base);
    if(!resolved)return;
    const url=publicDocumentUrl(resolved.href);
    if(!url)return;
    url.hash=resolved.hash;
    return url.href;
}

function windowed(lines:string[],url:string,options:DocumentReadOptions,anchors:Map<string,number>,links:NonNullable<WebSource['links']>) {
    const terms=keywords(options.query??'');
    const score=(line:string)=>{const tokens=new Set(words(line));return terms.reduce((sum,term)=>sum+Number(tokens.has(term)),0);};
    let start=0;
    let anchor:string|undefined;
    try {anchor=decodeURIComponent(new URL(url).hash.slice(1));}catch{/* Invalid fragments have no selection authority. */}
    if(options.startLine!==undefined)start=Math.max(0,options.startLine-1);
    else if(anchor&&anchors.has(anchor))start=anchors.get(anchor)!;
    else if(terms.length){
        let best=0,bestIndex=0;
        for(let i=0;i<lines.length;i++){
            const value=score(lines[i]!)*(lines[i]!.startsWith('#')?2:1);
            if(value>best){best=value;bestIndex=i;}
        }
        if(best){
            start=Math.max(0,bestIndex-3);
            for(let i=bestIndex;i>=Math.max(0,bestIndex-12);i--)if(lines[i]!.startsWith('#')){start=i;break;}
        }
    }
    const selected:string[]=[];
    let length=0;
    for(let i=start;i<lines.length&&selected.length<maximumLines;i++){
        const line=lines[i]!;
        const bytes=Buffer.byteLength(line)+1;
        if(length+bytes>maximumExcerpt)break;
        selected.push(line);length+=bytes;
    }
    const end=start+selected.length;
    return {excerpt:selected.join('\n').trim(),
        readWindow:{startLine:start+1,endLine:end,totalLines:lines.length,truncated:start>0||end<lines.length,...(end<lines.length?{nextLine:end+1}:{})},
        links:links.map((link,index)=>({link,index,score:score(link.title+' '+link.url)}))
            .sort((a,b)=>b.score-a.score||a.index-b.index).slice(0,maximumLinks).map(item=>item.link)};
}

function appendLines(lines:string[],text:string,code=false){
    // Bound the line index independently of the response byte cap. This is
    // also the upper bound supported by open_web_source.startLine.
    const maximumRows = 262144;
    const rows = text.replace(/\r\n?/gu,'\n').split('\n',maximumRows+2);
    if(code&&rows.at(-1)==='')rows.pop();
    if(rows.length>maximumRows)throw new AppError(413,'WEB_SOURCE_LIMIT','La fonte contiene troppe righe. Scegli un file più specifico.');
    for(const line of rows){
        if(!line.trim()){if(code || lines.length&&lines.at(-1)!=='')lines.push('');continue;}
        // These are extracted-document lines, not source HTML line numbers.
        for(let offset=0;offset<line.length;){
            let end=offset+1000;
            if(end<line.length && /[\ud800-\udbff]/u.test(line[end-1]!))end--;
            lines.push(line.slice(offset,end));
            offset=end;
        }
    }
    if(lines.length>maximumRows)throw new AppError(413,'WEB_SOURCE_LIMIT','La fonte contiene troppe righe. Scegli un file più specifico.');
}

/** WHATWG HTML parsing only: no scripts, resources, browser or network. */
export function htmlDocument(html:string,url:string,options:DocumentReadOptions={}):Pick<WebSource,'title'|'excerpt'|'readWindow'|'links'> {
    const document=parse(html,{scriptingEnabled:false});
    const nodes:Html.Node[]=[],pending:Html.Node[]=[document];
    while(pending.length){const node=pending.pop()!;nodes.push(node);pending.push(...children(node).toReversed());}
    const titleNode=nodes.find(node=>tag(node)==='title');
    const title=titleNode?normalized(textContent(titleNode)).slice(0,200):'';
    const root=nodes.find(node=>tag(node)==='main'||attribute(node,'role')==='main')??nodes.find(node=>tag(node)==='article')??nodes.find(node=>tag(node)==='body')??document;
    const lines:string[]=[],anchors=new Map<string,number>(),links:NonNullable<WebSource['links']>=[],seen=new Set<string>();
    // Link discovery is observational; fetching a link is always a separate call.
    const walk:Html.Node[]=[root];
    while(walk.length){
        const node=walk.pop()!;
        if(hidden(node))continue;
        if(tag(node)==='a'){
            const href=attribute(node,'href'),link=href&&publicLink(href,url);
            if(link&&!seen.has(link)){seen.add(link);links.push({title:normalized(textContent(node)).slice(0,200)||link,url:link});}
        }
        walk.push(...children(node).toReversed());
    }
    const stack:Html.Node[]=[root];
    const nestedAnchors=(node:Html.Node)=>{
        const pending:Html.Node[]=[node];
        while(pending.length){const current=pending.pop()!,id=attribute(current,'id');if(id)anchors.set(id,lines.length);pending.push(...children(current));}
    };
    const containsBlocks=(node:Html.Node)=>{
        const pending:Html.Node[]=[...children(node)];
        while(pending.length){const current=pending.pop()!;
            if(['pre','p','table','ul','ol','dl','blockquote'].includes(tag(current))||/^h[1-6]$/u.test(tag(current)))return true;
            pending.push(...children(current));
        }
        return false;
    };
    while(stack.length){
        const node=stack.pop()!;
        if(hidden(node))continue;
        const name=tag(node),id=attribute(node,'id');
        if(id)anchors.set(id,lines.length);
        if(/^h[1-6]$/u.test(name)){nestedAnchors(node);appendLines(lines,'#'.repeat(Number(name[1]))+' '+normalized(textContent(node)));continue;}
        if(name==='pre'){nestedAnchors(node);appendLines(lines,'```\n'+textContent(node)+'\n```');continue;}
        if(name==='tr'){
            appendLines(lines,children(node).filter(cell=>['th','td'].includes(tag(cell))).map(cell=>normalized(textContent(cell))).join(' | '));continue;
        }
        if(['p','li','blockquote','dt','dd'].includes(name)&&!containsBlocks(node)){nestedAnchors(node);appendLines(lines,(name==='li'?'- ':'')+normalized(textContent(node)));continue;}
        if(node.nodeName==='#text'){const text=normalized((node as Html.TextNode).value);if(text)appendLines(lines,text);continue;}
        stack.push(...children(node).toReversed());
    }
    return {title:title||new URL(url).hostname,...windowed(lines,url,options,anchors,links)};
}

// A CLI flag can first occur in an import comment thousands of lines before
// the corresponding definition. Prefer the declaration, then a literal hit,
// then the usual keyword ranking. Explicit pagination always has precedence.
function codeSelection(lines:string[], options:DocumentReadOptions):DocumentReadOptions {
    const query=options.query?.trim().toLowerCase();
    if(!query || options.startLine!==undefined)return options;
    const identifier=query.replace(/^--?/u,'').replaceAll('-','_');
    if(/^[a-z_]\w*$/u.test(identifier)){
        const definition=lines.findIndex(line=>
            /^\s*(?:export\s+)?(?:async\s+)?(?:def|class|function|func|fn|interface|struct|const|let|var)\s+(\w+)/u.exec(line)?.[1]?.toLowerCase()===identifier);
        if(definition>=0)return {...options,startLine:definition+1};
    }
    const hit=lines.findIndex(line=>line.toLowerCase().includes(query));
    return hit<0 ? options : {...options,startLine:Math.max(1,hit-2)};
}

export function textDocument(text:string,url:string,options:DocumentReadOptions={},code=false):Pick<WebSource,'excerpt'|'readWindow'|'links'> {
    const lines:string[]=[];appendLines(lines,text,code);
    const links:NonNullable<WebSource['links']>=[],seen=new Set<string>();
    let inspected=0;
    for(const [,title,href]of text.matchAll(/\[([^\[\]\n]{1,200})\]\(([^\s)]{1,2000})\)/gu)){
        if(++inspected>maximumLinks*8)break;
        const link=publicLink(href!,url);
        if(link&&!seen.has(link)){seen.add(link);links.push({title:title!.slice(0,200),url:link});}
        if(links.length>=maximumLinks*4)break;
    }
    return windowed(lines,url,code?codeSelection(lines,options):options,new Map(),links);
}
