/** Real installed-browser qualification on synthetic data. No external network or model calls. */
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Readable, Writable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { BrowserPipe } from '../src/web-browser-protocol.ts';
import { publicBrowserRuntime, renderPublicDocument } from '../src/web-browser.ts';
import { publicDocumentTransport } from '../src/public-web-fetch.ts';
import { htmlDocument } from '../src/web-document.ts';
import { inspectBrowserProcesses } from './web-browser-inspect.ts';

const directory=await mkdtemp(join(tmpdir(),'yed1z-browser-proof-'));
const report:Record<string,unknown>={kind:'actual-isolated-chromium-synthetic-inputs',externalNetworkCalls:0,modelCalls:0};
let inspectionFailure:Error|undefined,renderFailure:Error|undefined;
let hostRequests=0;
const server=createServer((_request,response)=>{hostRequests++;response.writeHead(200,{'Access-Control-Allow-Origin':'*'});response.end('host loopback sentinel');});
await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
const address=server.address();assert.ok(address&&typeof address!=='string');
try{
    const sentinel=join(directory,'preload-ran');
    const code=`import('node:fs').then(fs=>fs.writeFileSync(${JSON.stringify(sentinel)},'unexpected preload'))`;
    let exit:unknown;
    try{await promisify(execFile)('/usr/local/libexec/yed1z-public-browser.mjs',['unexpected-argument'],
        {env:{NODE_OPTIONS:'--import=data:text/javascript,'+encodeURIComponent(code)},timeout:5000,maxBuffer:16000});}
    catch(error){exit=(error as NodeJS.ErrnoException).code;}
    assert.equal(exit,78);await assert.rejects(access(sentinel));
    report.environment={nodeOptionsPreloadBlocked:true,unexpectedArgumentsRejected:true};
    const launch=await publicBrowserRuntime.launch();
    const controller=new AbortController(),signal=AbortSignal.any([controller.signal,AbortSignal.timeout(20000)]);
    const child=spawn(launch.executable,launch.args,{cwd:'/tmp',env:{PATH:'/usr/bin:/bin',XDG_RUNTIME_DIR:process.env.XDG_RUNTIME_DIR??''},
        stdio:['ignore','ignore','pipe','pipe','pipe']});
    let diagnostic='';child.stderr!.on('data',(bytes:Buffer)=>{if(diagnostic.length<6000)diagnostic+=bytes.toString();});
    const pipe=new BrowserPipe(child.stdio[3] as Writable,child.stdio[4] as Readable,signal);
    try{
        report.version=await pipe.call('Browser.getVersion');
        await publicBrowserRuntime.verifyResources(launch.unit);report.resourceLimitsVerified=true;
        const targets=await pipe.call('Target.getTargets');
        const page=(targets.targetInfos as Array<{targetId:string;type:string}>).find(target=>target.type==='page');assert.ok(page);
        const attached=await pipe.call('Target.attachToTarget',{targetId:page.targetId,flatten:true});const session=String(attached.sessionId);
        await pipe.call('Page.enable',{},session);
        const evaluate=async(expression:string)=>{
            const tree=await pipe.call('Page.getFrameTree',{},session),frame=(tree.frameTree as {frame:{id:string}}).frame;
            const world=await pipe.call('Page.createIsolatedWorld',{frameId:frame.id,worldName:'yed1z-proof'},session);
            const response=await pipe.call('Runtime.evaluate',{expression,contextId:world.executionContextId,returnByValue:true,awaitPromise:true,timeout:4000},session);
            return (response.result as {value?:unknown})?.value;
        };
        await pipe.call('Page.navigate',{url:'chrome://sandbox'},session);await delay(400,undefined,{signal});
        const sandbox=String(await evaluate('document.body.innerText'));
        assert.match(sandbox,/namespace[^\n]*\s+Yes/iu);assert.match(sandbox,/Seccomp[^\n]*\s+Yes/iu);
        report.chromiumSandbox=sandbox.slice(0,4000);
        await pipe.call('Page.navigate',{url:'about:blank'},session);
        const connected=await evaluate(`fetch('http://127.0.0.1:${address.port}/boundary').then(()=>true).catch(()=>false)`);
        assert.equal(connected,false);assert.equal(hostRequests,0);report.hostLoopbackInaccessible=true;
        const file=join(directory,'host-file.txt');await writeFile(file,'Host-only synthetic marker');
        const navigation=await pipe.call('Page.navigate',{url:'file://'+file},session);
        assert.match(String(navigation.errorText),/ERR_FILE_NOT_FOUND|ERR_ACCESS_DENIED/u);report.hostFileInaccessible=true;
        try{if(process.argv.includes('--root-inspector')){
            const answer=new Promise<unknown>((resolve,reject)=>{
                let input='';
                const cleanupStdin=()=>{process.stdin.off('data',read);process.stdin.pause();process.stdin.destroy();process.stdin.unref();};
                const timer=setTimeout(()=>{cleanupStdin();reject(new Error('Administrative inspection timed out.'));},5000);
                const read=(bytes:Buffer)=>{
                    input+=bytes.toString();if(input.length>64000){clearTimeout(timer);cleanupStdin();reject(new Error('Invalid inspection size.'));return;}
                    if(!input.includes('\n'))return;
                    clearTimeout(timer);cleanupStdin();
                    try{const parsed=JSON.parse(input);if(parsed.error)reject(new Error('Administrative process inspection failed: '+String(parsed.error)));else resolve(parsed.processes);}catch(error){reject(error);}
                };process.stdin.on('data',read);process.stdin.resume();
            });
            process.stdout.write('YED1Z_INSPECT '+JSON.stringify({pid:child.pid})+'\n');
            report.processBoundaries=await answer;
        }else report.processBoundaries=await inspectBrowserProcesses(child.pid!,process.getuid!(),process.pid);
            report.processInspection={passed:true};
        }catch(error){
            inspectionFailure=error instanceof Error?error:new Error(String(error));
            report.processInspection={passed:false,error:inspectionFailure.message};
        }
    }catch(error){throw new Error((error instanceof Error?error.message:String(error))+'\nBrowser diagnostics: '+diagnostic);}
    finally{
        controller.abort();pipe.close();child.kill('SIGKILL');
        await promisify(execFile)('/usr/bin/systemctl',['--user','kill','--signal=SIGKILL',launch.unit],{timeout:3000,maxBuffer:16000}).catch(()=>{});
    }
    const calls:string[]=[];
    const body='<html><title>Controlled JavaScript proof</title><body><main id="output"></main><script>'+String.raw`
        JSON.stringify=()=>"forged realm output";
        Object.defineProperty(Element.prototype,'outerHTML',{get(){return 'forged realm output'}});
        fetch('/fixture.json').then(response=>response.json()).then(data=>document.getElementById('output').textContent=data.text);
        fetch('https://localhost/never-contacted').catch(()=>{});
        fetch('/no-write',{method:'POST',body:'synthetic only'}).catch(()=>{});
    `+'</script></body></html>';
    const originalTransport=publicDocumentTransport.fetch;
    publicDocumentTransport.fetch=async input=>{
        const url=String(input);calls.push(url);
        if(url==='https://docs.example.com/fixture.json')return {url,response:new Response(JSON.stringify({text:'JavaScript public fixture observed'}),{headers:{'Content-Type':'application/json'}})};
        assert.equal(url,'https://docs.example.com/proof');return {url,response:new Response(body,{headers:{'Content-Type':'text/html','Set-Cookie':'never-forward-this=value'}})};
    };
    try{
        const rendered=await renderPublicDocument('https://docs.example.com/proof',AbortSignal.timeout(22000));
        const extracted=htmlDocument(rendered.html,rendered.url);
        assert.match(extracted.excerpt,/JavaScript public fixture observed/);assert.doesNotMatch(extracted.excerpt,/forged realm output/);
        assert.deepEqual(calls,['https://docs.example.com/proof','https://docs.example.com/fixture.json']);
        assert.equal(rendered.documentSha256,createHash('sha256').update(body).digest('hex'));assert.ok(rendered.blockedRequests>=1);
        report.render={passed:true,requests:rendered.requests,bytes:rendered.bytes,blockedRequests:rendered.blockedRequests,settled:rendered.settled,
            originalSha256:rendered.documentSha256,excerptSha256:createHash('sha256').update(extracted.excerpt).digest('hex'),actualJavascriptExecuted:true,isolatedWorldVerified:true};
    }catch(error){
        renderFailure=error instanceof Error?error:new Error(String(error));report.render={passed:false,error:renderFailure.message};
    }finally{publicDocumentTransport.fetch=originalTransport;}
    if(inspectionFailure||renderFailure)throw new Error([
        inspectionFailure?'Process inspection: '+inspectionFailure.message:undefined,
        renderFailure?'Synthetic JavaScript rendering: '+renderFailure.message:undefined,
    ].filter(Boolean).join('\n'));
    report.passed=true;process.stdout.write(JSON.stringify(report,null,2)+'\n');
}catch(error){
    report.passed=false;report.failure=error instanceof Error?error.message:String(error);
    process.stdout.write(JSON.stringify(report,null,2)+'\n');throw error;
}finally{server.closeAllConnections?.();await new Promise<void>(resolve=>server.close(()=>resolve()));await rm(directory,{recursive:true,force:true});}
