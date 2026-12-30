import { canUse, finishingParams, shotType, studioType } from '../studio/operations.ts';
import { assetDestination } from '../execution/asset-export.ts';
import { requiredOutput } from '../media/files.ts';
import type { AgentTask, Artifact, ChatMessageAction, Evidence, MediaJob, MediaModel, MediaType, Run, User } from '../contracts.ts';
import type { ToolDefinition } from '../adapters/types.ts';
import type { Orchestrator } from '../orchestrator.ts';
import type { GenerateInput } from '../media.ts';
import type { Catalog } from '../catalog.ts';
import { ActionValidationError } from '../action-validation.ts';
import { toolExcerpt, visibleToolText, workspaceInvocation } from '../shared/turn-trace.ts';
import { AppError, assert, hash } from '../util.ts';
import type { PreparedAction } from './action-kernel.ts';

const dimension = {type:'integer', minimum:256, maximum:2048, multipleOf:16};

export function mediaInputs(images: ReadonlyMap<string,Artifact>) {
    return [...images.values()].filter(image => ['image/png','image/jpeg','image/webp'].includes(image.mime)).map(image => image.id);
}

/** A text route can relay opaque image ids only to an authorized generator. */
export function canRelayImages(run:Run, images:ReadonlyMap<string,Artifact>, mediaModels:()=>readonly MediaModel[]) {
    return !!(run.spec?.mediaRequest || run.spec?.mediaModelId) && images.size > 0 &&
        mediaInputs(images).length === images.size && mediaModels().some(model =>
            (!run.spec?.mediaModelId || model.id === run.spec.mediaModelId) &&
            model.types.some(type=>['image.edit','mesh.from_image','video.generate','shot.render','shot.vfx'].includes(type)));
}

export function mediaTools(models: readonly Pick<MediaModel,'id'|'types'>[], selected: string | undefined, attachments: string[], allowPlacement=false): ToolDefinition[] {
    const allowed = selected ? models.filter(model => model.id === selected) : models;
    const types = [...new Set(allowed.flatMap(model => model.types))];
    if (!types.length) return [];
    return [{
        name:'generate_asset',
        description:'Generate private media in this chat only when requested. Match type and modelId to the catalog. For input use one offered attachmentId or inputJobId from this chat. Output appears with the message.' + (allowPlacement ? ' For an asset needed by the requested project, include savePath to save the primary result with a separate write receipt.' : ' No workspace file is written.'),
        parameters:{type:'object',additionalProperties:false,required:['type','prompt'],properties:{
            type:{type:'string',enum:types},
            modelId:{type:'string',minLength:1,maxLength:120,...(allowed.length <= 24 && {enum:allowed.map(model=>model.id)})},
            prompt:{type:'string',minLength:1,maxLength:4000},
            ...(allowPlacement && {
                savePath:{type:'string',minLength:1,maxLength:2048,description:'New workspace-relative project file including the repository subfolder and extension (.png, .glb, .zip or .mp4). Omit for chat previews or intermediate inputs.'},
            }),
            seed:{type:'integer',minimum:0,maximum:2147483647},
            width:dimension,height:dimension,
            ...(attachments.length && {attachmentId:{type:'string',enum:attachments}}),
            inputIndex:{type:'integer',minimum:0,maximum:3,description:'View index for inputJobId, starting at 0. Default 0.'},
            inputJobId:{type:'string',pattern:'^media_[a-f0-9]{32,64}$'},
            params:{type:'object',additionalProperties:false,properties:{
                steps:{type:'integer',minimum:1,maximum:50},views:{type:'integer',minimum:1,maximum:4},
                ...(types.some(t=>studioType(t)&&!shotType(t))&&{triangleBudget:{type:'integer',minimum:512,maximum:300000},actorHeight:{type:'number',minimum:1.4,maximum:2.1}}),
                ...(types.includes('mesh.from_image') && {target_polygons:{type:'integer',minimum:100,maximum:1000000}}),
                ...(types.includes('video.generate') && {frames:{type:'integer',minimum:49,maximum:117,description:'24 fps. Use 49, 53, 57, ... up to 117 frames.'},export:{type:'array',items:{type:'string',enum:['zip','ogv']},maxItems:2,uniqueItems:true}}),
                ...(types.some(shotType) && {
                    frames:{type:'integer',minimum:24,maximum:240,description:'Shots use 24 fps. For video.generate use 49 to 117 frames in increments of four.'},
                    startFrame:{type:'integer',minimum:0,maximum:3599},camera:{type:'string',enum:['locked','push','pan']},
                    foreground:{type:'string',enum:['leaf','none']},master:{type:'boolean'}
                })
            }}
        }}
    }];
}

const usage: Record<MediaType,string> = {
    'mesh.prepare':'prepare an existing GLB or the standard vessel. No pixels or text-to-mesh',
    'character.animate':'rig and animate a compatible humanoid GLB or the standard keeper with a built-in motion',
    'scene.unreal':'generate the standard Unreal Engine 5.8 Harbor C++ source ZIP with GLB prop and character. No native build, execution or custom game logic',
    'scene.game':'package the standard playable scene for Godot and Web, optional GLB prop. No custom game logic',
    'shot.render':'render the standard camera shot, optionally with a PNG, JPEG or MP4 plate. 24 fps',
    'shot.vfx':'composite the standard foreground effect over a PNG, JPEG or MP4 plate or the reference shot. Optional master archive',
    'image.generate':'text to PNG. For 3D references ask for one complete object, margins, a plain contrasting background and no cast shadow',
    'image.edit':'input image and edit instructions to PNG. For a local change specify what to preserve, including framing, scale and margins unless the user requests changes',
    'image.texture':'texture to PNG, square power of two',
    'mesh.from_image':'input image to GLB mesh',
    'rig.auto':'GLB inputJobId to rigged model',
    'video.generate':'text or image to video, dimensions in multiples of 32, default 512x320'
};

export function mediaInstructions(tool: ToolDefinition, selected: string | undefined, recent: MediaJob[]) {
    const properties = tool.parameters.properties as {type:{enum:MediaType[]}};
    return [
        'For requested media call generate_asset. Answer information questions without generating. Use only inputs from this conversation. Never send secrets. Wait for a successful receipt before reporting a file. The user can download it in chat. Do not invent URLs, inspect unseen content, or repeat a job.',
        selected && 'User-selected generator for this turn: '+JSON.stringify(selected)+'. Use it for generation. Explain incompatible requests.',
        properties.type.enum.some(studioType) && 'Studio operations are deterministic templates. Explain these limits. Use them only when requested. A prompt labels the result and does not change template geometry, animation or effects.',
        ...properties.type.enum.map(type => type+' = '+usage[type]),
        recent.length && 'Recent successful inputs, newest first: '+JSON.stringify(recent.slice(0,8).map(job=>
            ({inputJobId:job.job_id,type:job.type,modelId:job.model.id,mime:job.outputs[0]?.mime,views:job.params.views})))
    ].filter(Boolean).join('\n');
}

/** Check cross-field constraints before executing any effects in the batch.
 * The media service repeats authorization and source checks at dispatch. */
export function mediaProposal(action: PreparedAction, service: NonNullable<Catalog['media']>, user: User, run: Run,
    images: ReadonlyMap<string,Artifact>) {
    const args = action.arguments;
    const type = args.type as MediaType;
    const requested = run.spec?.mediaModelId ?? args.modelId;
    const model = service.models(user).find(model => (!requested || model.id === requested) && model.types.includes(type));
    const reject = (message: string): never => {
        throw new ActionValidationError('ACTION_ARGUMENTS_INVALID',action.call.name,[{path:'',keyword:'media',message}]);
    };
    if (run.spec?.mediaRequest==='scene.unreal'&&type==='scene.game')
        return reject('Choose scene.unreal for an Unreal source request.');
    if (!model || (args.modelId && args.modelId !== model.id)) return reject('Choose an offered generator for this operation.');
    if (args.savePath !== undefined) {
        const extension=requiredOutput[type];
        try { assetDestination(args.savePath as string,extension); }
        catch { return reject('Choose a new workspace-relative project file ending in .'+extension+'. Use / separators, without parent traversal.'); }
    }
    if (!(args.prompt as string).trim() || (args.prompt as string).includes('\0')) reject('Supply a prompt.');
    if (args.inputIndex !== undefined && !args.inputJobId) reject('Select the input job for this view.');
    if (args.inputJobId && args.attachmentId) reject('Supply exactly one input.');
    if ((type === 'image.generate' || type === 'image.texture') && (args.inputJobId || args.attachmentId))
        reject('Use only a prompt for this operation.');
    if ((type === 'image.edit' || type === 'mesh.from_image') && !args.inputJobId && !args.attachmentId)
        reject('An image input is required.');
    if (type === 'rig.auto' && !args.inputJobId) reject('Select a successful GLB input job.');
    if (args.attachmentId && model.id === 'sprite-extrude' && images.get(args.attachmentId as string)?.mime !== 'image/png')
        reject('The 2.5D silhouette tool requires a transparent PNG.');
    if (studioType(type) && args.attachmentId && !canUse(type,images.get(String(args.attachmentId))?.mime??'')) reject('Choose a compatible source for the selected Studio operation.');
    if (args.inputJobId) {
        let job:MediaJob;
        try { job=service.get(user,args.inputJobId as string); }
        catch { return reject('Choose a successful input from this conversation.'); }
        const mime=job.outputs[Number(args.inputIndex ?? 0)]?.mime;
        if (job.conversationId!==run.conversationId || job.status!=='succeeded' ||
            (studioType(type) ? !canUse(type,mime) : type==='rig.auto' ? mime!=='model/gltf-binary' : !mime?.startsWith('image/')) ||
            (model.id==='sprite-extrude' && mime!=='image/png') ||
            (model.id==='sprite-rig' && !['sprite-extrude','triposr'].includes(job.model.id)))
            reject('Choose a compatible successful input from this conversation.');
    }
    if (type === 'image.texture' && (args.width && args.height && args.width !== args.height ||
        [args.width,args.height].some(value=>value !== undefined && ![256,512,1024,2048].includes(value as number))))
        reject('Textures must be square with power-of-two dimensions.');
    const params = args.params as GenerateInput['params'];
    if(type==='video.generate' && run.spec?.mediaRequest==='video.generate'){
        const duration=/\b(\d+(?:[.,]\d+)?)\s*(?:second[io]|seconds?|s)\b/iu.exec(run.goal);
        if(duration && Math.abs(Number(duration[1].replace(',','.'))-(params?.frames??49)/24)>.1)
            reject('The selected video frame count misses the requested duration. Offer 49 to 117 frames at 24 fps, or the two-clip Studio workflow for exactly five seconds.');
    }
    if(studioType(type)){
        try {
            const values=finishingParams(type,args,String(args.prompt));
            if(values.startFrame&&(!args.inputJobId||service.get(user,String(args.inputJobId)).outputs[Number(args.inputIndex??0)]?.mime!=='video/mp4'))
                return reject('A nonzero offset needs an MP4 source.');
        }
        catch{return reject('Use compatible Studio parameters. Pixel dimensions apply only to shots.');}
        return {modelId:model.id,type,prompt:String(args.prompt).trim(),seed:args.seed as number|undefined,
            width:args.width as number|undefined,height:args.height as number|undefined,
            inputIndex:args.inputIndex as number|undefined,inputJobId:args.inputJobId as string|undefined,
            attachmentId:args.attachmentId as string|undefined,params};
    }
    if(params && ['camera','foreground','startFrame','master','triangleBudget','actorHeight'].some(k=>k in params))reject('Use shot controls only for Studio shots.');
    if (type==='image.texture' && (params?.views ?? 1)>1) reject('Generate one texture at a time.');
    if (params?.target_polygons !== undefined && type !== 'mesh.from_image') reject('target_polygons applies only to meshes.');
    if (params?.export !== undefined && type !== 'video.generate') reject('Additional exports require video generation.');
    const video=type==='video.generate';
    if (params?.views !== undefined && !type.startsWith('image.')) reject('Multiple views require an image job.');
    if (params?.steps !== undefined && !(type.startsWith('image.')||video)) reject('Steps require an image or video job.');
    const width = Number(args.width ?? (type === 'image.texture' ? args.height : undefined) ?? (video?512:1024));
    const height = Number(args.height ?? (type === 'image.texture' ? width : video?320:1024));
    if (params?.frames!==undefined && (!video || params.frames<49 || params.frames>117 || params.frames%4!==1)) reject('Video frames must be 49, 53, 57, ... up to 117.');
    if (params?.export?.includes('zip') && width*height*(params.frames??49)>16_900_000) reject('Use fewer frames or lower resolution for ZIP, up to 16.9M pixels in total.');
    if (video && (width%32 || height%32 || width*height>1280*720)) reject('Video dimensions must be multiples of 32, up to 1280x720 pixels.');
    return {
        modelId:model.id, type, prompt:(args.prompt as string).trim(),
        seed:args.seed as number|undefined, width, height,
        ...(Number(args.inputIndex) > 0 && {inputIndex:Number(args.inputIndex)}),
        inputJobId:args.inputJobId as string|undefined, attachmentId:args.attachmentId as string|undefined,
        ...(params && Object.keys(params).length && {params:{
            ...(params.steps !== undefined && {steps:params.steps}), ...(params.views !== undefined && {views:params.views}),
            ...(params.frames !== undefined && {frames:params.frames}),
            ...(params.target_polygons !== undefined && {target_polygons:params.target_polygons}),
            ...(params.export && {export:[...params.export].sort()})
        }})
    };
}

export async function generateChatAsset(this: Orchestrator, user: User, run: Run, task: AgentTask, prepared: PreparedAction,
    args: ReturnType<typeof mediaProposal>,
    signal: AbortSignal, publicUpdate: string|undefined, checkAuthority: () => void):Promise<Record<string,unknown>> {
    const service = this.catalog.media;
    assert(service && run.mode === 'chat' && run.ownerId === user.id,403,'MEDIA_ACCESS','Generazione non disponibile.');
    // CLI bridges mint a fresh call ID on every response. Bind the operation
    // to the normalized arguments and this run, including after chat resume.
    const callId = 'media_' + hash(JSON.stringify([run.id,args]));
    const actions = task.actions ??= [];
    const prior = actions.find(item => item.id === callId);
    if (prior) {
        const proof = prior.evidenceId && this.store.get<Evidence>('evidence',prior.evidenceId);
        this.emit(run,'tool.replay_skipped','Generazione già registrata. Nessun nuovo lavoro.',{evidenceId:prior.evidenceId},task.id);
        return {notRepeated:true,previousStatus:prior.status,evidenceId:prior.evidenceId,
            previousResult:proof && proof.runId === run.id && proof.taskId === task.id ? proof.output : undefined};
    }
    const action: ChatMessageAction = {id:callId,kind:'tool',title:prepared.call.name,status:'running',publicUpdate,
        invocation:workspaceInvocation(prepared.call.name,{...prepared.arguments,modelId:args.modelId}),
        progressOffset:task.reasoningSummary?.text.length ?? 0};
    actions.push(action);
    this.store.put('run',run);
    this.emit(run,'tool.started',action.title,{},task.id);
    let response: Record<string,unknown>, ok = false;
    try {
        signal.throwIfAborted();
        checkAuthority();
        const job = await service.generate(user,{...args,conversationId:run.conversationId,runId:run.id,callId},signal,checkAuthority);
        checkAuthority();
        assert(job.conversationId === run.conversationId && job.runId === run.id && job.type === args.type && job.model.id === args.modelId,
            409,'MEDIA_RECEIPT','La ricevuta del generatore non corrisponde al turno.');
        ok = job.status === 'succeeded' && job.outputs.length > 0;
        action.status = ok ? 'succeeded' : job.status === 'cancelled' ? 'cancelled' : 'failed';
        response = {ok,job_id:job.job_id,status:action.status,type:job.type,modelId:job.model.id,seed:job.seed,
            outputs:ok ? job.outputs : [],metrics:job.metrics,...(job.error && {error:visibleToolText(job.error).slice(0,500)})};
    } catch (error) {
        action.status = signal.aborted ? 'cancelled' : 'failed';
        response = {ok:false,status:action.status,code:error instanceof AppError ? error.code : 'MEDIA_GENERATION',
            error:signal.aborted ? 'Generazione interrotta.' : 'Generazione non confermata. Controlla lo stato del lavoro prima di riprovare.'};
    }
    const output = JSON.stringify(response);
    Object.assign(action,toolExcerpt(output));
    const proof = this.evidence(run,task,'tool',action.title,ok,output,{action:prepared.provenance,mediaJobId:response.job_id});
    action.evidenceId = proof.id;
    this.store.put('run',run);
    this.emit(run,'tool.completed',action.title,{evidenceId:proof.id,status:action.status},task.id);
    signal.throwIfAborted();
    checkAuthority();
    return {...response,evidenceId:proof.id};
}
