import type { IncomingMessage, ServerResponse } from 'node:http';
import type { User } from '../../contracts.ts';
import type { WorkbenchServers } from '../../workbench-servers.ts';
import { previewSshImport } from '../../workbench-server-import.ts';
import { assert, str } from '../../util.ts';
import { body, json } from '../http.ts';

interface WorkbenchRoutes {
    workbench: WorkbenchServers;
    changed(user:User,projectId?:string):void;
    serializeWorkspaceEdit<T>(action:()=>Promise<T>):Promise<T>;
}
export async function workbenchRoutes(context:WorkbenchRoutes,req:IncomingMessage,res:ServerResponse,user:User,url:URL):Promise<boolean> {
    const parts=url.pathname.split('/').filter(Boolean).map(decodeURIComponent),method=req.method;
    const signal=AbortSignal.timeout(30000);
    if(parts[0]!=='api') return false;
    if(parts[1]==='projects' && parts.length>=4) {
        const projectId=parts[2];
        if(method==='GET' && parts.length===4 && ['files','file'].includes(parts[3])) {
            json(res,200,await context.workbench.projectFiles(user,projectId,url.searchParams.get('path')||undefined,url.searchParams.get('cursor')||undefined,parts[3]==='file',signal));return true;
        }
        if(method==='POST' && parts.length===5 && parts[3]==='workspace') {
            if(parts[4]==='preview') {json(res,200,await context.workbench.previewBinding(user,projectId,await body(req),signal));return true;}
            if(parts[4]==='bind') { const input=await body(req);const result=await context.serializeWorkspaceEdit(()=>context.workbench.bind(user,projectId,str(input.previewId,'Anteprima'),signal));context.changed(user,projectId);json(res,200,result);return true; }
        }
        return false;
    }
    if(parts[1]!=='workbench') return false;
    if(parts.length===3 && parts[2]==='server-members' && method==='GET') {
        assert(['admin','operator'].includes(context.workbench.store.require<User>('user',user.id).role),403,'OPERATOR_REQUIRED','Condivisione server riservata agli operatori.');
        json(res,200,{users:context.workbench.store.all<User>('user').map(({id,name,role})=>({id,name,role}))});return true;
    }
    if(parts.join('/')==='api/workbench/ssh/import/preview' && method==='POST') {
        assert(['admin','operator'].includes(context.workbench.store.require<User>('user',user.id).role),403,'OPERATOR_REQUIRED','Import riservato agli operatori.');
        json(res,200,previewSshImport((await body(req)).text));return true;
    }
    if(parts[2]!=='servers') return false;
    if(parts.length===3) {
        if(method==='GET') {json(res,200,context.workbench.list(user));return true;}
        if(method==='POST') {json(res,201,await context.workbench.create(user,await body(req)));context.changed(user);return true;}
    }
    if(parts.length===4 && parts[3]==='import' && method==='POST') {json(res,200,context.workbench.import(user,await body(req)));context.changed(user);return true;}
    const serverId=parts[3];
    if(parts.length===4 && method==='PATCH') {json(res,200,await context.workbench.update(user,serverId,await body(req)));context.changed(user);return true;}
    if(parts.length===4 && method==='DELETE') {json(res,200,context.workbench.archive(user,serverId,(await body(req)).expectedVersion));context.changed(user);return true;}
    if(parts.length===5) {
        if(parts[4]==='tree' && method==='GET') {json(res,200,await context.workbench.tree(user,serverId,url.searchParams.get('path')||undefined,url.searchParams.get('cursor')||undefined,signal));return true;}
        if(parts[4]==='file' && method==='GET') {json(res,200,await context.workbench.file(user,serverId,str(url.searchParams.get('path'),'File',4096),signal));return true;}
        if(parts[4]==='verify' && method==='POST') {const input=await body(req);json(res,200,await context.workbench.verify(user,serverId,input.path===undefined?undefined:str(input.path,'Cartella',4096),signal));return true;}
    }
    return false;
}
