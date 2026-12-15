import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {createInterface} from 'node:readline';
import type {MediaJob} from '../media-contracts.ts';
import {AppError,assert,object} from '../util.ts';

export interface WorkerPayload {
    modelId:string; type:MediaJob['type']; seed:number;
    prompt:string; width:number; height:number; params:MediaJob['params']; inputs:{name:string;base64:string}[];
}
export type Worker = (payload:WorkerPayload, signal:AbortSignal, progress:(value:number)=>void)=>Promise<Record<string,unknown>>;

const remote=['-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=6',
    '-o','ServerAliveInterval=10','-o','ServerAliveCountMax=3','02-evo-x3-tb'];
const directory='/home/funboy/yed1z-media';
const lock=()=>'/run/user/'+process.getuid!()+'/strix-cluster-switch.lock';

// A broken pipe does not establish that the accelerator is idle. Wait for
// the independent executor lock on EVO02 before letting distributed work in.
export async function awaitIdle(stop:AbortSignal):Promise<void> {
    while(!stop.aborted){
        const idle=await new Promise<boolean>(resolve=>{
            const child=spawn('/usr/bin/ssh',[...remote,'/usr/bin/flock','-w','20',directory+'/runtime.lock','/usr/bin/true'],
                {stdio:'ignore',timeout:45000});
            child.on('error',()=>resolve(false));
            child.on('close',code=>resolve(code===0));
        });
        if(idle)return;
        await delay(5000,undefined,{signal:stop}).catch(()=>{});
    }
    stop.throwIfAborted();
}

// Translate only known executor conditions. Stderr can include paths, raw
// tracebacks and input data. It must never become part of a public receipt.
export function workerError(message:string):string {
    switch(message.trim()){
        case 'Media inactivity timeout': return 'Nessun avanzamento da un’ora. Controlla lo stato di EVO02 prima di riprovare.';
        case 'Media execution timeout': return 'Raggiunto il limite di 12 ore per questa generazione. Prova con meno viste, meno fotogrammi o una risoluzione inferiore.';
        case 'Expected a visible object': return 'Scegli un’immagine con un soggetto visibile.';
        case 'GPU busy': return 'EVO02 è occupato da un altro processo. Attendi che si liberi e riprova.';
        case 'Expected one transparent PNG':
        case 'Empty sprite silhouette':
        case 'Use a visible sprite on a transparent PNG background':
            return 'Per estrudere una sagoma usa un PNG con soggetto visibile e sfondo trasparente.';
        case 'TripoSR reconstruction failed':
        case 'Invalid TripoSR mesh':
        case 'Unsupported or empty TripoSR mesh':
            return 'Ricostruzione 3D non riuscita. Prova un’immagine nitida con un solo oggetto su sfondo uniforme.';
        case 'Expected one still image': return 'Usa una singola immagine statica in PNG, JPEG o WebP.';
        case 'Wrong model file':
        case 'Model digest mismatch':
        case 'TripoSR digest mismatch':
        case 'TripoSR file mismatch':
        case 'TripoSR revision mismatch':
        case 'ComfyUI revision mismatch':
            return 'La versione del generatore richiede una verifica sul nodo multimediale.';
        case 'ComfyUI startup timeout':
        case 'ComfyUI stopped':
        case 'Expected PyTorch ROCm':
            return 'Motore grafico non disponibile su EVO02. Verifica il runtime prima di riprovare.';
        case 'Workflow failed':
        case 'ComfyUI rejected workflow':
            return 'Il motore grafico non ha completato il lavoro. Controlla il flusso di generazione e i parametri.';
        default: return 'Generazione non riuscita sul nodo multimediale.';
    }
}

/** The server selects a fixed, pinned host and program. User data only travels over stdin.
 * The local lifecycle mutex is also used by the Strix bridge and cluster-model CLI. */
export async function runOnEvo(payload:WorkerPayload,signal:AbortSignal,progress:(value:number)=>void){
    signal.throwIfAborted();
    const child=spawn('/usr/bin/flock',['-w','600','-F',lock(),'/usr/bin/ssh',...remote,directory+'/run'],
        {stdio:['pipe','pipe','pipe']});
    let lastError='';
    child.stderr.on('data',(chunk:Buffer)=>{lastError=(lastError+chunk.toString('utf8')).slice(-512);});
    const done=new Promise<number|null>(resolve=>{
        child.on('error',()=>resolve(null));
        child.on('close',code=>resolve(code));
    });
    let watchdog:NodeJS.Timeout|undefined;
    const stop=()=>{
        child.stdin.end();
        watchdog??=setTimeout(()=>child.kill('SIGKILL'),30000);
    };
    signal.addEventListener('abort',stop,{once:true});
    child.stdin.on('error',()=>{});
    child.stdin.write(JSON.stringify(payload)+'\n');
    let result:Record<string,unknown>|undefined;
    try {
        let size=0;
        const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
        child.stdout.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size>94*1024**2)child.kill('SIGKILL');});
        for await(const line of lines){
            const data=object(JSON.parse(line));
            if(typeof data.progress==='number' && Number.isFinite(data.progress))progress(data.progress);
            if(data.outputs)result=data;
        }
        const code=await done;
        if(code===255||code===null)throw new AppError(503,'MEDIA_UNCERTAIN','Connessione interrotta. Verifico che il nodo abbia liberato la GPU.');
        signal.throwIfAborted();
        assert(code===0 && result,502,'MEDIA_EXECUTION',workerError(lastError));
        return result;
    } catch(error) {
        stop();
        await done;
        if(error instanceof AppError || signal.aborted && error===signal.reason)throw error;
        throw new AppError(502,'MEDIA_UNCERTAIN','Il nodo multimediale non ha confermato il risultato.');
    } finally {
        clearTimeout(watchdog);
        signal.removeEventListener('abort',stop);
        child.stdin.destroy();
    }
}
