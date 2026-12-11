/** Synthetic CDP peer: exercises broker boundaries; never claimed as a browser. */
import { createReadStream, writeSync } from 'node:fs';
const configuration=JSON.parse(process.argv[2]!);
const sessionId='fixture-session',frameId='fixture-frame';
let buffer='',url='',subresources=false,requests=0;
const emit=(value:unknown)=>writeSync(4,JSON.stringify(value)+'\0');
const request=(requestUrl:string,method='GET',resourceType='Fetch')=>emit({method:'Fetch.requestPaused',sessionId,
    params:{requestId:'request-'+(++requests),frameId,resourceType,request:{url:requestUrl,method,headers:{Authorization:'must-never-leave',Cookie:'must-never-leave'}}}});
createReadStream('',{fd:3}).on('data',data=>{
    buffer+=data.toString();
    for(;;){
        const index=buffer.indexOf('\0');if(index<0)break;
        const message=JSON.parse(buffer.slice(0,index));buffer=buffer.slice(index+1);
        let result:unknown={};
        if(message.method==='Browser.getVersion')result={product:'Synthetic CDP fixture'};
        else if(message.method==='Target.getTargets')result={targetInfos:[{targetId:'fixture-target',type:'page'}]};
        else if(message.method==='Target.attachToTarget')result={sessionId};
        else if(message.method==='Page.getFrameTree')result={frameTree:{frame:{id:frameId,loaderId:'fixture-loader',url}}};
        else if(message.method==='Page.navigate'){url=message.params.url;request(url,'GET','Document');}
        else if(message.method==='Page.createIsolatedWorld')result={executionContextId:42};
        else if(message.method==='Runtime.evaluate'){
            if(message.params.contextId!==42||message.params.expression.includes('JSON.stringify'))process.exit(80);
            result={result:{value:configuration.html}};
        }else if(message.method==='Fetch.fulfillRequest'&&!subresources){
            if(message.params.responseHeaders.some((entry:{name:string})=>['set-cookie','authorization'].includes(entry.name.toLowerCase())))process.exit(81);
            subresources=true;
            for(const resource of configuration.requests??[])request(resource.url,resource.method,resource.type);
            emit({method:'Page.loadEventFired',sessionId,params:{}});
        }
        emit({id:message.id,result});
    }
});
