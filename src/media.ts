import {studioType,studioRoles,shotType,canUse,cpuGroup} from './studio/operations.ts';
import {paramsFor} from './media/parameters.ts';
import {reserveMedia} from './media/storage.ts';
import {StudioPlans} from './studio/plans.ts';
import type {Finishing} from './studio/finishing.ts';
import type {QueueWait} from './scheduler.ts';
import {capacity} from './studio/capacity.ts';
import {randomInt} from 'node:crypto';
import {mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import type {Catalog} from './catalog.ts';
import type {Conversation,User,MediaJob,MediaModel,MediaType} from './contracts.ts';
import type {Knowledge} from './knowledge.ts';
import {turnAttachments} from './attachment-scope.ts';
import {AppError,assert,hash,id,integer,now,object,str} from './util.ts';
import {type Registry} from './media/catalog.ts';
import {MediaAdmission,mediaGroup} from './media/admission.ts';
import {decodeFile,describeFile,requiredOutput} from './media/files.ts';
import {runOnEvo,awaitIdle,mediaConfigured,type Worker} from './media/worker.ts';

interface Entry {
    id:string;ownerId:string;projectId:string;conversationId:string;revision:number;
    job:MediaJob;roles?:string[];links?:{jobId:string;name:string;digest:string}[];cuts?:{startFrame:number;frames:number}[];attachmentId?:string;inputJobId?:string;uncertain?:boolean;background?:boolean;
}
export interface GenerateInput {
    type:MediaType;modelId?:string;prompt:string;seed?:number;width?:number;height?:number;
    conversationId:string;runId:string;callId:string;inputJobId?:string;inputIndex?:number;attachmentId?:string;
    params?:Omit<MediaJob['params'],'prompt'|'width'|'height'>;
}
const active=(e:Entry)=>['queued','running'].includes(e.job.status);
const kind='media-job';
const unavailable=()=>new AppError(409,'MEDIA_CHANGED','Il modello o la destinazione del lavoro sono cambiati.');
const pinned=(model:MediaModel)=>JSON.stringify({...model,busy:false,queue:0});
const nullable=(v:unknown)=>typeof v==='number' && Number.isFinite(v) && v>=0?v:null;

// Only the coordinator can link a job to a tool action. This is also the
// idempotency key used before actionId was included in the manifest.
const chatJobId=(user:string,chat:string,run:string,action:string)=>
    'media_'+hash(JSON.stringify([user,chat,run,action]));

export class MediaService {
    readonly plans:StudioPlans;
    private catalog:Catalog;
    private knowledge:Knowledge;
    private registry:Registry;
    private admission:MediaAdmission;
    private worker:Worker;
    private finishing?:Finishing;
    private shutdown=new AbortController();
    private active=new Map<string,{cancel:AbortController;done:Promise<void>}>();
    private timer?:NodeJS.Timeout;
    private recovery?:Promise<void>;
    private get store(){return this.catalog.store;}
    constructor(catalog:Catalog,knowledge:Knowledge,registry:Registry,worker:Worker=runOnEvo,finishing?:Finishing){
        this.plans=new StudioPlans(catalog.store,this);
        this.finishing=finishing;
        if(finishing)catalog.scheduler.ensureGroup({id:cpuGroup,label:'Studio CPU',nodeIds:[],capacity:1},true);
        this.catalog=catalog;this.knowledge=knowledge;this.worker=worker;this.registry=registry;
        this.admission=new MediaAdmission(catalog,worker===runOnEvo);
    }
    hasStudio(user:User){
        return this.allowed(user)&&!!this.finishing&&(!this.finishing.users||this.finishing.users.has(user.id));
    }
    private allowed(u:User){
        const team=this.catalog.config.inferenceTeamUserIds;
        return u.role!=='viewer' && (!team || team.includes(u.id));
    }
    models(user:User):MediaModel[]{
        if(!this.allowed(user))return [];
        const {busyResourceIds,queueCount}=this.catalog.scheduler.inspect([mediaGroup]);
        const models=(this.worker===runOnEvo&&!mediaConfigured?[]:this.registry()).map(m=>({...m,busy:!!busyResourceIds.length,queue:queueCount}));
        if(this.finishing&&this.hasStudio(user)){
            const cpu=this.catalog.scheduler.inspect([cpuGroup]);
            models.push(...this.finishing.registry().map(m=>({...m,busy:!!cpu.busyResourceIds.length,queue:cpu.queueCount})));
        }
        return models;
    }
    chat(user:User,key:string){
        const u=this.store.require<User>('user',user.id);
        assert(this.allowed(u),403,'MEDIA_ACCESS','Accesso ai generatori non disponibile.');
        const chat=this.store.own<Conversation>(u,'conversation',key);
        this.store.projectFor(u,chat.projectId);
        return chat;
    }
    private authorized(user:User,entry:Entry){
        const c=this.chat(user,entry.conversationId);
        if(c.projectId!==entry.projectId || user.id!==entry.ownerId || (c.historyRevision??0)!==entry.revision)throw unavailable();
        return c;
    }
    private dir(key:string){return join(this.store.directory,'media',key);}
    private entries(user:User,conversation?:string,successOnly=false){
        const rows=this.store.db.prepare(`SELECT j.data FROM entities j JOIN entities c
            ON c.id=json_extract(j.data,'$.conversationId') AND c.kind='conversation' AND c.owner=j.owner AND c.project=j.project
            WHERE j.kind=? AND j.owner=? AND COALESCE(json_extract(c.data,'$.historyRevision'),0)=json_extract(j.data,'$.revision')
            ${conversation?"AND c.id=?":""} ${successOnly?"AND json_extract(j.data,'$.job.status')='succeeded'":""}
            ORDER BY j.updated DESC LIMIT ${successOnly?8:200}`).all(kind,user.id,...(conversation?[conversation]:[]));
        return rows.map(r=>JSON.parse(String(r.data)) as Entry);
    }
    list(user:User,conversationId?:string):MediaJob[]{
        if(!this.allowed(user))return [];
        const chat=conversationId ? this.chat(user,conversationId) : undefined;
        const recent=this.entries(user,conversationId);
        if(chat && recent.length===200){
            const latest=new Set(recent.map(e=>e.id));
            const older=this.store.db.prepare(`SELECT data FROM entities WHERE kind=? AND owner=? AND project=? AND
                json_extract(data,'$.conversationId')=? AND json_extract(data,'$.revision')=? AND json_extract(data,'$.job.retained')=1 LIMIT 128`)
                .all(kind,user.id,chat.projectId,chat.id,chat.historyRevision??0);
            for(const r of older){
                const entry=JSON.parse(String(r.data)) as Entry;
                if(!latest.has(entry.id))recent.push(entry);
            }
        }
        const jobs=recent.flatMap(e=>{
            try{this.store.projectFor(user,e.projectId);return [e.job];}catch{return [];}
        });
        // Older jobs can be restored exactly, even when a batch produced
        // several images. Never infer the pairing from order or prompt text.
        if (chat) {
            const legacy=new Map(jobs.filter(j=>j.runId && !j.actionId).map(j=>[j.job_id,j]));
            if (legacy.size) for (const message of chat.messages) {
                if (message.role!=='assistant' || !message.runId) continue;
                for (const action of message.actions ?? []) {
                    if (action.title!=='generate_asset' || !action.id) continue;
                    const job=legacy.get(chatJobId(user.id,chat.id,message.runId,action.id));
                    if (job?.runId===message.runId) job.actionId=action.id;
                }
            }
        }
        return jobs;
    }
    latest(user:User,conversationId:string){
        try {
            this.chat(user,conversationId);
            return this.entries(user,conversationId,true).map(e=>e.job);
        } catch{return [];}
    }
    get(user:User,key:string){
        const entry=this.store.own<Entry>(user,kind,key);
        this.authorized(user,entry);
        return entry.job;
    }
    file(user:User,key:string,name:string){
        const job=this.get(user,key);
        const file=job.outputs.find(f=>f.name===name);
        assert(job.status==='succeeded'&&file,404,'MEDIA_FILE','File non disponibile.');
        const bytes=readFileSync(join(this.dir(key),name));
        assert(hash(bytes)===file.sha256,409,'MEDIA_DIGEST','File diverso dalla ricevuta originale.');
        return {file,bytes};
    }
    private validate(user:User,entry:Entry){
        const chat=this.authorized(user,entry);
        if(entry.attachmentId){
            const [artifact]=turnAttachments(this.store,user,chat,[entry.attachmentId]);
            assert(chat.messages.some(m=>m.attachmentIds?.includes(artifact.id))&&artifact.mime===entry.job.inputs[0]?.mime,
                403,'MEDIA_SOURCE','Usa un’immagine allegata alla conversazione.');
        }
        if(entry.inputJobId)assert(this.get(user,entry.inputJobId).conversationId===entry.conversationId,
            403,'MEDIA_SOURCE','Scegli un risultato di questa conversazione.');
        for(const link of entry.links??[]){
            const source=this.get(user,link.jobId);
            assert(source.status==='succeeded'&&source.conversationId===chat.id&&source.outputs.some(f=>f.name===link.name&&f.sha256===link.digest),
                409,'STUDIO_SOURCE','Sorgente non più disponibile.');
        }
        const model=this.models(this.store.require<User>('user',user.id)).find(m=>m.id===entry.job.model.id);
        if(!model || pinned(model)!==pinned(entry.job.model))throw unavailable();
    }
    submit(user:User,input:unknown,run?:{runId:string;callId:string;revalidate?:()=>void},
        plan?:{id:string;stageId:string;attempt:number;check:()=>void}){
        this.shutdown.signal.throwIfAborted();
        const b=object(input);
        const c=this.chat(user,str(b.conversationId,'Conversazione'));
        const key=run?chatJobId(user.id,c.id,run.runId,run.callId):plan?
            chatJobId(user.id,c.id,plan.id,plan.stageId+'-'+plan.attempt):id('media');
        if((run||plan) && this.store.get<Entry>(kind,key)){
            assert(!plan,409,'STUDIO_REPLAY','Fase già registrata.');
            return this.get(user,key);
        }
        const type=b.type as MediaType;
        const model=this.models(user).find(m=>(b.modelId===undefined || b.modelId===m.id)&&m.types.includes(type));
        assert(model,409,'MEDIA_MODEL','Generatore non disponibile per questa operazione.');
        const params=paramsFor(b,type);
        if(!model.procedural && type.startsWith('image.')){
            params.steps??=type==='image.edit'?40:4;
            params.views??=1;
            assert(type!=='image.texture'||params.views===1,400,'MEDIA_VIEWS','Richiedi una texture per volta.');
        }
        const pending=this.store.db.prepare("SELECT count(*) AS n FROM entities WHERE kind=? AND owner=? AND json_extract(data,'$.job.status') IN ('queued','running')").get(kind,user.id)!;
        assert(Number(pending.n)<16,429,'MEDIA_LIMIT','Coda multimediale piena. Attendi il completamento di un lavoro.');
        const origins:(string|undefined)[]=[];
        const roles:string[]=[],links:NonNullable<Entry['links']>=[],cuts:NonNullable<Entry['cuts']>=[];
        const files:Array<{file:MediaJob["inputs"][number];bytes:Buffer}>=[];
        const attachmentId=b.attachmentId===undefined?undefined:str(b.attachmentId,'Allegato');
        const inputJobId=b.inputJobId===undefined?undefined:str(b.inputJobId,'Origine');
        assert([attachmentId,inputJobId,b.inputs].filter(Boolean).length<=1,400,'MEDIA_INPUT','Scegli una sola origine dei file.');
        assert(b.inputIndex===undefined||inputJobId,400,'MEDIA_INPUT','Indica il lavoro di origine della vista.');
        if(!studioType(type))assert(b.auxiliary===undefined&&b.cuts===undefined,400,'STUDIO_INPUT','Ingressi non compatibili.');
        if(model.id==='sprite-rig')assert(inputJobId,400,'MEDIA_SPRITE','Indica il lavoro che ha generato la mesh in questa chat.');
        if(attachmentId){
            const [a]=turnAttachments(this.store,user,c,[attachmentId]);
            assert(['image/png','image/jpeg','image/webp'].includes(a.mime)&&c.messages.some(m=>m.attachmentIds?.includes(a.id)),
                400,'MEDIA_INPUT','Allega alla chat un’immagine PNG, JPEG o WebP.');
            const {bytes}=this.knowledge.artifactBytes(user,a.id);
            files.push({file:describeFile('input.'+a.mime.split('/')[1],bytes,true),bytes});
        }else if(inputJobId){
            const source=this.get(user,inputJobId);
            assert(source.conversationId===c.id && source.outputs.length,400,'MEDIA_INPUT','Scegli un risultato di questa conversazione.');
            if(model.id==='sprite-rig')assert(['sprite-extrude','triposr'].includes(source.model.id),
                400,'MEDIA_SPRITE','Usa il GLB di Sprite 3D o TripoSR prodotto nella chat.');
            const index=integer(b.inputIndex,0,0,source.outputs.length-1);
            const {bytes,file}=this.file(user,inputJobId,source.outputs[index].name);
            links.push({jobId:inputJobId,name:file.name,digest:file.sha256});
            origins[0]=inputJobId;
            files.push({file:describeFile(file.name,bytes,true),bytes});
        }else if(b.inputs!==undefined){
            assert(!run && Array.isArray(b.inputs)&&b.inputs.length<=3,400,'MEDIA_INPUT','Massimo tre file.');
            for(const f of b.inputs)files.push(decodeFile(f,true));
        }
        if(studioType(type)){
            assert(this.finishing && files.length<=1 && files.every(f=>canUse(type,f.file.mime)),400,'STUDIO_INPUT','Formato sorgente non compatibile.');
            assert(!params.mask||model.autoDepth,400,'STUDIO_MASK','Segmentazione non configurata.');
            assert(!params.depth||model.autoDepth&&(files.length||b.cuts),400,'STUDIO_DEPTH','La profondità automatica richiede il modello e una sorgente.');
            assert(!(params.startFrame||params.track)||files[0]?.file.mime==='video/mp4',400,'STUDIO_FRAME','Il fotogramma iniziale richiede un video.');
            if(files.length)roles.push('source');
            const add=(role:string,value:unknown,mime:string)=>{
                const spec=object(value);
                if(!run&&!plan&&role!=='cut'&&spec.base64!==undefined){
                    const item=decodeFile(spec,true);
                    const ext=item.file.mime;
                    assert(ext===mime || role==='motion'&&ext==='application/x-npz' ||
                        (role==='mask'||role==='depth')&&ext==='video/mp4',400,'STUDIO_INPUT','Formato non compatibile con il ruolo.');
                    files.push(item);roles.push(role);return;
                }
                const jobId=str(spec.jobId,'Origine');
                const source=this.get(user,jobId);
                const index=integer(spec.index,0,0,source.outputs.length-1);
                const file=source.outputs[index];
                assert(source.conversationId===c.id && file && (file.mime===mime || (role==='mask'||role==='depth') && file.mime==='video/mp4'),400,'STUDIO_INPUT','Usa un risultato compatibile della stessa chat.');
                assert(files.reduce((n,f)=>n+f.bytes.length,0)+file.bytes<=64*1024**2,413,'STUDIO_INPUT','Ingressi superiori a 64 MiB.');
                origins[files.length]=jobId;
                files.push(this.file(user,jobId,file.name));
                roles.push(role);links.push({jobId,name:file.name,digest:file.sha256});
            };
            if(b.cuts!==undefined){
                assert(shotType(type)&&!files.length&&Array.isArray(b.cuts)&&b.cuts.length>0&&b.cuts.length<=8,400,'STUDIO_CUTS','Indica fino a otto clip.');
                for(const cut of b.cuts){
                    const data=object(cut);
                    assert(data.frames!==undefined,400,'STUDIO_CUTS','Indica la durata di ogni taglio.');
                    add('cut',data,'video/mp4');
                    const frames=integer(data.frames,0,1,240);
                    cuts.push({frames,startFrame:integer(data.startFrame,0,0,3600-frames)});
                }
                assert(cuts.reduce((n,x)=>n+x.frames,0)===params.frames,400,'STUDIO_CUTS','La durata dei tagli non coincide.');
            }
            if(b.auxiliary!==undefined)for(const [role,value] of Object.entries(object(b.auxiliary))){
                assert(studioRoles(type).some(r=>r===role),400,'STUDIO_ROLE','Ruolo non previsto.');
                add(role,value,shotType(type)||role==='material'?'image/png':'model/gltf-binary');
            }
        }
        const count=files.length;
        if(model.id==='sprite-extrude'){
            params.target_polygons??=16000;
            assert(files[0]?.file.mime==='image/png',400,'MEDIA_SPRITE','Allega uno sprite PNG con sfondo trasparente.');
        }
        if(!studioType(type))assert(type==='rig.auto'?count===1&&files[0].file.mime==='model/gltf-binary':
            files.every(f=>f.file.mime.startsWith('image/')) && (type==='image.edit'?count>=1:type==='mesh.from_image'?count===1:type==='video.generate'?count<=1:count===0),
            400,'MEDIA_INPUT','I file forniti non sono compatibili con il lavoro.');
        reserveMedia(this.store,user.id,files.reduce((n,f)=>n+f.bytes.length,0));
        const job:MediaJob={job_id:key,conversationId:c.id,...(inputJobId&&{parentJobId:inputJobId}),
            ...(plan&&{planId:plan.id,stageId:plan.stageId}),...(run && {runId:run.runId,actionId:run.callId}),type,model,params,
            seed:integer(b.seed,randomInt(0x80000000),0,0x7fffffff),created_at:now(),status:'queued',progress:0,
            inputs:files.map(f=>f.file),outputs:[],
            ...(studioType(type)&&{sources:files.map(({file},i)=>({role:roles[i],jobId:origins[i],name:file.name,sha256:file.sha256,...cuts[i]}))}),
            metrics:{duration_s:null,...(type==='video.generate' && {clip_duration_s:null}),peak_vram_mb:null,triangles:null,bones:null,frames:null,fps:null},
            host:{gpu:'',driver:'',cuda:null}};
        const entry:Entry={id:key,ownerId:user.id,projectId:c.projectId,conversationId:c.id,revision:c.historyRevision??0,job,attachmentId,inputJobId,...(!run&&b.background===true&&{background:true}),
            ...(roles.length&&{roles}),...(links.length&&{links}),...(cuts.length&&{cuts})};
        const dir=this.dir(key);
        mkdirSync(join(this.store.directory,'media'),{recursive:true,mode:0o700});
        mkdirSync(dir,{mode:0o700});
        try {
            files.forEach(({bytes},i)=>writeFileSync(join(dir,'input-'+i),bytes,{flag:'wx',mode:0o600}));
            this.store.put(kind,entry);
        } catch(error){rmSync(dir,{recursive:true,force:true});throw error;}
        this.start(entry,plan?.check??run?.revalidate);
        return job;
    }
    async generate(user:User,input:GenerateInput,signal:AbortSignal,revalidate?:()=>void){
        signal.throwIfAborted();
        const job=this.submit(user,input,{runId:input.runId,callId:input.callId,revalidate});
        const active=this.active.get(job.job_id);
        if(active){
            const abort=()=>active.cancel.abort();
            signal.addEventListener('abort',abort,{once:true});
            try{await active.done;}finally{signal.removeEventListener('abort',abort);}
        }
        return this.get(user,job.job_id);
    }
    async wait(user:User,key:string){
        await this.active.get(key)?.done;
        return this.get(user,key);
    }
    retain(user:User,key:string,keep:boolean){
        const job=this.get(user,key);
        assert(job.status==='succeeded',409,'STUDIO_RETAIN','Completa prima il lavoro.');
        const entry=this.store.own<Entry>(user,kind,key);
        if(keep&&!job.retained){
            const rows=this.store.db.prepare("SELECT count(*) AS n, sum(json_extract(o.value,'$.bytes')) AS total FROM entities e, json_each(e.data,'$.job.outputs') o WHERE e.kind=? AND e.owner=? AND json_extract(e.data,'$.job.retained')=1").get(kind,user.id)!;
            assert(Number(rows.n)+job.outputs.length<=128 && Number(rows.total)+job.outputs.reduce((sum,f)=>sum+f.bytes,0)<=512*1024**2,409,'STUDIO_QUOTA','Limite libreria raggiunto. Rimuovi prima una revisione.');
            for(const f of job.outputs)this.file(user,key,f.name);
        }
        if(!keep && job.retained)reserveMedia(this.store,user.id,job.outputs.reduce((sum,f)=>sum+f.bytes,0),true);
        entry.job.retained=keep;
        this.store.put(kind,entry);
        return entry.job;
    }
    private start(entry:Entry,revalidate?:()=>void){
        const cancel=new AbortController();
        const done=this.execute(entry,AbortSignal.any([cancel.signal,this.shutdown.signal]),revalidate)
            .finally(()=>this.active.delete(entry.id));
        this.active.set(entry.id,{cancel,done});
        void done.catch(()=>process.stderr.write('[yed1z] Registrazione lavoro multimediale non riuscita.\n'));
    }
    private async execute(e:Entry,signal:AbortSignal,revalidate?:()=>void){
        const job=e.job;
        let release:(()=>void)|undefined;
        let started:number|undefined;
        const persist=()=>this.store.put(kind,e);
        try {
            const user=this.store.require<User>('user',e.ownerId);
            const check=()=>{signal.throwIfAborted();revalidate?.();this.validate(user,e);};
            const scope={userId:e.ownerId,projectId:e.projectId};
            const onQueued=(wait:QueueWait)=>{if(job.position!==wait.position){job.position=wait.position;persist();}};
            const finishing=studioType(job.type);
            release=finishing?await this.catalog.scheduler.acquire([cpuGroup],signal,{scope,onQueued,priority:'background'}):
                await this.admission.reserve(signal,{scope,onQueued,...((job.planId||e.background)&&{priority:'background' as const})},check);
            check();
            if (this.worker===runOnEvo && job.model.node==='EVO02') {
                const budget=capacity(this.catalog.telemetry.get('strix02'),'unified',job.model.vram_mb);
                assert(budget!=='disk',503,'MEDIA_DISK','Spazio insufficiente sul nodo multimediale.');
                assert(budget!=='memory',503,'MEDIA_MEMORY','Memoria condivisa insufficiente per questo generatore.');
            }
            const inputs=job.inputs.map((file,i)=>{
                const data=readFileSync(join(this.dir(e.id),'input-'+i));
                assert(hash(data)===file.sha256,409,'MEDIA_DIGEST','File di origine cambiato.');
                return {name:file.name,base64:data.toString('base64')};
            });
            delete job.position;
            job.status='running';job.started_at=now();
            persist();
            started=performance.now();
            const execute=finishing?this.finishing?.worker:this.worker;
            assert(execute,409,'STUDIO_DISABLED','Worker non disponibile.');
            const result=await execute({...(e.roles&&{roles:e.roles}),...(e.cuts&&{cuts:e.cuts}),modelId:job.model.id,type:job.type,seed:job.seed,...job.params,params:job.params,inputs},signal,value=>{
                if(!signal.aborted && Number.isFinite(value) && Math.floor(value)>(job.progress??0)){
                    job.progress=Math.min(99,Math.floor(value));persist();
                }
            });
            check();
            const outputs=result.outputs;
            assert(Array.isArray(outputs)&&outputs.length>0&&outputs.length<=8,502,'MEDIA_OUTPUT','File di risposta mancanti.');
            const files=outputs.map(o=>decodeFile(o,false));
            const extensions=files.map(f=>f.file.name.split('.').at(-1)!);
            const wanted=requiredOutput[job.type];
            assert(extensions[0]===wanted && (finishing || extensions.filter(ext=>ext===wanted).length===(job.params.views??1) && extensions.every(ext=>ext===wanted || job.params.export?.includes(ext))) &&
                (!job.params.export || job.params.export.every(ext=>extensions.includes(ext))) &&
                new Set(files.map(f=>f.file.name.toLowerCase())).size===files.length &&
                files.reduce((total,x)=>total+x.bytes.length,0)<=64*1024**2,502,'MEDIA_OUTPUT','Il risultato non corrisponde alla richiesta.');
            const metrics=object(result.metrics),host=object(result.host);
            for(const key of ['peak_vram_mb','triangles','bones','fps','frames'] as const)job.metrics[key]=nullable(metrics[key]);
            if(finishing)job.metrics.animations=nullable(metrics.animations);
            if(job.type==='video.generate'||shotType(job.type)){
                const {frames,fps}=job.metrics;
                assert(frames && fps && (job.model.id!=='wan22-ti2v-5b' && !shotType(job.type) || (frames===job.params.frames && fps===24)),502,'MEDIA_VIDEO','Durata o frequenza del video non valida.');
                job.metrics.clip_duration_s=frames/fps;
            }
            job.host={gpu:str(host.gpu,'GPU',150),driver:str(host.driver,'Driver',150),cuda:host.cuda?str(host.cuda,'CUDA',50):null};
            for(const {file,bytes} of files)writeFileSync(join(this.dir(e.id),file.name),bytes,{mode:0o600,flag:'wx'});
            job.outputs=files.map(x=>x.file);
            job.status='succeeded';job.progress=100;
        }catch(error){
            if(!job.outputs.length&&job.status==='running')rmSync(this.dir(e.id),{recursive:true,force:true});
            if(this.shutdown.signal.aborted && job.status==='queued')return;
            if(error instanceof AppError && error.code==='MEDIA_UNCERTAIN' && this.worker===runOnEvo){
                e.uncertain=true;persist();
                try{await awaitIdle(this.shutdown.signal);delete e.uncertain;}catch{/* restart will repeat the idle proof */}
            }
            job.status=signal.aborted?'cancelled':'failed';
            job.error=signal.aborted?'Generazione annullata.':error instanceof AppError?error.message:'Elaborazione non riuscita. Controlla il generatore locale.';
        }finally{
            try{
                if(!active(e)){
                    delete job.position;
                    job.finished_at=now();
                    if(started!==undefined)job.metrics.duration_s=(performance.now()-started)/1000;
                    persist();
                    this.discardInputs(e);
                }
            }finally{release?.();}
        }
    }
    async cancel(user:User,key:string){
        this.get(user,key);
        const active=this.active.get(key);
        active?.cancel.abort();
        await active?.done;
        return this.get(user,key);
    }
    remove(user:User,key:string){
        this.get(user,key);
        const entry=this.store.own<Entry>(user,kind,key);
        assert(!active(entry)&&!entry.uncertain,409,'MEDIA_ACTIVE','Annulla prima il lavoro e attendi la conferma.');
        assert(!entry.job.retained,409,'STUDIO_RETAIN','Rendi temporanea la revisione prima di eliminarla.');
        this.purge(key);
    }
    private discardInputs(e:Entry){
        e.job.inputs.forEach((_,i)=>rmSync(join(this.dir(e.id),'input-'+i),{force:true}));
    }
    private purge(key:string){
        rmSync(this.dir(key),{recursive:true,force:true});
        this.store.remove(kind,key);
    }
    private sweep(){
        for(const entry of this.store.all<Entry>(kind)){
            if(active(entry)||entry.uncertain)continue;
            const c=this.store.get<Conversation>('conversation',entry.conversationId);
            if(!c || entry.revision!==(c.historyRevision??0) || !entry.job.retained&&Date.parse(entry.job.finished_at!)<Date.now()-8*86400000)
                try{this.purge(entry.id);}catch{process.stderr.write('[yed1z] Pulizia multimediale rinviata.\n');}
        }
    }
    recover(){
        const rows=this.store.all<Entry>(kind).reverse();
        for(const e of rows)if(studioType(e.job.type) && (e.job.status==='running'||e.job.status==='queued')){
            e.job.status='cancelled';e.job.error='Sessione interrotta. Lavoro Studio non ripetuto.';e.job.finished_at=now();
            delete e.job.position;
            this.store.put(kind,e);
            rmSync(this.dir(e.id),{recursive:true,force:true});
        }
        const interrupted=rows.filter(e=>e.job.status==='running'||e.uncertain);
        if(interrupted.length){
            this.recovery=this.admission.reconcile(this.shutdown.signal).then(()=>{
                for(const e of interrupted){
                    delete e.uncertain;
                    e.job.status='failed';e.job.error='Sessione interrotta. GPU libera, lavoro non ripetuto.';e.job.finished_at=now();
                    this.store.put(kind,e);
                    this.discardInputs(e);
                }
            }).catch(()=>{});
        }
        for(const e of rows)if(e.job.status==='queued'){
            if(!e.job.runId&&!e.job.planId&&!e.background){this.start(e);continue;}
            // The chat operation is no longer live. A restart is not consent
            // to dispatch its pending effects after the turn was interrupted.
            delete e.job.position;
            e.job.status='cancelled';e.job.error='Turno interrotto prima della generazione.';e.job.finished_at=now();
            this.store.put(kind,e);
            this.discardInputs(e);
        }
        this.plans.recover();
        this.timer=setInterval(()=>{this.sweep();this.plans.sweep();},3600000);
        this.timer.unref();
    }
    async close(){
        clearInterval(this.timer);
        this.shutdown.abort();
        await Promise.allSettled([...this.active.values()].map(s=>s.done));
        await this.recovery;
        await this.plans.close();
    }
}
