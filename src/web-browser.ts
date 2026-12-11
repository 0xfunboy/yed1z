import { spawn, execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { access, readFile, stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import type { Readable, Writable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { BrowserPipe, type BrowserEvent } from './web-browser-protocol.ts';
import { publicDocumentTransport, publicDocumentUrl, publicDocumentBytes } from './public-web-fetch.ts';
import { AppError } from './util.ts';

const limits={requests:48,totalBytes:8*1024*1024,resourceBytes:2*1024*1024,htmlBytes:2*1024*1024,deadlineMs:20000,settleMs:8000};
const launcher='/usr/local/libexec/yed1z-public-browser.mjs';
const digest=(bytes:string|Buffer)=>createHash('sha256').update(bytes).digest('hex');
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const unavailable=()=>new AppError(503,'WEB_BROWSER_UNAVAILABLE','Il browser pubblico isolato non è disponibile sul coordinator.');
let active=0;

export interface RenderedWebDocument {
    html:string;url:string;requests:number;bytes:number;blockedRequests:number;settled:boolean;documentSha256:string;
}

/** Fixed launcher contract. Neither this executable nor flags come from a tool proposal. */
export async function publicBrowserLaunch():Promise<{executable:string;args:string[];unit:string}> {
    if(process.platform!=='linux')throw unavailable();
    try {
        const [binary,helper]=await Promise.all([stat('/opt/yed1z/web-browser/chrome'),stat(launcher)]);
        if(!binary.isFile()||!(binary.mode&0o111)||(binary.mode&0o022)||!helper.isFile()||helper.uid!==0||(helper.mode&0o022))throw unavailable();
        await Promise.all([access('/usr/bin/systemd-run'),access('/usr/bin/prlimit'),access('/usr/bin/systemctl')]);
    }catch{throw unavailable();}
    const unit='yed1z-web-'+randomUUID()+'.scope';
    const args=['--user','--scope','--quiet','--unit='+unit,
        '--property=MemoryMax=768M','--property=MemorySwapMax=0','--property=TasksMax=192','--property=CPUQuota=100%','--property=RuntimeMaxSec=25',
        launcher];
    return {executable:'/usr/bin/systemd-run',args,unit};
}

async function assertResourceBoundary(unit:string):Promise<void> {
    const {stdout}=await promisify(execFile)('/usr/bin/systemctl',['--user','show',unit,
        '--property=MemoryMax','--property=MemorySwapMax','--property=TasksMax','--property=RuntimeMaxUSec','--property=ControlGroup'],
        {timeout:3000,maxBuffer:16000});
    const values=Object.fromEntries(stdout.trim().split('\n').map(line=>line.split('=')));
    if(values.MemoryMax!=='805306368'||values.MemorySwapMax!=='0'||values.TasksMax!=='192'||!values.ControlGroup||values.RuntimeMaxUSec!=='25s')throw unavailable();
    if(!/^\/user\.slice\/[a-zA-Z0-9_./@-]+$/u.test(values.ControlGroup)||values.ControlGroup.includes('..'))throw unavailable();
    const root='/sys/fs/cgroup'+values.ControlGroup;
    const [memory,swap,tasks,cpu]=await Promise.all(['memory.max','memory.swap.max','pids.max','cpu.max'].map(name=>readFile(root+'/'+name,'utf8')));
    const [quota,period]=cpu.trim().split(' ').map(Number);
    if(memory.trim()!=='805306368'||swap.trim()!=='0'||tasks.trim()!=='192'||!quota||!period||quota>period)throw unavailable();
}

/** Private process-local boundary for tests. Production uses the fixed admin launch configuration. */
export const publicBrowserRuntime={launch:publicBrowserLaunch,verifyResources:assertResourceBoundary};

export async function renderPublicDocument(input:string,signal:AbortSignal):Promise<RenderedWebDocument> {
    const url=publicDocumentUrl(input);
    if(!url)throw new AppError(403,'WEB_SOURCE_UNSUPPORTED','Il browser accetta solo pagine HTTPS pubbliche.');
    signal.throwIfAborted();
    if(active>=2)throw new AppError(429,'WEB_BROWSER_BUSY','Il browser pubblico è occupato. Riprova tra poco.');
    active++;
    const controller=new AbortController(),deadline=AbortSignal.any([signal,controller.signal,AbortSignal.timeout(limits.deadlineMs)]);
    let child:ReturnType<typeof spawn>|undefined,pipe:BrowserPipe|undefined,unit:string|undefined;
    let requests=0,bytes=0,blockedRequests=0,pending=0,lastActivity=Date.now(),loaded=false;
    let documentSha256='',documentUrl='',documentCount=0,mainSession:string|undefined,mainFrame:string|undefined,mainTarget:string|undefined;
    const abort=(error:unknown)=>controller.abort(error instanceof Error?error:unavailable());
    try {
        const launch=await publicBrowserRuntime.launch();unit=launch.unit;
        child=spawn(launch.executable,launch.args,{cwd:'/tmp',env:{PATH:'/usr/bin:/bin',
            ...(process.env.XDG_RUNTIME_DIR?{XDG_RUNTIME_DIR:process.env.XDG_RUNTIME_DIR}:{})},
            stdio:['ignore','ignore','pipe','pipe','pipe']});
        // Drain diagnostics without persisting browser output or reflecting page data into errors.
        child.stderr!.on('data',()=>{});
        pipe=new BrowserPipe(child.stdio[3] as Writable,child.stdio[4] as Readable,deadline);
        const browser=pipe;
        child.once('error',()=>abort(unavailable()));child.once('exit',()=>abort(unavailable()));
        const broker=async(event:BrowserEvent)=>{
            const id=event.params.requestId,request=event.params.request;
            if(typeof id!=='string'||!object(request)||typeof request.url!=='string')return;
            pending++;lastActivity=Date.now();
            const fail=async()=>{blockedRequests++;await browser.call('Fetch.failRequest',{requestId:id,errorReason:'BlockedByClient'},event.sessionId);};
            try {
                deadline.throwIfAborted();requests++;
                if(requests>limits.requests)throw new AppError(413,'WEB_BROWSER_LIMIT','La pagina supera il limite delle richieste.');
                const destination=publicDocumentUrl(request.url);
                if(request.method!=='GET'||!destination||!['Document','Script','Stylesheet','XHR','Fetch'].includes(String(event.params.resourceType)))return await fail();
                if(event.params.resourceType==='Document'){
                    if(event.sessionId!==mainSession||mainFrame&&event.params.frameId!==mainFrame)return await fail();
                    documentCount++;
                    if(documentCount>4)throw new AppError(413,'WEB_BROWSER_LIMIT','La pagina supera il limite delle navigazioni.');
                }
                const received=await publicDocumentTransport.fetch(destination,deadline,{accept:'text/html, application/xhtml+xml, application/javascript, text/css, application/json, text/plain;q=0.8',followRedirects:false});
                const response=received.response;
                const body=await publicDocumentBytes(response,Math.min(limits.resourceBytes,limits.totalBytes-bytes),deadline,count=>{
                    bytes+=count;
                    if(bytes>limits.totalBytes)throw new AppError(413,'WEB_BROWSER_LIMIT','La pagina supera il limite complessivo di dati.');
                });
                const redirect=[301,302,303,307,308].includes(response.status);
                if(redirect){
                    const location=response.headers.get('location');
                    if(!location||!publicDocumentUrl(new URL(location,destination).href))return await fail();
                }
                if(event.params.resourceType==='Document'&&!redirect){
                    if(!response.ok||!/^(?:text\/html|application\/xhtml\+xml)\b/iu.test(response.headers.get('content-type')??'')){
                        await fail();throw new AppError(502,'WEB_BROWSER_DOCUMENT','La pagina non ha restituito un documento HTML.');
                    }
                    documentSha256=digest(body);documentUrl=destination.href;
                }
                const allowedHeaders=new Set(['content-type','content-security-policy','access-control-allow-origin','access-control-expose-headers','location','content-language']);
                const responseHeaders=[...response.headers].filter(([name])=>allowedHeaders.has(name.toLowerCase())).map(([name,value])=>({name,value}));
                // This policy is additional to the publisher's CSP. Frames, workers,
                // downloads and external protocols have no role in reading a document.
                responseHeaders.push({name:'Content-Security-Policy',value:"worker-src 'none'; child-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'self'"});
                await browser.call('Fetch.fulfillRequest',{requestId:id,responseCode:response.status,responseHeaders,body:body.toString('base64')},event.sessionId);
            }catch(error){
                if(error instanceof AppError&&['WEB_SOURCE_ADDRESS','WEB_SOURCE_UNSUPPORTED','WEB_SOURCE_REDIRECT'].includes(error.code))await fail().catch(()=>{});
                else abort(error);
            }finally{pending--;lastActivity=Date.now();}
        };
        browser.onEvent=event=>{
            if(event.method==='Fetch.requestPaused')void broker(event);
            else if(event.method==='Page.loadEventFired'&&event.sessionId===mainSession)loaded=true;
            else if(event.method==='Fetch.authRequired'&&typeof event.params.requestId==='string')
                void browser.call('Fetch.continueWithAuth',{requestId:event.params.requestId,authChallengeResponse:{response:'CancelAuth'}},event.sessionId).catch(abort);
            else if(event.method==='Target.targetCreated'&&object(event.params.targetInfo)&&event.params.targetInfo.type==='page'&&mainTarget&&typeof event.params.targetInfo.targetId==='string'&&event.params.targetInfo.targetId!==mainTarget)
                void browser.call('Target.closeTarget',{targetId:event.params.targetInfo.targetId}).catch(()=>{});
        };
        await browser.call('Browser.getVersion');
        await publicBrowserRuntime.verifyResources(unit);
        const targets=await browser.call('Target.getTargets');
        const target=Array.isArray(targets.targetInfos)?targets.targetInfos.find(item=>object(item)&&item.type==='page'):undefined;
        if(!object(target)||typeof target.targetId!=='string')throw unavailable();
        mainTarget=target.targetId;
        const attached=await browser.call('Target.attachToTarget',{targetId:target.targetId,flatten:true});
        if(typeof attached.sessionId!=='string')throw unavailable();mainSession=attached.sessionId;
        await browser.call('Browser.setDownloadBehavior',{behavior:'deny'});
        await browser.call('Target.setDiscoverTargets',{discover:true});
        await browser.call('Page.enable',{},mainSession);
        await browser.call('Fetch.enable',{handleAuthRequests:true},mainSession);
        const tree=await browser.call('Page.getFrameTree',{},mainSession);
        if(!object(tree.frameTree)||!object(tree.frameTree.frame)||typeof tree.frameTree.frame.id!=='string')throw unavailable();
        mainFrame=tree.frameTree.frame.id;
        loaded=false;await browser.call('Page.navigate',{url:url.href},mainSession);
        const settleDeadline=Date.now()+limits.settleMs;
        while(Date.now()<settleDeadline){
            deadline.throwIfAborted();
            if(loaded&&pending===0&&Date.now()-lastActivity>=750)break;
            await delay(50,undefined,{signal:deadline});
        }
        if(!documentSha256)throw new AppError(502,'WEB_BROWSER_DOCUMENT','Non è stata osservata una pagina HTML riuscita.');
        const frameBefore=await browser.call('Page.getFrameTree',{},mainSession);
        const isolated=await browser.call('Page.createIsolatedWorld',{frameId:mainFrame,worldName:'yed1z-public-reader'},mainSession);
        if(typeof isolated.executionContextId!=='number')throw unavailable();
        const evaluated=await browser.call('Runtime.evaluate',{expression:'document.documentElement.outerHTML.slice(0,2097153)',
            contextId:isolated.executionContextId,returnByValue:true,timeout:1000},mainSession);
        if(!object(evaluated.result)||typeof evaluated.result.value!=='string')throw new AppError(502,'WEB_BROWSER_DOCUMENT','Il contenuto della pagina non è leggibile.');
        const frameAfter=await browser.call('Page.getFrameTree',{},mainSession);
        const frame=(tree:Record<string,unknown>)=>object(tree.frameTree)&&object(tree.frameTree.frame)?tree.frameTree.frame:undefined;
        const before=frame(frameBefore),after=frame(frameAfter);
        if(!before||!after||before.id!==mainFrame||after.id!==mainFrame||before.loaderId!==after.loaderId||before.url!==after.url||
            typeof after.url!=='string'||!publicDocumentUrl(after.url)||new URL(after.url).origin!==new URL(documentUrl).origin)
            throw new AppError(502,'WEB_BROWSER_DOCUMENT','La pagina è cambiata durante la lettura. Riprova la consultazione.');
        const html=evaluated.result.value;
        if(Buffer.byteLength(html)>limits.htmlBytes)
            throw new AppError(413,'WEB_BROWSER_LIMIT','Il contenuto della pagina supera i limiti di consultazione.');
        return {html,url:documentUrl,requests,bytes,blockedRequests,settled:loaded&&pending===0&&Date.now()-lastActivity>=750,documentSha256};
    }catch(error){deadline.throwIfAborted();throw error instanceof AppError?error:unavailable();}
    finally{
        try{
            pipe?.close();
            if(child&&child.exitCode===null){
                child.kill('SIGKILL');
                if(unit)await promisify(execFile)('/usr/bin/systemctl',['--user','kill','--signal=SIGKILL',unit],{timeout:3000,maxBuffer:16000}).catch(()=>{});
            }
        }finally{active--;}
    }
}

export const publicDocumentBrowser={render:renderPublicDocument};
