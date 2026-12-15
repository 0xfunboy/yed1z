/** Run only after acceptance on the target hardware. This formats a private
 * operator registry on stdout. It does not publish it or change model files. */
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const [revision, flag, ...accepted] = process.argv.slice(2);
assert(revision && /^[a-f0-9]{40}$/.test(revision) && flag==='--verified' && accepted.length,
    'inventory.ts <source commit> --verified <tested ID> ...');
const ids=new Set(accepted);
const readWeights=(name:string)=>JSON.parse(readFileSync(join(import.meta.dirname,name),'utf8'));
const weights=readWeights('weights.json');
if(ids.has('triposr'))Object.assign(weights,readWeights('tripo-weights.json'));
const records: Array<[string,string,string[],number,string]> = [
    ['triposr','TripoSR · immagine in 3D',['mesh.from_image'],0,'CPU. Oggetto singolo su sfondo neutro o trasparente. Mesh GLB.'],
    ['sprite-extrude','Sprite 3D · estrusione 2,5D',['mesh.from_image'],0,'Richiede un PNG con trasparenza. Estrude la sagoma in un GLB con texture.'],
    ['sprite-rig','Scheletro verticale · 4 ossa',['rig.auto'],0,'GLB di Sprite 3D o TripoSR generato in chat. Aggiunge quattro ossa verticali per animare la sagoma.'],
    ['flux-2-klein-4b','FLUX.2 klein 4B',['image.generate','image.texture'],20000,'Concept, icone e texture ripetibili in PNG.'],
    ['qwen-image-edit-2511','Qwen Image Edit 2511',['image.edit'],40000,'Modifiche su immagine di riferimento e nuove viste.'],
    ['wan22-ti2v-5b','Wan 2.2 TI2V 5B',['video.generate'],34000,'Clip di 2–5 secondi da testo o immagine, con esportazione OGV o fotogrammi per Godot.']
];
const models=records.filter(([id])=>ids.has(id)).map(([id,name,types,vram_mb,description])=>{
    const procedural=id.startsWith('sprite-');
    const metadata=procedural?{revision,source:'https://github.com/0xfunboy/yed1z',code_commit:revision,license:'YED1Z',weights:[],procedural:true}
        :{revision:weights[id][0].revision,source:weights[id][0].source,code_commit:id==='triposr'?'107cefdc244c39106fa830359024f6a2f1c78871':'81ede5430d11d1b4020e8bf0d84fbf990896696e',license:id==='triposr'?'MIT':'Apache-2.0',weights:weights[id]};
    return {id,name,types,vram_mb,description,...metadata,verified:true,node:'EVO02'};
});
assert.equal(models.length,ids.size,'Unknown generator ID');
process.stdout.write(JSON.stringify({models},null,2)+'\n');
