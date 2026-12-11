import type { Readable, Writable } from 'node:stream';
import { AppError } from './util.ts';

export interface BrowserEvent { method: string; params: Record<string, unknown>; sessionId?: string; }
const record = (input: unknown): input is Record<string,unknown> => !!input && typeof input === 'object' && !Array.isArray(input);

/** CDP's private fd3/fd4 pipe transport. No listening socket or user-supplied CDP command. */
export class BrowserPipe {
    private sequence = 0;
    private buffer = Buffer.alloc(0);
    private pending = new Map<number,{resolve:(value:Record<string,unknown>)=>void;reject:(error:Error)=>void}>();
    private failure?: Error;
    private output: Writable;
    onEvent?: (event: BrowserEvent) => void;
    constructor(output: Writable, input: Readable, signal: AbortSignal) {
        this.output=output;
        input.on('data', (data:Buffer) => {
            this.buffer = Buffer.concat([this.buffer,data]);
            if (this.buffer.length > 8*1024*1024) return this.close(new AppError(413,'WEB_BROWSER_LIMIT','La pagina supera il limite del browser.'));
            for (;;) {
                const end = this.buffer.indexOf(0);
                if (end < 0) break;
                const bytes = this.buffer.subarray(0,end); this.buffer = this.buffer.subarray(end+1);
                try {
                    const message:unknown = JSON.parse(bytes.toString('utf8'));
                    if (!record(message)) throw new Error('Invalid protocol');
                    if (typeof message.id === 'number') {
                        const task=this.pending.get(message.id); this.pending.delete(message.id);
                        if (!task) continue;
                        if (message.error) task.reject(new AppError(502,'WEB_BROWSER_PROTOCOL','Il browser ha rifiutato la consultazione.'));
                        else task.resolve(record(message.result)?message.result:{});
                    } else if (typeof message.method === 'string') this.onEvent?.({method:message.method,
                        params:record(message.params)?message.params:{},...(typeof message.sessionId==='string'?{sessionId:message.sessionId}:{})});
                } catch { this.close(new AppError(502,'WEB_BROWSER_PROTOCOL','Il protocollo del browser è stato interrotto.')); }
            }
        });
        input.on('error',()=>this.close()); input.on('end',()=>this.close()); output.on('error',()=>this.close());
        signal.addEventListener('abort',()=>this.close(signal.reason instanceof Error?signal.reason:undefined),{once:true});
        if (signal.aborted) this.close(signal.reason instanceof Error?signal.reason:undefined);
    }
    call(method:string,params:Record<string,unknown>={},sessionId?:string):Promise<Record<string,unknown>> {
        if (this.failure) return Promise.reject(this.failure);
        if (this.pending.size >= 96) return Promise.reject(new AppError(429,'WEB_BROWSER_LIMIT','Troppe richieste della pagina.'));
        const id=++this.sequence;
        return new Promise((resolve,reject)=>{
            this.pending.set(id,{resolve,reject});
            this.output.write(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})})+'\0',error=>{if(error)this.close();});
        });
    }
    close(error:Error=new AppError(503,'WEB_BROWSER_UNAVAILABLE','Il browser isolato non è disponibile.')):void {
        if(this.failure)return;
        this.failure=error;
        for(const task of this.pending.values())task.reject(error);
        this.pending.clear(); this.buffer=Buffer.alloc(0);
    }
}
