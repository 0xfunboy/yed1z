import { checkEvidence } from './project-check.ts';
import path from 'node:path';
import type { Evidence, MediaJob, Run } from '../contracts.ts';
import type { ExecutionResult } from '../execution/types.ts';
import { requestedMediaOutput } from '../shared/intent.ts';
import { hash } from '../util.ts';

type Item = { kind:'download'|'artifact'|'test'|'launch'|'media'; label:string;
    status:'pending'|'verified'|'failed'|'denied'|'expired'|'changed'; evidenceId?:string };
export interface Delivery {
    status:'pending'|'verified'|'partial'|'blocked';
    revision:string;
    expected:number;
    verified:number;
    items:Item[];
}
type Observation = {path:string; destination:'models'|'workspace'; expected?:string; actual?:string; valid:boolean};
const sha=(s:unknown)=>typeof s==='string' && /^[a-f0-9]{64}$/iu.test(s) ? s.toLowerCase() : undefined;
export const deliveryGoal=(run:Run)=>[run.goal,...(run.guidance??[]).map(row=>row.text)].join('\n');
const segment=/^(.*?)(\d{5})-of-(\d{5})(\.\w+)$/iu;

/** Skip only interpreter switches known to take no inline code or path.
 * A shell string or test glob can itself contain a name such as test.js. */
function commandProgram(exe:string,argv:string[]) {
    const bin=exe.replace(/\.exe$/iu,'').toLowerCase();
    const options=/^python(?:[23](?:\.\d+)?)?$/u.test(bin) ? /^-[uOIB]+$/u :
        bin==='node' ? /^--(?:experimental-strip-types|enable-source-maps|no-warnings)$/u :
        bin==='pwsh' ? /^-(?:nologo|noprofile|noninteractive|file)$/iu :
        ['bash','sh'].includes(bin) ? /^-[eux]+$/u : undefined;
    if(!options)return exe;
    const script=argv.find(part=>!options.test(part));
    return typeof script==='string' && !script.startsWith('-') ? path.posix.basename(script.replaceAll('\\','/')) : exe;
}

/** Attach machine facts, never URLs, prompts, executable arguments or provider text. */
export function deliveryFacts(name:string,args:Record<string,unknown>,result:ExecutionResult) {
    if (name==='run_command') {
        const exe=String(args.executable??args.recipeId??'').split(/[\\/]/u).at(-1) ?? '';
        const argv=Array.isArray(args.args)?args.args:[];
        const {test,build,preview,targeted}=checkEvidence(args,exe,argv);
        const launch=!preview && /\.(?:exe|appimage|x86_64)$/iu.test(exe) ? exe : undefined;
        const program=commandProgram(exe,argv);
        const benchmark=!preview && program!=='test' && /(?:^|[._-])(?:bench(?:mark)?s?|smoke|eval|test|inference)(?:$|[._-])/iu.test(program);
        // A wrapper can exit successfully despite cancellations reported by
        // the test runner. A later isolated run cannot clear this result.
        const cancelled=test && /^(?:#|ℹ)\s+cancelled\s+[1-9]\d*\s*$/imu.test(result.output);
        return {commandCheck:{test,build,launch,...(targeted && {targeted:true}),...(benchmark && {benchmark:true}),
            ...(cancelled && {cancelled:true}),passed:!cancelled && result.ok && (result.exitCode??result.evidence.at(-1)?.exitCode)===0}};
    }
    if (!['download_file','inspect_file'].includes(name) || typeof args.path!=='string') return {};
    const data=result.data as {matches?:boolean;verified?:boolean;sha256?:string}|undefined;
    const expected=sha(args.sha256),actual=sha(data?.sha256);
    return {transferCheck:{path:path.posix.normalize(args.path.replaceAll('\\','/')),destination:args.destination==='models'?'models':'workspace',
        expected,actual,valid:!!(result.ok && actual && expected===actual && (name==='inspect_file'?data?.matches:data?.verified))} satisfies Observation};
}

/** A requested transfer is different from a past transfer, a status
 * question, a request for instructions, or permission to write a file. */
export function wantsDownloads(goal:string) {
    const plain=goal.replace(/`{3}[^]*?`{3}/gu,' ').replace(/`[^`]*`/gu,' file ').trim();
    if(/^downloads?\s*(?:[?!.]|$|(?:status|state|progress|complet\w*|fermo|bloccato|in corso|in pausa|finito|terminato|avviato|failed|done|running)\b)/iu.test(plain))return false;
    if(/\b(?:non|senza|never|don't|do not|without)\s+(?:(?:ri)?scaric\w*|download\w*|avviare il download)\b/iu.test(plain) ||
        /\b(?:dammi|mostrami|spiegami|scrivimi|give me|show me)\s+(?:(?:solo|il|un|i|lo|the|a)\s+)*(?:comand\w*|script|istruzioni|command|instructions|come|how)\b/iu.test(plain))return false;
    return /(?:^|[.!?:,;]\s*|\b(?:e|poi|anche|please|and|then|puoi|devi|ok|va bene|per favore|inizia a|comincia a|procedi a|start|go ahead and)\s+)(?:(?:ri)?scarica(?:mi|re|lo|la|li|le|rlo|rla|rli|rle)?|scarichi|download(?:ing)?|get the files|(?:avvia|inizia|fai partire) (?:il |i )?downloads?)\b/iu.test(plain);
}

export function wantsPostTransferTest(goal:string) {
    return /\b(?:testa(?:r)?l[oaie]|prova(?:r)?l[oaie]|collauda(?:r)?l[oaie]|(?:testa|prova|collauda) (?:il |i |la )?modell[oi]|(?:esegui|lancia|avvia|fai|run)(?: anche)? (?:il |i |un |the |a )?(?:benchmarks?|tests?)|(?:test|benchmark) (?:it|the model|them))\b/iu.test(goal) &&
        !/\b(?:non|senza|don't|do not|without)\s+(?:test|prov|collaud|benchmark|esegui|lanci|avvi)/iu.test(goal);
}

const numbers:Record<string,number>={due:2,two:2,tre:3,three:3,quattro:4,four:4,cinque:5,five:5,sei:6,six:6,sette:7,seven:7,otto:8,eight:8,nove:9,nine:9,dieci:10,ten:10};
function transferItems(goal:string, receipts:Evidence[], completed:Set<string>):Item[] {
    const quantity=/(?:^|\s)(\d{1,4}|[a-z]+)\s+(?:files?|shards?|parti|parts|download|frammenti)\b/giu;
    let count=1;
    for(const [,word] of goal.matchAll(quantity)) count=Math.max(count,numbers[word!.toLowerCase()] ?? (Number(word)||0));
    const named=new Set([...goal.matchAll(/(?:^|[\s"'\x60])([\w./-]+\.(?:gguf|safetensors|bin|pt|pth|onnx|zip|tar|gz))\b/giu)].map(m=>m[1]!.replace(/^\.\//u,'')));
    const checks=new Map<string,Item & {digest?:string}>();
    const groups=new Set<string>();
    const key=(scope:string,p:string)=>scope+'\0'+p;
    // An isolated status check is scoped to the inspected artifact. Its
    // filename describes the publisher's set, not permission to repair it all.
    const weights=!named.size && wantsDownloads(goal) && /\b(?:modell[oi]|models?|pesi|weights?|gguf|safetensors)\b/iu.test(goal);
    const allParts=weights && !/\b(?:solo|only|singolo|single)\b/iu.test(goal) || count>1 || /\b(?:tutti|tutte|inter[ao]|completa|completo|completare|all|complete|entire|shards|parti)\b/iu.test(goal);
    const single=count===1 && named.size===1 && !/\b(?:tutti|all|completa|recover|recupera)\b/iu.test(goal);
    for(const receipt of receipts) {
        const details=receipt.details;
        const obs=details?.transferCheck as Observation|undefined;
        if(!obs) {
            if(Array.isArray(details?.fileChanges)) for(const change of details.fileChanges) {
                const prev=checks.get(key('workspace',change.path));
                if(prev && change.sha256!==prev.digest) {prev.status='changed';prev.evidenceId=receipt.id;}
            }
            continue;
        }
        const {destination,path:file}=obs, id=key(destination,file);
        const prev=checks.get(id);
        const matches=[...named].find(n=>n===file || !n.includes('/') && path.posix.basename(file)===n);
        const shard=segment.exec(file);
        if(named.size && !matches && !(shard && [...named].some(n=>segment.exec(n)?.[1]===shard[1]))) continue;
        if(weights && receipt.title==='inspect_file' && !prev && /\.(?:py|sh|js|log|md|txt|json|yaml|yml)$/iu.test(file) && !/\b(?:config|manifest|tokenizer|metadata)\b/iu.test(goal)) continue;
        if(receipt.title==='inspect_file' && !obs.expected && !prev && !matches) continue;
        if(shard && !single && (allParts || receipt.title==='download_file') && Number(shard[3])<=9999 && Number(shard[2])>0 && Number(shard[2])<=Number(shard[3])) {
            count=Math.max(count,Number(shard[3]));
            const family=key(destination,shard[1]+shard[3]+shard[4]);
            for(let i=1;!groups.has(family)&&i<=Number(shard[3])&&checks.size<10000;i++) {
                const label=shard[1]+String(i).padStart(5,'0')+'-of-'+shard[3]+shard[4];
                if(!checks.has(key(destination,label))) checks.set(key(destination,label),{kind:'download',label,status:'pending'});
            }
            groups.add(family);
        }
        let status:Item['status']='failed';
        if(details?.approvalExpired) status='expired';
        else if(details?.denied) status='denied';
        else if(obs.actual && (prev?.digest && prev.digest!==obs.actual || obs.expected && obs.expected!==obs.actual)) status='changed';
        else if(receipt.ok && (receipt.title==='inspect_file' || completed.has(receipt.id)) &&
            (obs.valid || !obs.expected && !!obs.actual && prev?.digest===obs.actual)) status='verified';
        checks.set(id,{kind:'download',label:file,evidenceId:receipt.id,status,digest:prev?.digest??obs.expected});
    }
    const items:Item[]=[...checks.values()].map(({digest:_,...item})=>item);
    if(weights && !items.some(i=>!/\.(?:py|sh|js|log|md|txt|json|yaml|yml)$/iu.test(i.label)) &&
        !/\b(?:config|manifest|tokenizer|metadata)\b/iu.test(goal))
        items.push({kind:'download',label:'Pesi del modello',status:'pending'});
    for(const name of named) if(!items.some(i=>i.label===name || path.posix.basename(i.label)===name))
        items.push({kind:'download',label:name,status:'pending'});
    while(items.length<count) items.push({kind:'download',label:'File '+(items.length+1),status:'pending'});
    return items;
}

export function softwareRequirements(goal:string) {
    const game=/\b(?:implementa|crea|sviluppa|build|create|implement|develop)\b[^.?!\n]{0,40}\b(?:gioco|videogioco|game)\b/iu.test(goal);
    const build=/\b(?:consegna|genera|crea|esporta|compila|produce|deliver|export)\b[^.?!\n]{0,30}\b(?:build|eseguibile|executable)\b/iu.test(goal);
    const test=/\b(?:(?:ri)?esegui|(?:ri)?lancia|avvia|(?:re)?run|verifica|verify)\b[^.?!\n]{0,16}\b(?:test|tests|suite)\b/iu.test(goal);
    const launch=build && /\b(?:avvia(?:la|lo)?|lancia(?:la|lo)?|launch|start|avvio)\b/iu.test(goal);
    const checkBuild=/\b(?:verifica|prova|verify|check|test)\s+(?:(?:la|una|the)\s+)?build\b/iu.test(goal);
    const scripts=[...goal.matchAll(/\b(?:scrivi|implementa|correggi|modifica|write|implement|fix)\b[^.?!\n]{0,80}?\b(?:in|nel file|inside)\s+["'`]?([\w./-]+\.[\w]+)\b/giu)]
        .map(row=>row[1]!).filter(name=>source.test(name));
    const fullSuite=!/\b(?:non|senza|do not|don['’]t|never|without) (?:esegu|lanci|avvi|(?:re)?run)/iu.test(goal) &&
        /\b(?:suite completa|(?:intera|tutta la|full|complete|entire) (?:test )?suite|tutti i test|all tests)\b/iu.test(goal);
    return {game,build,test,launch,checkBuild,scripts,fullSuite:test && fullSuite};
}
const artifact=/\.(?:exe|appimage|x86_64|apk|aab|wasm|zip|dmg|msi|jar|ipa)$/iu;
const source=/\.(?:gd|tscn|godot|cs|py|[cm]?[jt]sx?|html|lua|rs|go|cpp|java|swift|c|gdextension)$/iu;
const manifest=/(?:^|[\\/])(?:package(?:-lock)?\.json|tsconfig(?:\.[\w-]+)?\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.(?:toml|lock)|go\.(?:mod|sum)|pyproject\.toml)$/iu;
/** A full check already attempted (even if it failed) supersedes a
 * successful subset. A refusal or a missing prerequisite stops replanning. */
export function needsFullSuite(receipts:Evidence[],answer:string) {
    if(/\b(?:bloccat[oa]|impediment[oi]|non posso|impossibile|non disponibile|manca(?:no)?|blocked|unavailable|cannot|missing|permission|permess[oi])\b/iu.test(answer))return false;
    const last=receipts.findLast(row=>(row.details?.commandCheck as {test?:boolean})?.test);
    const check=last?.details?.commandCheck as {targeted?:boolean;passed?:boolean}|undefined;
    return !!(last?.ok && check?.targeted && check.passed);
}

export function softwareItems(goal:string,receipts:Evidence[],completed:Set<string>,files:string[]) {
    const required=softwareRequirements(goal);
    const items:Item[]=[];
    const proof=(name:string)=>receipts.findLast(r=>completed.has(r.id) && Array.isArray(r.details?.fileChanges) &&
        r.details.fileChanges.some(c=>c.path?.replaceAll('\\','/')===name && c.kind!=='deleted' && c.sha256!==null));
    const binary=files.find(name=>artifact.test(name) && proof(name));
    const code=files.find(name=>source.test(name) && proof(name));
    const add=(kind:Item['kind'],label:string,ev?:Evidence)=>items.push({kind,label,status:ev?'verified':'pending',evidenceId:ev?.id});
    for(const name of new Set(required.scripts)) add('artifact',name,files.includes(name) ? proof(name) : undefined);
    if(required.game) add('artifact',code??'Sorgenti del gioco',code ? proof(code):undefined);
    if(required.build) add('artifact',binary??'Build eseguibile',binary ? proof(binary):undefined);
    for(const kind of ['test','launch','checkBuild'] as const) if(required[kind]) {
        let passed:Evidence|undefined;
        for(const row of receipts) {
            const check=row.details?.commandCheck as {passed:boolean;test:boolean;targeted?:boolean;build:boolean;launch?:string}|undefined;
            if(Array.isArray(row.details?.fileChanges) && row.details.fileChanges.some(c=>source.test(c.path)||artifact.test(c.path)||manifest.test(c.path))) passed=undefined;
            if(kind==='test' && required.fullSuite && check?.targeted) {
                if(!row.ok || !check.passed)passed=undefined;
                continue;
            }
            if(check && (kind==='test' ? check.test : kind==='checkBuild' ? check.build : binary && check.launch===path.posix.basename(binary))) passed=check.passed&&row.ok ? row:undefined;
        }
        add(kind==='launch'?'launch':'test',kind==='test'?'Esecuzione dei test':kind==='checkBuild'?'Verifica della build':'Avvio della build',passed);
    }
    return items;
}

export function verifiedMedia(run:Run,job:MediaJob) {
    const wanted=run.spec?.mediaRequest ?? requestedMediaOutput(run.goal);
    if(job.runId!==run.id || job.conversationId!==run.conversationId || job.type!==wanted ||
        run.spec?.mediaModelId && run.spec.mediaModelId!==job.model.id || job.status!=='succeeded') return false;
    const dimensions=/\b(\d{2,5})\s*[x×]\s*(\d{2,5})\b/iu.exec(run.goal);
    if(dimensions && (+dimensions[1]!==job.params.width || +dimensions[2]!==job.params.height)) return false;
    const duration=/\b(\d+(?:[.,]\d+)?)\s*(?:second[io]|seconds?|s)\b/iu.exec(run.goal);
    const video=job.type==='video.generate'||job.type.startsWith('shot.');
    if(video && duration && Math.abs(+(duration[1]!.replace(',','.'))-(job.metrics.clip_duration_s??0))>0.1) return false;
    const target=run.goal.replace(/^\s*(?:trasforma|transform|converti|convert|turn)\b.*?\s+(?:in|into|to)\s+/iu,'');
    const format=/\b(png|jpe?g|webp|mp4|glb|gltf|webm|gif|zip)\b/iu.exec(target)?.[1]?.toLowerCase();
    if(job.type==='scene.unreal'){
        if(job.model.id!=='studio-unreal'||(job.metrics.bones??0)!==21||!((job.metrics.animations??0)>=4&&
            (job.metrics.triangles??0)>0)||format&&format!=='zip'||
            /\b(?:build|compil\w*|executables?|eseguibil\w*|packaged|cook(?:ed)?|playtest|exe|apk|uasset|fbx|usd)\b/iu.test(run.goal))return false;
        return job.outputs.length===3&&['unreal.zip','asset.glb','character.glb'].every((name,i)=>{
            const f=job.outputs[i];
            return f?.name===name&&f.bytes>0&&sha(f.sha256)&&f.mime===(i?'model/gltf-binary':'application/zip');
        });
    }
    if(job.type==='character.animate' && !((job.metrics.bones??0)>0 && (job.metrics.animations??0)>0))return false;
    if(job.type.startsWith('shot.') && !(job.metrics.frames===job.params.frames && job.metrics.fps===24))return false;
    return job.outputs.some(f=>f.bytes>0 && sha(f.sha256) && (!format || f.name.toLowerCase().endsWith('.'+format)) &&
        (job.type.startsWith('image.') ? f.mime.startsWith('image/') : video ? f.mime.startsWith('video/') : job.type==='scene.game' ? f.mime==='application/zip' :
            /\.(?:glb|gltf)$/iu.test(f.name) && (job.type==='rig.auto' ? job.metrics.bones : job.metrics.triangles)!>0));
}

export function delivery(run:Run,receipts:Evidence[],completed:string[],options:{transfer?:boolean;files?:string[];media?:(id:string)=>MediaJob|undefined}):Delivery|undefined {
    const verifiedIds=new Set(completed);
    const goal=deliveryGoal(run);
    const items=options.transfer ? transferItems(goal,receipts,verifiedIds) : [];
    if(options.transfer && wantsPostTransferTest(goal)) {
        // A pre-flight test or a script written before the transfer is not
        // evidence of a test run on the newly acquired files.
        const ids=new Set(items.map(item=>item.evidenceId));
        const last=receipts.findLastIndex(row=>ids.has(row.id));
        const check=last>=0 && items.every(i=>i.status==='verified') ? receipts.slice(last+1).findLast(row=>{
            const fact=row.details?.commandCheck as {test?:boolean;benchmark?:boolean}|undefined;
            return row.title==='run_command' && (fact?.test || fact?.benchmark);
        }) : undefined;
        const passed=check?.ok && (check.details?.commandCheck as {passed?:boolean})?.passed;
        items.push({kind:'test',label:'Esecuzione del test dopo il download',status:passed?'verified':check?'failed':'pending',evidenceId:check?.id});
    }
    if(options.files) items.push(...softwareItems(goal,receipts,verifiedIds,options.files));
    const medium=run.spec?.mediaRequest ?? requestedMediaOutput(run.goal);
    if(medium) {
        const proof=receipts.find(r=>{
            if(!r.ok || r.title!=='generate_asset' || typeof r.details?.mediaJobId!=='string') return false;
            const job=options.media?.(r.details.mediaJobId);
            return !!job && job.job_id===r.details.mediaJobId && verifiedMedia(run,job);
        });
        items.push({kind:'media',label:medium,status:proof?'verified':'pending',evidenceId:proof?.id});
        if(!run.spec?.mediaRequest && options.files) {
            const target=/\b(?:in|into|to|come|as)\s+["'`]?([\w./-]+\.(?:png|webp|gif|jpe?g|glb|gltf|mp4|webm|ogv))\b/iu.exec(run.goal)?.[1];
            const saved=proof && receipts.find(row=>row.ok && row.title==='export_asset' && verifiedIds.has(row.id) &&
                row.details?.mediaJobId===proof.details?.mediaJobId && typeof row.details?.requestedPath==='string' &&
                (!target || row.details.requestedPath===target) && options.files?.includes(row.details.requestedPath));
            items.push({kind:'artifact',label:target??'Esportazione nel progetto',status:saved?'verified':'pending',evidenceId:saved?.id});
        }
    }
    if(!items.length) return;
    const verified=items.filter(i=>i.status==='verified').length;
    return {revision:hash(JSON.stringify([run.id,run.goal,run.guidance])),expected:items.length,verified,items,status:verified===items.length?'verified':
        verified?'partial':items.some(item=>item.status!=='pending')?'blocked':'pending'};
}

export function partialMessage(report:Delivery) {
    const labels={pending:'senza conferma',verified:'verificato',failed:'non riuscito',changed:'integrità da verificare',denied:'rifiutato',expired:'approvazione scaduta'};
    const details=report.items.filter(i=>i.status!=='verified').slice(0,8).map(i=>i.label.replace(/[\x00-\x1f\x60]/gu,' ').slice(-150)+' · '+labels[i.status]);
    return ['Consegna parziale. Risultati verificati '+report.verified+'/'+report.expected+'.',...details.map(s=>'- '+s)].join('\n');
}
