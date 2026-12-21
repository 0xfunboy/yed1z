import type {Catalog} from '../catalog.ts';
import {isEngineReady} from '../adapters/lifecycle.ts';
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
        return provider.activation;
    }
    async reserve(signal:AbortSignal,options:ScheduleOptions,check:()=>void){
        const {scheduler}=this.catalog;
        options={...options,auxiliaryWork:true};
        // The EVO runner takes runtime.lock even for CPU work. A resident dual engine owns it until switched out.
        if(!this.shared)return scheduler.acquire([mediaGroup],signal,options);
        // Only a positively identified resident Qwen permits parallel work.
        // Never hold a partial reservation while waiting to acquire the pair.
        const release=await scheduler.acquire([mediaGroup],signal,options);
        let warm=false;
        try {
            check();
            warm=await isEngineReady(this.spec(),signal);
            if(warm)return release;
        } finally { if(!warm)release(); }
        const full=await scheduler.acquire([primary,peer,mediaGroup],signal,options);
        try {
            check();
            const spec=this.spec();
            await this.catalog.activate(warmProvider,signal,undefined,{userId:options.scope!.userId});
            assert(await isEngineReady(spec,signal),503,'MEDIA_COLD','EVO02 ancora impegnato.');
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
