import type {IncomingMessage,ServerResponse} from 'node:http';
import type {User} from '../../contracts.ts';
import type {MediaService} from '../../media.ts';
import {AppError,assert} from '../../util.ts';
import {body,json} from '../http.ts';

export async function mediaRoutes(service:MediaService|undefined, user:User, req:IncomingMessage,res:ServerResponse,url:URL){
    const method=req.method;
    const match=/^\/api\/media(?:\/(media_[a-f0-9]{32,64})(?:\/(cancel|retain|files|preview)(?:\/([a-zA-Z0-9_-]{1,80}\.[a-z0-9]{3,4}))?)?)?$/.exec(url.pathname==='/api/media/'?'/api/media':url.pathname);
    if(!match) throw new AppError(404,'MEDIA_ROUTE','Percorso multimediale non valido.');
    const [,key,action,name]=match;
    if(!key && method==='GET'){
        const conversation=url.searchParams.get('conversationId')||undefined;
        json(res,200,{models:service?.models(user)??[],jobs:service?.list(user,conversation)??[]});
        return;
    }
    assert(service,409,'MEDIA_DISABLED','Nessun generatore configurato.');
    if(!key && method==='POST'){
        json(res,202,service.submit(user,await body(req)));
        return;
    }
    if(key && method==='GET'){
        if(!action){json(res,200,service.get(user,key));return;}
        if(name && (action==='files'||action==='preview')){
            const {file,bytes}=service.file(user,key,name);
            if(action==='preview'){
                assert(['image/png','model/gltf-binary','video/mp4'].includes(file.mime)&&file.bytes<=8*1024**2,413,'MEDIA_PREVIEW','Scarica il file per aprirlo.');
                json(res,200,{...file,base64:bytes.toString('base64')});
            }else{
                res.writeHead(200,{'Content-Type':file.mime,'Content-Disposition':'attachment; filename="'+name+'"',
                    'Content-Length':file.bytes,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
                res.end(bytes);
            }
            return;
        }
    }
    if(key && action==='retain' && !name && method==='POST'){
        const {retain}=await body(req);
        assert(typeof retain==='boolean',400,'STUDIO_RETAIN','Scegli se conservare la revisione.');
        json(res,200,service.retain(user,key,retain));return;
    }
    if(key && action==='cancel' && !name && method==='POST'){json(res,200,await service.cancel(user,key));return;}
    if(key && !action && method==='DELETE'){service.remove(user,key);json(res,200,{ok:true});return;}
    throw new AppError(405,'MEDIA_ROUTE','Operazione multimediale non disponibile.');
}
