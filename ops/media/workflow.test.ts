import assert from 'node:assert/strict';
import test from 'node:test';
import type {WorkerPayload} from '../../src/media/worker.ts';
import {prepare} from './workflow.ts';

const params={width:512,height:512,prompt:'blue ceramic owl'};
const generate:WorkerPayload={...params,modelId:'flux-2-klein-4b',type:'image.generate',seed:42,inputs:[],params};
const edit:WorkerPayload={...generate,modelId:'qwen-image-edit-2511',type:'image.edit',inputs:[{name:'owl.webp',base64:''}]};
const video:WorkerPayload={...generate,modelId:'wan22-ti2v-5b',height:320,type:'video.generate'};

test('Klein uses the pinned distilled 4B graph and a reproducible seed',()=>{
    const {graph,outputs}=prepare(generate);
    assert.equal(graph.net.inputs.unet_name,'flux-2-klein-4b.safetensors');
    assert.equal(graph.noise.inputs.noise_seed,42);
    assert.equal(graph.sigmas.inputs.steps,4);
    assert.equal(graph.cfg0.inputs.cfg,1);
    assert.equal(graph.tile,undefined);
    assert.deepEqual(outputs,['image.png']);
});

test('texture enables periodic attention and VAE wrapping on both axes',()=>{
    const {graph}=prepare({...generate,type:'image.texture'});
    assert.equal(graph.tile.class_type,'SeamlessTiling');
    assert.equal(graph.wrap.class_type,'SeamlessTilingVAE');
    assert.deepEqual(graph.cfg0.inputs.model,['tile',0]);
    assert.deepEqual(graph.rgb0.inputs.vae,['wrap',0]);
    for(const node of [graph.tile,graph.wrap])assert.ok(node.inputs.tile_x && node.inputs.tile_y);
});

test('Qwen edit uses private image names, multiple references and one seed across angles',()=>{
    const {graph,outputs,files}=prepare({...edit,params:{...params,views:4,steps:12},
        inputs:[...edit.inputs,{name:'other.jpg',base64:''}]});
    assert.equal(graph.net.inputs.unet_name,'qwen_image_edit_2511_fp8mixed.safetensors');
    assert.deepEqual(files,['ref1.png','ref2.png']);
    assert.equal(graph.input0.inputs.image,'ref1.png');
    assert.deepEqual(graph.positive3Ref.inputs.image2,['input1',0]);
    assert.notEqual(graph.positive0Ref.inputs.prompt,graph.positive3Ref.inputs.prompt);
    assert.equal(graph.sample3.inputs.seed,42);
    assert.equal(graph.sample3.inputs.steps,12);
    assert.equal(outputs.length,4);
    assert.equal(new Set(outputs).size,4);
});

test('rejects crossed models, unsuitable references and unsupported output dimensions',()=>{
    assert.throws(()=>prepare({...generate,modelId:edit.modelId}));
    assert.throws(()=>prepare({...edit,inputs:[]}));
    assert.throws(()=>prepare({...edit,inputs:[{name:'a.svg',base64:''}]}));
    assert.throws(()=>prepare({...edit,params:{...params,views:5}}));
    assert.throws(()=>prepare({...generate,type:'image.texture',width:768,height:768}));
    assert.throws(()=>prepare({...generate,type:'image.texture',width:1024}));
    assert.throws(()=>prepare({...generate,width:511}));
    assert.throws(()=>prepare({...generate,seed:-1}));
});

test('Wan uses the 5B workflow with optional starting image and lossless frames',()=>{
    const {graph}=prepare(video);
    assert.equal(graph.net.inputs.unet_name,'wan2.2_ti2v_5B_fp16.safetensors');
    assert.equal(graph.latent.inputs.start_image,undefined);
    assert.equal(graph.latent.inputs.length,49);
    assert.equal(graph.sample0.inputs.steps,20);
    assert.equal(graph.sample0.inputs.seed,42);
    assert.equal(graph.save0.class_type,'SaveImage');
    const start=prepare({...video,inputs:edit.inputs,params:{...params,frames:93,export:['ogv','zip']}});
    assert.deepEqual(start.graph.latent.inputs.start_image,['input0',0]);
    assert.deepEqual(start.video,{frames:93,extras:['ogv','zip']});
});

test('invalid frame counts, aspect sizes and unbounded ZIP exports are refused before loading',()=>{
    for(const frames of [1,48,50,121])assert.throws(()=>prepare({...video,params:{...params,frames}}));
    assert.throws(()=>prepare({...video,width:528}));
    assert.throws(()=>prepare({...video,height:2048}));
    assert.throws(()=>prepare({...video,params:{...params,frames:117,export:['zip']}}));
    assert.throws(()=>prepare({...video,params:{...params,export:['other']}}));
});
