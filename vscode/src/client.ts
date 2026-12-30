import { isConversationTransfer, isExplorerUpload } from '../../web/transport-limits.ts';
import { isDeliveryDownload, isMediaFile, isMediaPreview } from '../../web/download.ts';
import { MAX_ATTACHMENT_REQUEST_BYTES } from '../../src/shared/attachment-formats.ts';
import { MESSAGE_PAGE_SIZE } from '../../src/shared/message-limits.ts';
import type { ChatFileContext } from '../../src/contracts.ts';
import { validPreviewPath, validPreviewQuery } from '../../src/shared/preview-query.ts';

export interface StreamEvent { id?: number; type: string; [key: string]: unknown; }
export function gatewayUrl(raw:string):string{
  const url=new URL(raw);
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||(url.pathname!=='/'&&url.pathname!==''))throw new Error('Indica solo l’origine del gateway, senza credenziali o percorsi.');
  if(url.protocol==='http:'&&!/^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|10\.[\d.]+|192\.168\.[\d.]+|172\.(1[6-9]|2\d|3[01])\.[\d.]+)$/.test(url.hostname)&&!url.hostname.endsWith('.local'))throw new Error('Per un gateway pubblico è richiesto HTTPS.');
  return url.origin;
}
export function apiPath(raw:unknown):string{
  if(typeof raw!=='string'||raw.length>8192||!raw.startsWith('/api/')||/[\\#\s]/.test(raw))throw new Error('Percorso API non consentito.');
  const pathname=raw.split('?')[0];
  const configuredServer=/^\/api\/workbench\/servers\/configured(?:%3[aA]|:)[a-zA-Z0-9_-]+(?:\/(?:tree|file|upload|trash(?:\/trash_[a-f0-9]{32})?|verify|repositories|git|folders|conversations|terminals|terminal-context|files\/find))?$/.test(pathname);
  if(pathname.includes('%')&&!configuredServer||pathname.split('/').some(part=>part==='.'||part==='..'))throw new Error('Percorso API non consentito.');
  const url=new URL(raw,'https://yed1z.invalid');
  if(url.origin!=='https://yed1z.invalid'||!configuredServer&&!isMediaFile(raw)&&!isMediaPreview(raw)&&!/^\/api\/[a-zA-Z0-9_\/-]+$/.test(url.pathname))throw new Error('Percorso API non consentito.');
  if (url.search) {
    if (/^\/api\/(?:media|studio\/plans)\?conversationId=[a-zA-Z0-9_-]{1,200}$/.test(raw)) return raw;
    const fields = [...url.searchParams.keys()];
    const eventPath = url.pathname === '/api/events' || /^\/api\/runs\/[a-zA-Z0-9_-]+\/events$/.test(url.pathname);
    const eventCursor = eventPath && fields.length === 1 && fields[0] === 'after' && /^\d{1,15}$/.test(url.searchParams.get('after') ?? '');
    const sourcePath = /^\/api\/projects\/[a-zA-Z0-9_-]+\/knowledge\/sources\/[a-zA-Z0-9_-]+$/.test(url.pathname);
    const uniqueKeys = new Set(fields).size === fields.length;
    const params = url.searchParams;
    if (/^\/api\/(?:workbench\/servers\/(?:configured(?:%3[aA]|:))?[a-zA-Z0-9_-]+|projects\/[a-zA-Z0-9_-]+\/files)\/trash$/.test(url.pathname)
        && fields.length===1 && validPreviewPath(params.get('path'),url.pathname.startsWith('/api/workbench/servers/'))) return raw;
    const filesPath=/^\/api\/projects\/[a-zA-Z0-9_-]+\/(?:files|file)$/.test(url.pathname) || /^\/api\/workbench\/servers\/(?:configured(?:%3[aA]|:))?[a-zA-Z0-9_-]+\/(?:tree|file)$/.test(url.pathname);
    const filesQuery=filesPath&&uniqueKeys&&(params.has('previewSha256')
      ? url.pathname.endsWith('/file') && validPreviewQuery(params,url.pathname.startsWith('/api/workbench/servers/'))
      : url.pathname.endsWith('/file') && params.has('view')
      ? fields.length === 2 && params.get('view') === 'explorer' && validPreviewPath(params.get('path'),url.pathname.startsWith('/api/workbench/servers/'))
      : fields.every(field=>{
      const value=params.get(field)!;
      return field==='path'&&value.length<=4096&&!/[\\\x00-\x1f\x7f]/.test(value)&&!value.split('/').includes('..') ||
        field==='cursor'&&/^[a-zA-Z0-9_-]{1,4096}$/.test(value) ||
        field==='view'&&value==='explorer'&&!url.pathname.endsWith('/file');
    }));
    const sourceHash = sourcePath && uniqueKeys && /^[a-f0-9]{64}$/i.test(params.get('hash') ?? '')
      && fields.every(field => field === 'hash' || field === 'historical' && params.get(field) === 'true' ||
        field === 'revision' && /^\d{1,10}$/.test(params.get(field)!));
    const chatIndex = url.pathname === '/api/bootstrap' && uniqueKeys && params.get('threads') === 'index' && fields.every(k=>k==='threads' ||
      k==='limit' && /^\d{1,3}$/.test(params.get(k)!) && Number(params.get(k))>=1 && Number(params.get(k))<=250 ||
      k==='selected' && /^[a-zA-Z0-9_-]{1,200}$/.test(params.get(k)!));
    const messagePage = /^\/api\/conversations\/[a-zA-Z0-9_-]+\/window$/.test(url.pathname)
      && /^\?before=\d{1,10}(?:&limit=[1-9]\d?)?$/.test(url.search)
      && (!params.has('limit') || Number(params.get('limit')) <= MESSAGE_PAGE_SIZE);
    const serverThreads = /^\/api\/workbench\/servers\/(?:configured(?:%3[aA]|:))?[a-zA-Z0-9_-]+\/conversations$/.test(url.pathname);
    const gitPath = params.get('path');
    const gitInspection = /^\/api\/workbench\/servers\/(?:configured(?:%3[aA]|:))?[a-zA-Z0-9_-]+\/git$/.test(url.pathname)
      && uniqueKeys && fields.length === 2 && /^\d{1,15}$/.test(params.get('version') ?? '')
      && gitPath?.startsWith('/') && gitPath.length <= 4096 && !/[\\\x00-\x1f\x7f]/.test(gitPath) && !gitPath.split('/').includes('..');
    const repositories = /^\/api\/workbench\/servers\/(?:configured(?:%3[aA]|:))?[a-zA-Z0-9_-]+\/repositories$/.test(url.pathname)
      && uniqueKeys && fields.every(field => {
        const value = params.get(field)!;
        return field === 'cursor' && /^git_[a-f0-9]{32}$/.test(value) ||
          field === 'root' && value.startsWith('/') && value.length <= 4096 && !/[\\\x00-\x1f\x7f]/.test(value) && !value.split('/').includes('..');
      });
    const fileSearch = /^\/api\/(?:workbench\/servers\/(?:configured(?:%3[aA]|:))?[a-zA-Z0-9_-]+|projects\/[a-zA-Z0-9_-]+)\/files\/find$/.test(url.pathname)
      && uniqueKeys && !!params.get('q') && fields.every(field => field === 'q' && params.get(field)!.length <= (params.get('locate') === 'exact' ? 4096 : 500) && !/[\x00-\x1f\x7f]/.test(params.get(field)!) ||
        field === 'view' && params.get(field) === 'explorer' ||
        field === 'locate' && ['1','exact'].includes(params.get(field)!) && params.get('view') === 'explorer' ||
        field === 'path' && url.pathname.startsWith('/api/workbench/servers/') && params.get(field)!.length <= 4096 &&
        !/[\\\x00-\x1f\x7f]/.test(params.get(field)!) && !params.get(field)!.split('/').includes('..'));
    const conversationPage = (url.pathname === '/api/conversations' || serverThreads) && uniqueKeys && fields.every(field => {
      const value=params.get(field)!;
      if(field==='q')return value.length<=500 && !/[\x00-\x1f\x7f]/.test(value);
      if(field==='device')return url.pathname==='/api/workbench/servers/desktop/conversations' && /^[a-f0-9]{64}$/.test(value);
      if(field==='archived')return serverThreads && value==='1';
      if(field==='projectId')return !serverThreads && /^[a-zA-Z0-9_-]{1,200}$/.test(value);
      if(field==='scope')return value==='mine' || value==='team';
      if(field==='cursor')return /^[a-zA-Z0-9_-]{1,2048}$/.test(value);
      return field==='limit' && /^\d{1,3}$/.test(value) && Number(value)>0 && Number(value)<=100;
    });
    const teamPage = /^\/api\/runs\/[a-zA-Z0-9_-]+\/tasks(?:\/[a-zA-Z0-9_-]+\/messages)?$/.test(url.pathname) && uniqueKeys && fields.every(field=>
      field==='cursor' && /^\d{1,8}$/.test(params.get(field)!) || field==='limit' && /^\d{1,3}$/.test(params.get(field)!) && Number(params.get(field))>0 && Number(params.get(field))<=100);
    const history = (url.pathname === '/api/runs' || url.pathname === '/api/evidence') && uniqueKeys && fields.every(field => {
      const value = params.get(field)!;
      if (field === 'cursor') return /^[a-zA-Z0-9_-]+$/.test(value);
      if (field === 'limit') return /^\d{1,4}$/.test(value) && Number(value) > 0 && Number(value) <= (url.pathname === '/api/runs' ? 200 : 1000);
      return (field === 'projectId' || field === (url.pathname === '/api/runs' ? 'conversationId' : 'runId')) && /^[a-zA-Z0-9_-]+$/.test(value);
    });
    const journey = /^\/api\/projects\/[a-zA-Z0-9_-]+\/journey(?:\/[a-zA-Z0-9_-]+(?:\/notes)?)?$/.test(url.pathname) && uniqueKeys && fields.every(field => {
      const value = params.get(field)!;
      return field === 'limit' && /^\d{1,3}$/.test(value) && Number(value)>0 && Number(value)<=100 ||
        field === 'cursor' && /^[a-zA-Z0-9_-]{1,1600}$/.test(value);
    });
    const candidatePage = /^\/api\/projects\/[a-zA-Z0-9_-]+\/candidates$/.test(url.pathname) && fields.length===1 &&
      fields[0]==='before' && /^[1-9]\d{0,14}$/.test(params.get('before')??'');
    if (!filesQuery && !gitInspection && !repositories && !fileSearch && !chatIndex && !messagePage && !conversationPage && !teamPage && !eventCursor && !sourceHash && !history && !journey && !candidatePage && !isDeliveryDownload(raw)) throw new Error('Parametri API non consentiti.');
  }
  return url.pathname+url.search;
}
export async function boundedJson(response:Response):Promise<unknown>{
  if(!response.body)return null;
  const reader=response.body.getReader(),decoder=new TextDecoder();let text='',bytes=0;
  try{while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;if(bytes>16_000_000)throw new Error('Risposta del gateway troppo grande.');text+=decoder.decode(part.value,{stream:true});}text+=decoder.decode();return JSON.parse(text);}
  finally{await reader.cancel().catch(()=>{});}
}
export async function consumeEvents(response:Response,onEvent:(event:StreamEvent)=>void,signal:AbortSignal,onChunk?:()=>void):Promise<void>{
  if(!response.body||!response.headers.get('content-type')?.includes('text/event-stream')){
    await response.body?.cancel().catch(()=>{});
    throw new Error('Streaming del gateway non disponibile.');
  }
  const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='',data:string[]=[],size=0;
  const dispatch=()=>{if(data.length){const parsed:unknown=JSON.parse(data.join('\n'));if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error('Evento non valido.');onEvent(parsed as StreamEvent);}data=[];size=0;};
  const line=(value:string)=>{if(!value)dispatch();else if(value.startsWith('data:')){const text=value.slice(5).replace(/^ /,'');size+=text.length;if(size>2_000_000)throw new Error('Evento troppo grande.');data.push(text);}};
  const abort=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',abort,{once:true});
  try{
    signal.throwIfAborted();
    for(;;){
      const part=await reader.read();
      signal.throwIfAborted();
      // Only a blank line commits a frame. Leave a truncated tail for replay.
      if(part.done)break;
      onChunk?.();
      buffer+=decoder.decode(part.value,{stream:true});
      if(buffer.length>2_000_000)throw new Error('Evento troppo grande.');
      let boundary:number;
      while((boundary=buffer.indexOf('\n'))>=0){
        line(buffer.slice(0,boundary).replace(/\r$/,''));
        signal.throwIfAborted();
        buffer=buffer.slice(boundary+1);
      }
    }
  }
  finally{signal.removeEventListener('abort',abort);await reader.cancel().catch(()=>{});}
}
export class EditorConnectionDenied extends Error {}
export function secureEditorEndpoint(endpoint: string): void {
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' && !/^(?:localhost|127\.0\.0\.1|\[::1\])$/u.test(url.hostname))
    throw new Error('Per collegare la cartella da un altro computer usa un gateway HTTPS.');
}
export class GatewayClient{
  readonly endpoint:string;private readonly token:string;
  constructor(endpoint:string,token:string){this.endpoint=gatewayUrl(endpoint);this.token=token;}
  /** A guest bootstrap can succeed without a key. Verify the bearer identity instead. */
  async verifyKey(): Promise<boolean> {
    const signal = AbortSignal.timeout(15_000);
    let response = await this.request('POST','/api/auth/verify',{},signal);
    // Older self-hosted gateways may only support bootstrap.
    const legacy = response.status === 404 || response.status === 405;
    if (legacy) {
      await response.body?.cancel();
      response = await this.request('GET','/api/bootstrap?threads=index&limit=1',undefined,signal);
    }
    const data = await boundedJson(response).catch(() => undefined) as {ok?:unknown;user?:{id?:unknown}} | undefined;
    if (response.status === 401 || response.status === 403) return false;
    if (response.status === 429) throw new Error('Troppi tentativi. Attendi un minuto e riprova.');
    if (!response.ok) throw new Error('Il gateway non ha potuto verificare la chiave (HTTP ' + response.status + '). Riprova.');
    if (!data?.user || typeof data.user.id !== 'string' || !data.user.id || (!legacy && data.ok !== true)) {
      throw new Error('La risposta del gateway non è valida. Controlla la connessione.');
    }
    return data.user.id !== 'guest';
  }
  /** Validate one destination afresh without loading messages, evidence or
   * model data. Only an unsupported route on an older gateway uses bootstrap. */
  async fileContext(conversationId?: string): Promise<ChatFileContext | undefined> {
    secureEditorEndpoint(this.endpoint);
    const signal = AbortSignal.timeout(15_000);
    if (conversationId !== undefined) {
      if (!/^[a-zA-Z0-9_-]{1,200}$/u.test(conversationId)) throw new Error('Conversazione non valida.');
      const response = await this.request('GET','/api/conversations/'+conversationId+'/file-context',undefined,signal);
      const data = await boundedJson(response) as ChatFileContext & {code?:string};
      if (response.ok) return data;
      if (response.status !== 404 || data?.code !== 'NOT_FOUND') return;
    }
    const url = '/api/bootstrap?threads=index&limit=1' + (conversationId ? '&selected='+conversationId : '');
    const response = await this.request('GET',url,undefined,signal);
    const data = await boundedJson(response);
    if (response.ok) return data as ChatFileContext;
  }
  async editorRequest<T>(projectId:string, action:'poll'|'confirm'|'complete'|'disconnect', body:Record<string,unknown>, signal:AbortSignal):Promise<T> {
    secureEditorEndpoint(this.endpoint);
    if (!/^[a-zA-Z0-9_-]{1,200}$/u.test(projectId)) throw new Error('Progetto non valido.');
    const response = await fetch(this.endpoint+'/api/editor-workspaces/'+projectId+'/'+action,{
      method:'POST',signal:AbortSignal.any([signal,AbortSignal.timeout(16_000)]),redirect:'error',
      headers:{ Authorization:'Bearer '+this.token,'Content-Type':'application/json' },
      body:JSON.stringify(body),
    });
    const data = await boundedJson(response).catch(error=>{
      if(response.ok)throw error;
      return null;
    }) as {error?:string;ok?:unknown;job?:unknown} | null;
    if ([401,403,404].includes(response.status)) throw new EditorConnectionDenied(data?.error ?? 'Accesso alla cartella di VS Code revocato.');
    if (!response.ok) throw new Error(data?.error ?? 'Connessione alla cartella di VS Code non riuscita.');
    // Transport success alone is never confirmation to execute a workspace job.
    if (action === 'poll' ? !(data?.job === null || typeof data?.job === 'object' && !Array.isArray(data.job)) : data?.ok !== true)
      throw new Error('Il gateway non ha confermato la richiesta della cartella di VS Code.');
    return data as T;
  }
  async request(method:string,path:string,body:unknown,signal:AbortSignal):Promise<Response>{
    const target = apiPath(path);
    const scopedPut = method === 'PUT' && [
      /^\/api\/projects\/[a-zA-Z0-9_-]+\/journey\/[a-zA-Z0-9_-]+\/share$/,
      /^\/api\/accounts\/[a-zA-Z0-9_-]+\/delegates$/,
      /^\/api\/projects\/[a-zA-Z0-9_-]+\/drafts\/[a-zA-Z0-9_-]+$/,
      /^\/api\/conversations\/[a-zA-Z0-9_-]+\/checkpoint$/,
      /^\/api\/projects\/[a-zA-Z0-9_-]+\/team-profile$/,
      /^\/api\/runs\/[a-zA-Z0-9_-]+\/grants$/,
    ].some(pattern => pattern.test(target));
    if(!scopedPut&&!['GET','POST','PATCH','DELETE'].includes(method))throw new Error('Metodo API non consentito.');
    const text = method === 'GET' ? undefined : JSON.stringify(body ?? {});
    const limit = method === 'POST' && target === '/api/artifacts' ? MAX_ATTACHMENT_REQUEST_BYTES
      : (method==='POST' && target==='/api/media') || isConversationTransfer(method, target) || isExplorerUpload(method, target) ? 7 * 1024 * 1024 : 3_000_000;
    if(text&&Buffer.byteLength(text)>limit)throw new Error('Richiesta troppo grande.');
    return await fetch(this.endpoint+target,{method,signal,redirect:'error',headers:{Authorization:'Bearer '+this.token,'Content-Type':'application/json','X-Client-App':'yed1z-vscode'},...(text===undefined?{}:{body:text})});
  }
}
