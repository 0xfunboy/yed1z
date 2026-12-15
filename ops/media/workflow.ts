import {basename} from 'node:path';
import weights from './weights.json' with {type:'json'};
import type {WorkerPayload} from '../../src/media/worker.ts';

type Link = [string,number];
type Inputs = Record<string,Link|string|number|boolean>;
type Graph = Record<string,{class_type:string;inputs:Inputs}>;

const viewNames = ['front','right profile','back','left profile'];
const dimension = (n:number)=>Number.isInteger(n) && n>=256 && n<=2048 && n%16===0;

/** Match Comfy-Org/workflow_templates at 23dd4fc5555b51eaf5adf73e70e5110b7d7dfa62.
 * The client supplies data. Only the operator's templates select models, nodes and files. */
export function prepare(request:WorkerPayload) {
    const {type,modelId,seed,width,height,prompt,inputs,params}=request;
    const edit=type==='image.edit', texture=type==='image.texture',video=type==='video.generate';
    const model=video?'wan22-ti2v-5b':edit?'qwen-image-edit-2511':'flux-2-klein-4b';
    if((!edit && !texture && !video && type!=='image.generate') || modelId!==model)throw Error('Unsupported model or job');
    if(!dimension(width)||!dimension(height)||(texture && (width!==height || (width & (width-1))!==0)))
        throw Error('Unsupported dimensions');
    if(!Number.isSafeInteger(seed)||seed<0||typeof prompt!=='string'||!prompt.trim()||prompt.length>8192)
        throw Error('Invalid prompt or seed');
    if(!Array.isArray(inputs) || (edit ? inputs.length<1||inputs.length>3 : inputs.length>(video?1:0)))
        throw Error('Unexpected image count');
    const views=params.views??1, steps=params.steps??(video?20:edit?40:4);
    if(!Number.isInteger(views)||views<1||views>4||((texture||video)&&views!==1)||
        !Number.isInteger(steps)||steps<1||steps>50)throw Error('Invalid sampling parameters');
    const files=inputs.map(({name},i)=>{
        const ext=/\.(png|jpe?g|webp)$/i.exec(name)?.[1];
        if(!ext)throw Error('Unsupported image type');
        return 'ref'+(i+1)+'.png';
    });
    const models=weights[model];
    const file=(role:string)=>basename(models.find(m=>m.file.startsWith('split_files/'+role+'/'))!.file);
    const graph:Graph={};
    function node(id:string,class_type:string,inputs:Inputs):Link {
        graph[id]={class_type,inputs};
        return [id,0];
    }

    let net=node('net','UNETLoader',{unet_name:file('diffusion_models'),weight_dtype:'default'});
    const clip=node('clip','CLIPLoader',{clip_name:file('text_encoders'),type:video?'wan':edit?'qwen_image':'flux2',device:'default'});
    let vae=node('vae','VAELoader',{vae_name:file('vae')});
    if(video) {
        const frames=params.frames??49, extras=params.export??[];
        if(!Number.isSafeInteger(frames)||frames<49||frames>117||frames%4!==1||
            width%32||height%32||width*height>1280*720)throw Error('Invalid video dimensions');
        if(!Array.isArray(extras)||extras.some(x=>x!=='ogv'&&x!=='zip')||
            (extras.includes('zip')&&width*height*frames>16_900_000))throw Error('Invalid export');
        const ref:Inputs=files.length?{start_image:node('input0','LoadImage',{image:files[0]})}:{};
        const latent=node('latent','Wan22ImageToVideoLatent',{vae,width,height,length:frames,batch_size:1,...ref});
        const model=node('shift','ModelSamplingSD3',{model:net,shift:8});
        const positive=node('positive','CLIPTextEncode',{text:prompt,clip});
        const negative=node('negative','CLIPTextEncode',{clip,
            text:'Static frame, subtitles, watermarks, blurry motion, flicker, duplicate subjects, distortion, compression artifacts.'});
        const samples=node('sample0','KSampler',{model,seed,steps,cfg:5,sampler_name:'uni_pc',scheduler:'simple',
            positive,negative,latent_image:latent,denoise:1});
        const images=node('rgb0','VAEDecode',{samples,vae});
        // Encode each format from the original lossless frames, avoiding a second lossy conversion.
        node('save0','SaveImage',{images,filename_prefix:'asset0'});
        return {graph,files,outputs:['clip.mp4'],models,video:{frames,extras}};
    }
    if(texture) {
        net=node('tile','SeamlessTiling',{model:net,tile_x:true,tile_y:true});
        vae=node('wrap','SeamlessTilingVAE',{vae,tile_x:true,tile_y:true});
    }
    const refs:Inputs={};
    let latent:Link;
    if(edit) {
        for(const [i,image] of files.entries())refs['image'+(i+1)]=node('input'+i,'LoadImage',{image});
        refs.image1=node('scale','ImageScale',{image:refs.image1!,width,height,upscale_method:'lanczos',crop:'center'});
        latent=node('latent','VAEEncode',{pixels:refs.image1,vae});
        const shift=node('shift','ModelSamplingAuraFlow',{model:net,shift:3.1});
        net=node('norm','CFGNorm',{model:shift,strength:1,pre_cfg:false});
    }else{
        latent=node('latent','EmptyFlux2LatentImage',{width,height,batch_size:1});
        node('sampler','KSamplerSelect',{sampler_name:'euler'});
        node('sigmas','Flux2Scheduler',{steps,width,height});
    }
    function conditioning(id:string,text:string) {
        if(!edit)return node(id,'CLIPTextEncode',{text,clip});
        const cond=node(id+'Ref','TextEncodeQwenImageEditPlus',{clip,vae,prompt:text,...refs});
        return node(id,'FluxKontextMultiReferenceLatentMethod',{conditioning:cond,reference_latents_method:'index_timestep_zero'});
    }
    const outputs:string[]=[];
    for(let i=0;i<views;i++) {
        // All angles retain the recorded seed. Only the requested view changes.
        const text=texture?'Seamless repeating texture, orthographic, uniform lighting. '+prompt:
            views===1?prompt:prompt+' Show a single '+viewNames[i]+' view of the subject.';
        const positive=conditioning('positive'+i,text);
        let samples:Link;
        if(edit) {
            const negative=conditioning('negative','');
            samples=node('sample'+i,'KSampler',{model:net,seed,steps,cfg:4,sampler_name:'euler',scheduler:'simple',
                positive,negative,latent_image:latent,denoise:1});
        }else{
            const negative=node('negative'+i,'ConditioningZeroOut',{conditioning:positive});
            const guider=node('cfg'+i,'CFGGuider',{model:net,positive,negative,cfg:1});
            const noise=node('noise','RandomNoise',{noise_seed:seed});
            samples=node('sample'+i,'SamplerCustomAdvanced',{noise,guider,sampler:['sampler',0],
                sigmas:['sigmas',0],latent_image:latent});
        }
        const images=node('rgb'+i,'VAEDecode',{samples,vae});
        node('save'+i,'SaveImage',{images,filename_prefix:'asset'+i});
        outputs.push(views>1?'view-'+(i+1)+'.png':texture?'texture.png':'image.png');
    }
    return {graph,files,outputs,models};
}
