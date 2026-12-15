import path from 'node:path';
import type { Run, User } from '../contracts.ts';
import type { MediaService } from '../media.ts';
import type { ToolDefinition } from '../adapters/types.ts';
import type { ResolvedAsset } from '../execution/asset-export.ts';
import { validateActionArguments } from '../action-validation.ts';
import { assert } from '../util.ts';

export const exportAssetTool: ToolDefinition = {
    name:'export_asset',
    description:'Only on user request, create a new workspace file from a successful generate_asset receipt in this conversation. Use a relative path with the original extension. Never overwrites. An optional adjacent .manifest.json includes the generation prompt and license. Requires write permission.',
    parameters:{type:'object',additionalProperties:false,required:['jobId','path'],properties:{
        jobId:{type:'string',pattern:'^media_[a-f0-9]{32,64}$'},
        outputIndex:{type:'integer',minimum:0,maximum:31,description:'Zero-based output index. Required for multiple outputs.'},
        path:{type:'string',minLength:1,maxLength:2048},
        writeManifest:{type:'boolean'}
    }}
};

/** Re-resolve on each authorization boundary. The owner-scoped service also
 * checks team membership, project access and current chat history revision. */
export function assetForExport(service:Pick<MediaService,'get'|'file'>,user:User,run:Run,input:Record<string,unknown>): ResolvedAsset {
    const args=validateActionArguments(exportAssetTool,input);
    const jobId=args.jobId as string, destination=args.path as string;
    const job=service.get(user,jobId);
    assert(run.mode==='chat' && run.ownerId===user.id && job.conversationId===run.conversationId &&
        job.job_id===jobId && job.status==='succeeded',403,'MEDIA_SOURCE','Scegli un risultato riuscito di questa conversazione.');
    assert(args.outputIndex!==undefined || job.outputs.length===1,400,'MEDIA_OUTPUT','Specifica outputIndex per scegliere uno dei file generati, a partire da 0.');
    const outputIndex=(args.outputIndex ?? 0) as number;
    const file=job.outputs[outputIndex];
    assert(file && path.posix.extname(destination).toLowerCase()===path.posix.extname(file.name),
        400,'MEDIA_OUTPUT','Scegli un indice valido e mantieni l’estensione del file originale.');
    const manifest=args.writeManifest===true ? JSON.stringify({
        jobId,type:job.type,modelId:job.model.id,revision:job.model.revision,license:job.model.license,
        seed:job.seed,prompt:job.params.prompt,inputs:job.inputs.map(input=>({sha256:input.sha256,mime:input.mime})),
        outputIndex,output:{...file,path:destination},width:job.params.width,height:job.params.height,metrics:job.metrics,
        created_at:job.created_at,finished_at:job.finished_at
    },null,2)+'\n' : undefined;
    return {
        operation:{kind:'export-asset',path:destination,jobId,file:{...file},...(manifest && {manifest})},
        read:async()=>service.file(user,jobId,file.name).bytes
    };
}
