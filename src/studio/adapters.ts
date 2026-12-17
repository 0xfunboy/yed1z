import type {User} from '../contracts.ts';
import type {MediaService} from '../media.ts';
import {describeFile} from '../media/files.ts';
import {assert,object} from '../util.ts';
export {godotFiles} from './adapters/godot.ts';
export {buildMarea} from './adapters/pipeline.ts';

interface AuthorizedTurn {
    user:User;
    conversationId:string;
    runId:string;
    callId:string;
    signal:AbortSignal;
    revalidate:()=>void;
}

/** The coordinator supplies the turn and the existing owner-scoped media gateway.
 * Raw ComfyUI graphs, addresses and model selections never enter this adapter. */
export async function comfyImage(media:Pick<MediaService,'generate'|'file'>,turn:AuthorizedTurn,raw:unknown){
    const data=object(raw);
    const {workflow,prompt,seed}=data;
    assert(Object.keys(data).every(key=>['workflow','prompt','seed'].includes(key)) &&
        (workflow==='image.generate'||workflow==='image.texture') &&
        typeof prompt==='string' && prompt.trim().length>0 && prompt.length<=4000 &&
        typeof seed==='number' && Number.isSafeInteger(seed) && seed>=0 && seed<=0x7fffffff,
        400,'STUDIO_WORKFLOW','Workflow o parametri non ammessi.');
    const {user,conversationId,runId,callId,signal,revalidate}=turn;
    signal.throwIfAborted();
    revalidate();
    const modelId='flux-2-klein-4b';
    const job=await media.generate(user,{conversationId,runId,callId,type:workflow,prompt:prompt.trim(),
        modelId,seed,width:512,height:512,params:{steps:4,views:1}},signal,revalidate);
    signal.throwIfAborted();
    revalidate();
    const [file]=job.outputs;
    assert(job.status==='succeeded' && job.conversationId===conversationId && job.runId===runId &&
        job.actionId===callId && job.type===workflow && job.seed===seed && job.params.prompt===prompt.trim() &&
        job.model.id===modelId && job.outputs.length===1 && file.mime==='image/png',
        409,'STUDIO_RESULT','Nessuna immagine verificata per questa operazione.');
    const {bytes}=media.file(user,job.job_id,file.name);
    const verified=describeFile(file.name,bytes,false);
    assert(verified.sha256===file.sha256 && verified.mime===file.mime && verified.bytes===file.bytes &&
        bytes.readUInt32BE(16)===512 && bytes.readUInt32BE(20)===512,
        409,'STUDIO_IMAGE','Immagine diversa dalla ricevuta o dal formato atteso.');
    return {job,file:verified,bytes};
}
