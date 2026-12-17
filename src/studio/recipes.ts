import {createHash} from 'node:crypto';
import {assert} from '../util.ts';
import {godotFiles} from './adapters/godot.ts';
import {gameFiles} from './games.ts';

export const recipes=[
    {id:'godot',title:'Lume di Marea',genre:'RPG',engine:'Godot 4',entry:'project.godot'},
    {id:'rpg',title:'La baia dei venti',genre:'RPG',engine:'Web',entry:'index.html'},
    {id:'platformer',title:'Corriere lunare',genre:'Platformer',engine:'Web',entry:'index.html'},
    {id:'puzzle',title:'Atlante di luce',genre:'Puzzle',engine:'Web',entry:'index.html'}
] as const;

const digest=(bytes:string)=>createHash('sha256').update(bytes).digest('hex');
const cache=new Map<string,ReturnType<typeof compile>>();

function compile(recipe:typeof recipes[number]) {
    const source=recipe.id==='godot'?godotFiles():gameFiles(recipe.id);
    assert(Object.hasOwn(source,recipe.entry),500,'STUDIO_ENTRY','Progetto privo di file iniziale.');
    const assets=Object.entries(source).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([path,content])=>{
        assert(/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,100}$/.test(path) && !path.includes('..') &&
            typeof content==='string' && !content.includes('\0') && Buffer.byteLength(content)<=500000,
            500,'STUDIO_TEMPLATE','File del modello non valido.');
        return {path,bytes:Buffer.byteLength(content),sha256:digest(content)};
    });
    const manifest={schema:1,...recipe,assets,origin:'YED1Z Studio',offline:true,
        release:'unapproved',requiresHumanReview:['rights','playtest','distribution'],
        milestones:[
            {id:'import',after:[],expect:recipe.entry},
            {id:'playtest',after:['import'],expect:'start, input, core loop, completion, restart'},
            {id:'review',after:['playtest'],expect:'visual, accessibility, performance, license and platform review'},
            {id:'release',after:['review'],humanApproval:true}
        ]};
    const revision=digest(JSON.stringify(manifest));
    const files:Record<string,string>=Object.freeze({...source,'studio.json':JSON.stringify({...manifest,revision},null,2)+'\n'});
    return {files,manifest:{...manifest,revision,files:Object.keys(files)}};
}

export function blueprint(id:unknown) {
    const recipe=recipes.find(r=>r.id===id);
    assert(recipe,404,'STUDIO_RECIPE','Progetto iniziale non disponibile.');
    let project=cache.get(recipe.id);
    if(!project) {project=compile(recipe);cache.set(recipe.id,project);}
    return project;
}
