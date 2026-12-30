import {randomInt} from 'node:crypto';
import type {Conversation,User,MediaJob} from '../contracts.ts';
import type {Store} from '../store.ts';
import type {MediaService} from '../media.ts';
import {AppError,assert,hash,now,str} from '../util.ts';
import {exact,readSteps,pin,type Production,type Link,type Step} from './plan-schema.ts';

const kind='studio-plan';
const verified=(condition:unknown)=>assert(condition,409,'STUDIO_CHANGED','Fase, modello o sorgente cambiata. Controlla la ricevuta.');
const terminal=(p:Production)=>p.state==='succeeded'||p.state==='cancelled';
const present=(plan:Production)=>{
    const {signature:_,ownerId:__,revision:___,...data}=plan;
    return data;
};

export class StudioPlans {
    private store:Store;
    private media:MediaService;
    private running=new Map<string,Promise<void>>();
    constructor(store:Store,media:MediaService){this.store=store;this.media=media;}
    private persist(p:Production){
        p.updatedAt=now();
        p.version++;
        this.store.put(kind,p);
    }
    private authorized(user:User,id:string){
        const p=this.store.own<Production>(user,kind,id);
        const chat=this.media.chat(user,p.conversationId);
        verified(chat.projectId===p.projectId && (chat.historyRevision??0)===p.revision);
        return p;
    }
    get(user:User,id:string){return present(this.authorized(user,id));}
    list(user:User,conversation:string){
        const chat=this.media.chat(user,str(conversation,'Conversazione'));
        return this.store.db.prepare(`SELECT data FROM entities WHERE owner=? AND kind=? AND project=?
            AND json_extract(data,'$.conversationId')=? AND json_extract(data,'$.revision')=? ORDER BY updated DESC LIMIT 128`)
            .all(user.id,kind,chat.projectId,conversation,chat.historyRevision??0).map(x=>present(JSON.parse(String(x.data)) as Production));
    }
    create(user:User,value:unknown){
        const b=exact(value,['conversationId','requestId','steps']);
        const chat=this.media.chat(user,str(b.conversationId,'Conversazione'));
        const request=str(b.requestId,'Richiesta',100);
        assert(/^[a-zA-Z0-9_-]{8,100}$/.test(request),400,'STUDIO_REQUEST','Identificatore non valido.');
        const id='plan_'+hash(JSON.stringify([user.id,chat.id,chat.historyRevision??0,request]));
        const signature=hash(JSON.stringify(b.steps??null));
        if(this.store.get(kind,id)){
            const saved=this.authorized(user,id);
            verified(saved.signature===signature);
            return present(saved);
        }
        // Removing a plan hides it from the list. Its receipts can outlive
        // the plan and must never be attached to a different request.
        const old=this.store.db.prepare(`SELECT 1 FROM entities WHERE kind='media-job' AND owner=?
            AND json_extract(data,'$.job.planId')=? LIMIT 1`).get(user.id,id);
        assert(!old,409,'STUDIO_REPLAY','Esistono già ricevute per questa produzione. Avvia una nuova richiesta.');
        const count=this.store.db.prepare(`SELECT count(*) AS total,
            sum(json_extract(data,'$.state')='running') AS active FROM entities WHERE kind=? AND owner=?`).get(kind,user.id)!;
        assert(Number(count.active)<4 && Number(count.total)<128,429,'STUDIO_LIMIT','Limite produzioni raggiunto. Chiudi o rimuovi una produzione.');
        const steps=readSteps(b.steps,this.media.models(user),(key,index)=>{
            const job=this.media.get(user,key);
            verified(job.conversationId===chat.id&&job.status==='succeeded'&&job.outputs[index]);
            this.media.file(user,key,job.outputs[index].name);
            return job;
        },()=>randomInt(0x80000000));
        const p:Production={id,ownerId:user.id,conversationId:chat.id,projectId:chat.projectId,revision:chat.historyRevision??0,
            createdAt:now(),updatedAt:now(),position:0,version:0,state:'running',signature,steps};
        this.start(p,user);
        return this.get(user,id);
    }
    private inspect(user:User,p:Production,stage:Step){
        const job=this.media.get(user,stage.jobId!);
        verified(job.status==='succeeded' && job.planId===p.id && job.stageId===stage.id &&
            pin(job.model)===stage.pin && job.conversationId===p.conversationId &&
            (!stage.outputs||JSON.stringify(stage.outputs)===JSON.stringify(job.outputs)));
        for(const file of job.outputs)this.media.file(user,job.job_id,file.name);
        return job;
    }
    private input(user:User,p:Production,stage:Step){
        const model=this.media.models(this.store.require<User>('user',user.id)).find(m=>m.id===stage.modelId);
        verified(model&&pin(model)===stage.pin);
        const resolve=(link:Link)=>{
            const prev=p.steps.find(s=>s.id===link.stageId);
            const jobId=prev?.jobId??link.jobId,index=link.index;
            const source=this.media.get(user,jobId!);
            const file=source.outputs[index];
            verified(file&&source.status==='succeeded'&&source.conversationId===p.conversationId&&
                file.sha256===(prev?.outputs?.[index]?.sha256??link.digest)&&(!prev?.review||prev.approvedAt));
            return {jobId,index};
        };
        const input=stage.input&&resolve(stage.input);
        return {conversationId:p.conversationId,modelId:stage.modelId,type:stage.type,prompt:stage.prompt,seed:stage.seed,
            width:stage.width,height:stage.height,params:stage.params,inputJobId:input?.jobId,inputIndex:input?.index,
            auxiliary:stage.auxiliary&&Object.fromEntries(Object.entries(stage.auxiliary).map(([role,link])=>[role,resolve(link)])),
            cuts:stage.cuts?.map(c=>({...resolve(c),startFrame:c.startFrame,frames:c.frames}))};
    }
    private start(p:Production,user:User){
        p.state='running';
        delete p.error;
        this.persist(p);
        const work=this.execute(p,user).catch(()=>{process.stderr.write('[yed1z] Studio state update failed.\n');})
            .finally(()=>this.running.delete(p.id));
        this.running.set(p.id,work);
    }
    private async execute(p:Production,user:User){
        try {
            while(p.position<p.steps.length){
                const step=p.steps[p.position];
                const input=this.input(user,p,step);
                step.attempt++;
                // Persist the coordinator-issued key before dispatch. A crash
                // between writes can never cause automatic replay.
                step.jobId='media_'+hash(JSON.stringify([user.id,p.conversationId,p.id,step.id+'-'+step.attempt]));
                this.persist(p);
                const check=()=>{
                    const latest=this.authorized(user,p.id);
                    verified(latest.state==='running'&&latest.version===p.version);
                };
                const job=this.media.submit(user,input,undefined,{id:p.id,stageId:step.id,attempt:step.attempt,check});
                verified(job.job_id===step.jobId);
                const done=await this.media.wait(user,job.job_id);
                check();
                if(done.status!=='succeeded')throw new AppError(409,'STUDIO_RESULT',done.error??'Fase interrotta.');
                step.outputs=this.inspect(user,p,step).outputs;
                if(step.review){p.state='review';this.persist(p);return;}
                p.position++;
            }
            p.state='succeeded';
            this.persist(p);
        }catch(error){
            if(this.store.get<Production>(kind,p.id)?.version!==p.version)return;
            p.state='failed';
            p.error=error instanceof AppError?error.message:'Elaborazione interrotta. Verifica le ricevute.';
            this.persist(p);
        }
    }
    async change(user:User,id:string,action:string,value:unknown){
        const p=this.authorized(user,id);
        const b=exact(value,['version']);
        verified(b.version===p.version);
        const stage=p.steps[p.position];
        if(action==='remove'){
            verified(terminal(p)&&!this.running.has(id));
            this.store.remove(kind,id);
            return {ok:true};
        }
        if(action==='cancel'){
            verified(!terminal(p));
            const running=p.state==='running';
            p.state='cancelled';this.persist(p);
            if(running && stage.jobId && this.store.get('media-job',stage.jobId))await this.media.cancel(user,stage.jobId);
            await this.running.get(id);
            return present(p);
        }
        verified(!this.running.has(id));
        const count=this.store.db.prepare(`SELECT count(*) AS active FROM entities
            WHERE kind=? AND owner=? AND json_extract(data,'$.state')='running'`).get(kind,user.id)!;
        assert(Number(count.active)<4,429,'STUDIO_LIMIT','Quattro produzioni in esecuzione. Riprova più tardi.');
        if(action==='approve'){
            verified(p.state==='review');
            this.inspect(user,p,stage);
            stage.approvedAt=now();
            p.position++;
        }else{
            verified(action==='retry' && p.state==='failed' && stage.attempt<8);
            const pending=stage.jobId&&this.store.get<{job:MediaJob;uncertain?:boolean}>('media-job',stage.jobId);
            verified(!pending||!pending.uncertain&&['failed','cancelled'].includes(pending.job.status));
        }
        this.start(p,user);
        return this.get(user,id);
    }
    recover(){
        for(const p of this.store.all<Production>(kind))if(p.state==='running'){
            p.state='failed';p.error='Sessione interrotta. Verifica la fase prima di riprendere.';
            const step=p.steps[p.position];
            if(step?.jobId)try {
                step.outputs=this.inspect(this.store.require<User>('user',p.ownerId),p,step).outputs;
                p.state='review';delete p.error;
            }catch{/* The job remains blocked until its status is conclusive. */}
            this.persist(p);
        }
        this.sweep();
    }
    sweep(){
        for(const p of this.store.all<Production>(kind)){
            if(this.running.has(p.id))continue;
            const c=this.store.get<Conversation>('conversation',p.conversationId);
            if(!c||p.revision!==(c.historyRevision??0)||Date.parse(p.updatedAt)<Date.now()-8*86400000)this.store.remove(kind,p.id);
        }
    }
    async close(){await Promise.allSettled([...this.running.values()]);}
}
