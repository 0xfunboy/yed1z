import { changeFullAccess } from '../../full-access.ts';
import { checkTurnDestination } from '../../destination-precondition.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Project, User } from '../../contracts.ts';
import type { WorkbenchServers } from '../../workbench-servers.ts';
import type { WorkbenchTerminals } from '../../workbench-terminal.ts';
import { inspectServerGit } from '../../workspace-git.ts';
import { editorProposal } from '../../workbench-servers.ts';
import { previewSshImport } from '../../workbench-server-import.ts';
import { assert, str } from '../../util.ts';
import { body, json } from '../http.ts';
import { WorkbenchFileOperations } from '../../workbench-file-operations.ts';
import { canSeeProject } from '../../project-access.ts';
import { validPreviewQuery } from '../../shared/preview-query.ts';

interface WorkbenchRoutes {
    workbench: WorkbenchServers;
    terminals: WorkbenchTerminals;
    changed(user:User,projectId?:string):void;
    serializeWorkspaceEdit<T>(action:()=>Promise<T>):Promise<T>;
}
export async function workbenchRoutes(context:WorkbenchRoutes,req:IncomingMessage,res:ServerResponse,user:User,url:URL):Promise<boolean> {
    const parts=url.pathname.split('/').filter(Boolean).map(decodeURIComponent),method=req.method;
    const signal=AbortSignal.timeout(30000);
    // Folder pickers and callers on the original contract keep actionable entries only.
    const view = url.searchParams.get('view') === 'explorer' ? 'explorer' : undefined;
    if(parts[0]!=='api') return false;
    const lookup = url.searchParams.get('locate');
    const locate = view === 'explorer' && (lookup === 'exact' ? 'exact' : lookup === '1');
    const previewSha256 = url.searchParams.get('previewSha256') ?? undefined;
    if (previewSha256 !== undefined) {
        const server = parts[1] === 'workbench' && parts[2] === 'servers' && parts.length === 5;
        const project = parts[1] === 'projects' && parts.length === 4;
        assert(method === 'GET' && (server || project) && parts.at(-1) === 'file' && validPreviewQuery(url.searchParams,server),
            400,'PREVIEW_QUERY','Richiesta di anteprima non valida.');
    }
    if (parts[4]==='trash' && method==='GET' && (parts.length===5 || parts.length===6) &&
        (parts[1]==='projects' && parts[3]==='files' || parts[1]==='workbench' && parts[2]==='servers')) {
        const files=new WorkbenchFileOperations(context.workbench);
        const selection=parts[1]==='projects' ? {projectId:parts[2]} : {serverId:parts[3]};
        if(parts.length===5) {
            assert(url.searchParams.size===1,400,'WORKSPACE_PATH','Seleziona un solo percorso.');
            json(res,200,await files.inspect(user,selection,str(url.searchParams.get('path'),'Percorso',4096),signal));
            return true;
        }
        assert(!url.search,400,'WORKSPACE_PATH','Parametri del cestino non validi.');
        json(res,200,await files.receipt(user,selection,parts[5],signal));
        return true;
    }
    if (method==='POST' && parts.length===5 && (parts[4]==='upload' || parts[4]==='trash') &&
        (parts[1]==='projects' && parts[3]==='files' || parts[1]==='workbench' && parts[2]==='servers')) {
        const upload=parts[4]==='upload';
        assert(!url.search,400,upload?'UPLOAD_DATA':'WORKSPACE_PATH','File parameters belong in the JSON body.');
        const input=await body(req);
        const selection=parts[1]==='projects' ? {projectId:parts[2]} : {serverId:parts[3]};
        const cancel=new AbortController();
        const disconnect=()=>cancel.abort();
        res.once('close',disconnect);
        try {
            if (res.destroyed) return true;
            const deadline=AbortSignal.any([signal,cancel.signal]);
            const result=await context.serializeWorkspaceEdit(async()=>upload
                ? context.workbench.uploadFile(user,selection,input,deadline)
                : new WorkbenchFileOperations(context.workbench).trash(user,selection,input,deadline));
            json(res,upload?201:200,result);
            context.changed(user,selection.projectId);
        } finally { res.off('close',disconnect); }
        return true;
    }
    if (parts[1]==='conversations' && parts.length===4 && parts[3]==='full-access' && (method==='POST' || method==='DELETE')) {
        const input=await body(req);
        const result=await context.serializeWorkspaceEdit(async()=>changeFullAccess(context.workbench,user,parts[2],method==='DELETE',input));
        context.changed(user,result.projectId);
        json(res,200,result.response);
        return true;
    }
    if (parts[1] === 'conversations' && parts.length === 4 && parts[3] === 'workspace-scope' && method === 'PATCH') {
        const { expectedWorkspace, ...input } = await body(req);
        const conversation = await context.serializeWorkspaceEdit(() => {
            checkTurnDestination(context.workbench.store,user,parts[2],expectedWorkspace);
            return context.workbench.setConversationScope(user,parts[2],input,signal);
        });
        json(res,200,conversation);
        context.changed(user,conversation.projectId);
        return true;
    }
    if(parts[1]==='projects' && parts.length>=4) {
        const projectId=parts[2];
        if(method==='GET' && parts.length===4 && parts[3]==='local-editor') {
            const actor = context.workbench.store.require<User>('user',user.id);
            const project = context.workbench.store.get<Project>('project',projectId);
            assert(project && canSeeProject(actor,project),404,'NOT_FOUND','Progetto non trovato.');
            json(res,200,{userId:actor.id,canChoose:actor.role!=='viewer' && !project.targetId && !project.serverId && !project.editorFolder});return true;
        }
        if(method==='GET' && parts.length===5 && parts[3]==='files' && parts[4]==='find') {
            json(res,200,await context.workbench.findFiles(user,projectId,str(url.searchParams.get('q'),'Nome file',locate === 'exact' ? 4096 : locate ? 500 : 120),signal,view,locate));return true;
        }
        if(method==='GET' && parts.length===4 && ['files','file'].includes(parts[3])) {
            json(res,200,await context.workbench.projectFiles(user,projectId,url.searchParams.get('path')||undefined,url.searchParams.get('cursor')||undefined,parts[3]==='file',signal,view,previewSha256));return true;
        }
        if(method==='POST' && parts.length===5 && parts[3]==='workspace') {
            if(parts[4]==='editor') {
                const input=await body(req);
                json(res,200,await context.workbench.editorProjectFolder(user,projectId,input.machineIdentity,signal));return true;
            }
            if(parts[4]==='preview') {json(res,200,await context.workbench.previewBinding(user,projectId,await body(req),signal));return true;}
            if(parts[4]==='bind') { const input=await body(req),{previewId,...settings}=input;const result=await context.serializeWorkspaceEdit(()=>context.workbench.bind(user,projectId,str(previewId,'Anteprima'),signal,settings));context.changed(user,projectId);json(res,200,result);return true; }
        }
        return false;
    }
    if(parts[1]!=='workbench') return false;
    if(parts.length===3 && parts[2]==='editor' && method==='POST') {
        const input=await body(req);
        if (input.editor === null) { json(res,200,{}); return true; }
        const editor = editorProposal(input.editor), discover = input.discover === true;
        const result = await context.workbench.editorContext(user,editor,discover,signal);
        json(res,200,discover ? {...result,editor} : result);
        return true;
    }
    if(parts.join('/')==='api/workbench/ssh/aliases' && method==='GET') {json(res,200,await context.workbench.coordinatorAliases(user));return true;}
    if(parts.length===3 && parts[2]==='server-members' && method==='GET') {
        assert(['admin','operator'].includes(context.workbench.store.require<User>('user',user.id).role),403,'OPERATOR_REQUIRED','Condivisione server riservata agli operatori.');
        json(res,200,{users:context.workbench.store.all<User>('user').map(({id,name,role})=>({id,name,role}))});return true;
    }
    if(parts.join('/')==='api/workbench/ssh/import/preview' && method==='POST') {
        assert(['admin','operator'].includes(context.workbench.store.require<User>('user',user.id).role),403,'OPERATOR_REQUIRED','Import riservato agli operatori.');
        json(res,200,previewSshImport((await body(req)).text));return true;
    }
    if(parts[2]==='terminals') {
        if(parts.length===3 && method==='GET') {json(res,200,{sessions:context.terminals.list(user)});return true;}
        if(parts.length===4) {
            const sessionId=parts[3];
            if(method==='GET') {json(res,200,context.terminals.snapshot(user,sessionId));return true;}
            if(method==='DELETE') {await context.terminals.remove(user,sessionId);json(res,200,{ok:true});return true;}
        }
        if(parts.length===5 && method==='POST') {
            const sessionId=parts[3];
            if(parts[4]==='input') {const input=await body(req);context.terminals.write(user,sessionId,input.data);json(res,200,{ok:true});return true;}
            if(parts[4]==='resize') {const input=await body(req);json(res,200,context.terminals.resize(user,sessionId,input.cols,input.rows));return true;}
        }
        return false;
    }
    if(parts[2]!=='servers') return false;
    const registryChanged = () => {
        for (const actor of context.workbench.store.all<User>('user')) context.changed(actor);
    };
    if(parts.length===3) {
        if(method==='GET') {json(res,200,context.workbench.list(user));return true;}
        if(method==='POST') {json(res,201,await context.workbench.create(user,await body(req)));registryChanged();return true;}
    }
    if(parts.length===4 && parts[3]==='import' && method==='POST') {json(res,200,context.workbench.import(user,await body(req)));registryChanged();return true;}
    if(parts.length===4 && parts[3]==='import-coordinator' && method==='POST') {json(res,200,await context.workbench.importCoordinator(user,(await body(req)).aliases));registryChanged();return true;}
    const serverId=parts[3];
    if(parts.length===6 && parts[4]==='files' && parts[5]==='find' && method==='GET') {
        json(res,200,await context.workbench.findServerFiles(user,serverId,url.searchParams.get('path') || undefined,str(url.searchParams.get('q'),'Nome file',locate === 'exact' ? 4096 : locate ? 500 : 120),signal,view,locate));
        return true;
    }
    if(parts.length===6 && parts[4]==='provision' && parts[5]==='preview' && method==='POST') {const input=await body(req);assert(Object.keys(input).every(k=>k==='rootPath'),400,'PROVISION_INPUT','Specifica soltanto la root proposta.');json(res,200,await context.workbench.provisionPreview(user,serverId,input.rootPath===undefined?undefined:str(input.rootPath,'Root',4096),AbortSignal.timeout(90000)));return true;}
    if(parts.length===4 && method==='PATCH') {json(res,200,await context.workbench.update(user,serverId,await body(req)));registryChanged();return true;}
    if(parts.length===4 && method==='DELETE') {json(res,200,context.workbench.archive(user,serverId,(await body(req)).expectedVersion));registryChanged();return true;}
    if(parts.length===5) {
        if(parts[4]==='provision' && method==='POST') {const input=await body(req);assert(Object.keys(input).every(k=>k==='previewId'),400,'PROVISION_INPUT','Conferma soltanto l’anteprima verificata.');const result=await context.serializeWorkspaceEdit(()=>context.workbench.provision(user,serverId,str(input.previewId,'Anteprima'),AbortSignal.timeout(90000)));registryChanged();json(res,200,result);return true;}
        if(parts[4]==='tree' && method==='GET') {json(res,200,await context.workbench.tree(user,serverId,url.searchParams.get('path')||undefined,url.searchParams.get('cursor')||undefined,signal,view));return true;}
        if(parts[4]==='folders' && method==='POST') {const input=await body(req);json(res,201,await context.serializeWorkspaceEdit(()=>context.workbench.createFolder(user,serverId,input,signal)));return true;}
        if(parts[4]==='file' && method==='POST') {const input=await body(req);json(res,201,await context.serializeWorkspaceEdit(()=>context.workbench.createFile(user,serverId,input,signal)));return true;}
        if(parts[4]==='git' && method==='GET') {
            const version = url.searchParams.get('version');
            assert(version && /^\d{1,15}$/.test(version),400,'SERVER_VERSION','Indica la versione del server.');
            json(res,200,await inspectServerGit(context.workbench,user,serverId,Number(version),str(url.searchParams.get('path'),'Cartella',4096),signal));
            return true;
        }
        if(parts[4]==='repositories' && method==='GET') {
            const root = url.searchParams.get('root'), cursor = url.searchParams.get('cursor');
            json(res,200,await context.workbench.repositories(user,serverId,signal,
                root === null ? undefined : str(root,'Cartella',4096), cursor === null ? undefined : str(cursor,'Posizione',40)));
            return true;
        }
        if(parts[4]==='file' && method==='GET') {json(res,200,await context.workbench.file(user,serverId,str(url.searchParams.get('path'),'File',4096),signal,previewSha256,view));return true;}
        if(parts[4]==='verify' && method==='POST') {const input=await body(req);json(res,200,await context.workbench.verify(user,serverId,input.path===undefined?undefined:str(input.path,'Cartella',4096),signal));return true;}
        if(parts[4]==='terminal-context' && method==='POST') {
            // Authorize exactly as for an embedded session, but do not start a
            // second shell. VS Code checks this fresh proof against its own host.
            const input=await body(req);
            assert(Object.keys(input).every(key=>key==='path'),400,'TERMINAL_INPUT','Indica solo la cartella di avvio.');
            const path=str(input.path,'Cartella',4096);
            const {target,cwd}=context.workbench.terminalTarget(user,serverId,path);
            const proof=await context.workbench.verify(user,serverId,cwd,signal);
            const current=context.workbench.terminalTarget(user,serverId,cwd);
            assert(current.target===target && current.cwd===cwd && proof.path===cwd,409,'SERVER_CHANGED','Destinazione del terminale cambiata.');
            json(res,200,{userId:user.id,serverId,targetId:target.id,path:cwd,
                machineIdentity:proof.machineIdentity,directoryIdentity:proof.directoryIdentity});
            return true;
        }
        if(parts[4]==='terminals' && method==='POST') {const input=await body(req);json(res,201,await context.terminals.open(user,serverId,input));return true;}
    }
    return false;
}
