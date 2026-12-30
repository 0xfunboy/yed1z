import type {Catalog} from '../catalog.ts';
import {isEngineReady} from '../adapters/lifecycle.ts';
import {currentLoad,sampleProviderLoad} from '../inference-load.ts';
import {lifecycleJournal,lifecycleResources} from '../lifecycle-journal.ts';
import {assert} from '../util.ts';
import type {ScheduleOptions} from '../scheduler.ts';
import {awaitIdle} from './worker.ts';

export const mediaGroup='media:evo02';
export const warmProvider='strix-qwen';
const primary='strix01-memory',peer='strix02-memory';

export class MediaAdmission {
    private catalog:Catalog;
    private shared:boolean;
    constructor(catalog:Catalog,shared:boolean) {
        this.catalog=catalog;
        this.shared=shared;
        if(shared) {
            assert(catalog.scheduler.groups.get(primary)?.capacity===1,409,'MEDIA_CONFIG','Risorsa primaria non disponibile.');
            catalog.scheduler.pairWorker(peer,mediaGroup,warmProvider);
        } else catalog.scheduler.ensureGroup({id:mediaGroup,label:'Multimedia',nodeIds:[],capacity:1},true);
    }
    private spec(){
        const config=this.catalog.config;
        const provider=config.providers.find(p=>p.id===warmProvider && p.enabled);
        assert(provider?.activation?.nodeProtocol && provider.activation.expectedModel==='qwen38-uncensored-gufo'
            && [primary,peer].every(id=>provider.resourceGroupIds.includes(id)),503,'MEDIA_CONFIG','Profilo Dual Strix non verificato.');
        lifecycleJournal(this.catalog.store).assertAvailable(lifecycleResources(provider,config));
        return {activation:provider.activation,loadProbe:provider.loadProbe};
    }
    private async checkPressure(signal:AbortSignal){
        const {loadProbe}=this.spec();
        if(loadProbe?.kind!=='json')return;
        const observation=await sampleProviderLoad({id:warmProvider,loadProbe},signal);
        signal.throwIfAborted();
        const load=currentLoad(observation,loadProbe);
        // A ready Qwen may be generating on EVO01 while media uses EVO02.
        // A veto or uncertain status on their shared bridge covers both.
        assert(load && !load.protection && !load.uncertainRequests && load.capacity!==0 &&
            load.status!=='unknown' && load.status!=='stale',
            503,'MEDIA_PRESSURE',load?.reason ?? 'Stato delle risorse Dual Strix non verificabile.');
    }
    async reserve(signal:AbortSignal,options:ScheduleOptions,check:()=>void){
        const {scheduler}=this.catalog;
        options={...options,auxiliaryWork:true};
        // The EVO runner takes runtime.lock even for CPU work. A resident dual engine owns it until switched out.
        if(!this.shared)return scheduler.acquire([mediaGroup],signal,options);
        // Only a positively identified resident Qwen permits parallel work.
        // Never hold a partial reservation while waiting to acquire the pair.
        const release=await scheduler.acquire([mediaGroup],signal,options);
        let granted=false;
        try {
            check();
            if(await isEngineReady(this.spec().activation,signal)) {
                await this.checkPressure(signal);
                check();
                granted=true;
                return release;
            }
        } finally { if(!granted)release(); }
        assert(options.priority!=='background',409,'MEDIA_DEFERRED','EVO02 non disponibile senza cambio di motore. Riprova quando Gufo è attivo.');
        const full=await scheduler.acquire([primary,peer,mediaGroup],signal,options);
        try {
            check();
            await this.checkPressure(signal);
            check();
            await this.catalog.activate(warmProvider,signal,undefined,{userId:options.scope!.userId});
            assert(await isEngineReady(this.spec().activation,signal),503,'MEDIA_COLD','EVO02 ancora impegnato.');
            await this.checkPressure(signal);
            check();
            return full;
        } catch(error){full();throw error;}
    }
    async reconcile(stop:AbortSignal){
        if(!this.shared)return;
        const release=await this.catalog.scheduler.acquire([mediaGroup],stop);
        try {await awaitIdle(stop);} finally {release();}
    }
}
