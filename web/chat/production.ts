import {localInputs,upload} from './production-inputs.ts';
import type {ClientApi} from '../api.ts';
import type {ViewControls} from '../ui/controls.ts';
import type {MediaJob,MediaType} from '../../src/media-contracts.ts';
import type {Production} from '../../src/studio/plan-schema.ts';
import {mediaCard,mediaTypeLabel,activeMedia} from './media.ts';
import {blueprint,chooseModels,productions} from './production-recipes.ts';

const plans='/api/studio/plans';
type Visible=Omit<Production,'signature'|'ownerId'|'revision'>;
type Model={modelId:string;types:MediaType[];autoDepth?:boolean;name?:string};
export function productionPanel(root:HTMLElement,conversation:string,models:Model[],api:ClientApi,
  ui:ViewControls,english:boolean,current:()=>boolean){
  const t=(it:string,en:string)=>english?en:it;
  const live=()=>root.isConnected&&current();
  const add=<K extends keyof HTMLElementTagNameMap>(parent:HTMLElement,tag:K,text='',cls='')=>{
    const child=ui.el(tag,cls,text);
    parent.append(child);
    return child;
  };
  const top=add(root,'div','','production-line');
  add(top,'strong',t('Produzione locale','Local production'));
  const history=add(top,'button',t('Aggiorna lavori','Refresh jobs'),'button small subtle');
  const grid=add(root,'div','','production-grid');
  function field<K extends 'input'|'select'|'textarea'>(name:string,tag:K){
    const l=add(grid,'label');
    add(l,'span',name);
    return add(l,tag);
  }
  function option(s:HTMLSelectElement,value:string,text:string){add(s,'option',text).value=value;}
  const recipes=productions.filter(r=>chooseModels(models,r).every(Boolean));
  if(!recipes.length){root.replaceChildren();return;}
  const pick=field(t('Percorso','Workflow'),'select');
  for(const r of recipes)option(pick,r.id,english?r.en:r.it);
  const source=field(t('Sorgente in chat','Chat source'),'select');
  const brief=field(t('Descrizione o nome della revisione','Prompt or revision name'),'textarea');
  brief.maxLength=4000;brief.rows=2;brief.parentElement!.className='production-wide';
  const pipeline=add(grid,'div','','studio-note production-wide');
  const uploaded=field(t('File locale · max 5 MiB','Local file · up to 5 MiB'),'input');
  uploaded.type='file';
  const seed=field('Seed','input');
  seed.type='number';seed.min='0';seed.max='2147483647';seed.placeholder=t('Casuale','Random');
  const preset=field(t('Formato a 24 fps','Size at 24 fps'),'select');
  const camera=field(t('Camera','Camera'),'select');
  for(const [k,v] of [['push',t('Avvicinamento','Push')],['pan',t('Panoramica','Pan')],['locked',t('Fissa','Locked')]])option(camera,k,v);
  const length=field(t('Durata in fotogrammi','Length in frames'),'input');
  length.type='number';length.min='24';length.max='240';length.value='96';
  const offset=field(t('Fotogramma iniziale','First frame'),'input');
  offset.type='number';offset.min='0';offset.max='3599';offset.value='0';
  const opacity=field(t('Opacità del primo piano','Foreground opacity'),'input');
  opacity.type='range';opacity.min='0';opacity.max='1';opacity.step='.05';opacity.value='1';
  function toggle(label:string){
    const input=field(label,'input');input.type='checkbox';input.parentElement!.className='production-toggle';
    return input;
  }
  const master=toggle(t('Master EXR e montaggio','EXR master and edit'));
  const depth=toggle(t('Profondità automatica','Automatic depth'));
  const review=toggle(t('Approva le fasi intermedie','Review intermediate steps'));review.checked=true;
  const extras=localInputs(grid,ui,english);
  const rights=toggle(t('Ho i diritti sui file forniti','I have rights to the supplied files'));
  const summary=add(root,'p','','studio-note');
  const run=add(root,'button',t('Avvia produzione','Start production'),'button primary');run.disabled=true;
  const status=add(root,'p','','studio-note');status.setAttribute('role','status');
  const queue=add(root,'div','','production-queue');
  const library=add(root,'details','','production-library');
  const label=add(library,'summary',t('Revisioni della chat','Conversation revisions'));
  add(library,'p',t('I file temporanei scadono dopo 8 giorni. Puoi conservare fino a 512 MiB finché la chat resta invariata.',
    'Temporary files expire after eight days. Keep up to 512 MiB while this chat stays unchanged.'),'studio-note');
  const cards=add(library,'div');
  const selected=()=>recipes.find(r=>r.id===pick.value)!;
  let jobs:MediaJob[]=[],busy=false,timer:number|undefined,serial=0;
  let nonce='',previous='';
  const hidden=(field:HTMLElement,value:boolean)=>{field.parentElement!.hidden=value;};
  function show(){
    const r=selected(),file=uploaded.files?.[0],choosing=!!file&&!uploaded.parentElement!.hidden;
    const shot=r.types.some(x=>x.startsWith('shot.')),video=r.types.includes('video.generate');
    hidden(offset,!shot||video||!(source.selectedOptions[0]?.dataset.mime==='video/mp4'||choosing&&file?.name.toLowerCase().endsWith('.mp4')));
    const auto=!!chooseModels(models,r).at(-1)?.autoDepth;
    extras.show(auto,!offset.parentElement!.hidden&&camera.value==='locked');
    hidden(depth,!shot||!auto||extras.supplied('depth')||(!video&&!source.value&&!choosing)||Number(opacity.value)===0);
    const local=choosing||extras.files().length>0;
    hidden(rights,!local);
    const seconds=(video?r.id==='cut'?120:96:Number(length.value))/24;
    const videoNote=shot?[ui.formatNumber(seconds,2)+' s',t('24 fps · senza audio','24 fps · silent'),
      ...(master.checked?[t('Il master deve rientrare in 52 MiB','The master must fit within 52 MiB')]:[])].join(' · '):'';
    const original=r.types.some(type=>/^(mesh\.prepare|character\.|scene\.|shot\.)/.test(type));
    summary.textContent=[videoNote,r.types.includes('scene.unreal')?
      t('ZIP dei sorgenti per Unreal Engine 5.8. Compila e prova il progetto sul tuo PC. Il GLB principale è l’oggetto.',
        'Unreal Engine 5.8 source ZIP. Build and test on your PC. The main GLB supplies the prop.'):'',original?t('I passaggi Studio usano modelli di scena e movimenti predefiniti. La descrizione dà un nome alla revisione.',
      'Studio uses predefined scenes and movements. The description labels the revision.'):'',
      r.types.some(type=>!type.startsWith('shot.')&&!['mesh.prepare','scene.game','scene.unreal','character.animate'].includes(type))?
      t('L’elaborazione sugli EVO attende una configurazione compatibile. Puoi riprovare senza perdere le fasi completate.',
        'EVO work requires a compatible configuration. You can retry without losing completed steps.'):''].filter(Boolean).join(' ');
    run.disabled=busy||!brief.value.trim()||!!r.required&&!source.value&&!choosing||local&&!rights.checked||choosing&&!!source.value
      ||!seed.validity.valid||shot&&!video&&(!length.value||!length.validity.valid||!offset.validity.valid);
  }
  function sources(){
    const old=source.value,r=selected();
    source.replaceChildren();
    option(source,'',r.required?t('Seleziona un risultato','Choose a result'):t('Nessuna · usa la base','None · use default'));
    for(const job of jobs)if(job.status==='succeeded')for(const [index,file] of job.outputs.entries()){
      if(!(r.source==='glb'?file.mime==='model/gltf-binary':r.source==='image'?file.mime==='image/png':
        r.source==='plate'&&['image/png','video/mp4'].includes(file.mime)))continue;
      option(source,job.job_id+':'+index,file.name+' · '+job.params.prompt.slice(0,44)+' · '+file.sha256.slice(0,8));
      source.lastElementChild!.setAttribute('data-mime',file.mime);
    }
    source.value=old;
    if(source.selectedIndex<0)source.selectedIndex=0;
    show();
  }
  function configure(){
    const r=selected(),shot=r.types.some(x=>x.startsWith('shot.')),video=r.types.includes('video.generate');
    extras.reset(r.id);
    pipeline.textContent=chooseModels(models,r).map(m=>m?.name??m?.modelId).join(' → ');
    hidden(source,!r.source);hidden(review,r.types.length<2);
    hidden(uploaded,!r.source||r.types.length>1);
    uploaded.value='';rights.checked=false;source.value='';
    uploaded.accept=r.source==='glb'?'.glb':r.source==='plate'?'.mp4,.jpg,.jpeg,.png':'.png,.jpg,.jpeg,.webp';
    for(const control of [master,opacity,preset,camera])hidden(control,!shot);
    opacity.value=r.id==='fx'?'1':'0';
    offset.value='0';length.value='96';master.checked=false;depth.checked=false;
    hidden(length,!shot||video);
    preset.replaceChildren();
    for(const size of ['512×320','640×384','320×512','512×512','1280×704',...video?[]:['1280×720']])option(preset,size,size);
    camera.value=video||r.id==='fx'?'locked':'push';
    brief.placeholder=t('Indica il soggetto o il nome di questa prova','Describe the subject or name this take');
    sources();
  }
  const message=(e:unknown)=>{if(live())status.textContent=e instanceof Error?e.message:t('Operazione non riuscita','Operation failed');};
  async function change(work:()=>Promise<unknown>){
    if(!live()||busy)return;
    busy=true;show();status.textContent='';
    try{await work();}catch(e){message(e);}
    finally{busy=false;if(live())await load();}
  }
  run.onclick=()=>void change(async()=>{
    const r=selected(),[jobId,index]=source.value.split(':'),[width,height]=preset.value.split('×').map(Number);
    const steps=blueprint(r,models,{prompt:brief.value.trim(),review:review.checked,
      seed:seed.value===''?undefined:Number(seed.value),source:jobId?{jobId,index:+index}:undefined,
      width,height,camera:camera.value,frames:+length.value,startFrame:offset.parentElement!.hidden?0:+offset.value,
      foreground:+opacity.value?'leaf':'none',opacity:+opacity.value,master:master.checked,
      autoDepth:depth.checked&&!depth.parentElement!.hidden});
    const file=uploaded.parentElement!.hidden?undefined:uploaded.files?.[0];
    const auxiliary=extras.files();
    if(file||auxiliary.length){
      if(!rights.checked||file&&source.value||(file?.size??0)+auxiliary.reduce((n,f)=>n+f.input.files![0].size,0)>5*1024**2)
        throw new Error(t('Massimo 5 MiB tra tutti gli ingressi locali.','Local inputs must total at most 5 MiB.'));
      const step=steps[0],local=file?[await upload(file,uploaded.accept)]:undefined;
      const {params,auxiliary:inputs}=await extras.read();
      if(!live())return;
      await api.request('POST','/api/media',{...step,background:true,conversationId:conversation,inputs:local,
        ...(jobId&&{inputJobId:jobId,inputIndex:+index}),
        ...(auxiliary.length&&{auxiliary:inputs,params:{...step.params,...params,...(inputs.overlay&&{opacity:+opacity.value})}})});
      library.open=true;uploaded.value='';rights.checked=false;extras.reset(r.id);
      return;
    }
    const contents=JSON.stringify(steps);
    if(!nonce||previous!==contents){nonce=crypto.randomUUID();previous=contents;}
    await api.request('POST',plans,{conversationId:conversation,requestId:nonce,steps});
    nonce='';previous='';
  });
const states:Record<Visible['state'],string>={
    running:t('In corso','Running'),review:t('Da approvare','Review'),failed:t('Interrotta','Stopped'),
    succeeded:t('Completata','Complete'),cancelled:t('Annullata','Cancelled')
  };
  function render(rows:Visible[]){
    const previousOpen=new Set([...cards.querySelectorAll('details[open]')].map(e=>e.getAttribute('data-job')));
    queue.replaceChildren();
    function action(p:Visible,where:HTMLElement,verb:string,name:string){
      const button=add(where,'button',name,'button small '+(verb==='approve'?'primary':'subtle'));
      button.onclick=()=>void change(()=>api.request('POST',plans+'/'+p.id+'/'+verb,{version:p.version}));
    }
    const currentJob=new Set<string>();
    for(const p of rows){
      const terminal=['succeeded','cancelled'].includes(p.state);
      const box=add(queue,'details','','production-plan');
      box.open=!terminal;
      add(box,'summary',[states[p.state],(Math.min(p.position+1,p.steps.length))+'/'+p.steps.length,
        p.steps[0].prompt.slice(0,66)].join(' · '));
      for(const [i,s] of p.steps.entries()){
        const job=jobs.find(j=>j.job_id===s.jobId);
        const row=add(box,'div','','production-line');
        add(row,'span',String(i+1)+'. '+mediaTypeLabel(s.type,english)+' · '+(s.outputs?'✓ '+s.outputs[0].sha256.slice(0,8):
          job?.progress!==undefined?job.progress+'%':'—'));
        if(job&&p.state==='review'&&i===p.position){
          box.append(mediaCard(job,ui,api,{refresh:()=>void load()}));
          currentJob.add(job.job_id);
        }
      }
      if(p.error)add(box,'p',p.error,'media-error');
      const buttons=add(box,'div','','production-line');
      if(p.state==='review')action(p,buttons,'approve',t('Approva e continua','Approve and continue'));
      if(p.state==='failed'&&p.steps[p.position].attempt<8)action(p,buttons,'retry',t('Riprova la fase','Retry step'));
      if(!terminal)action(p,buttons,'cancel',t('Annulla produzione','Cancel production'));
      else action(p,buttons,'remove',t('Rimuovi dalla lista','Dismiss'));
    }
    label.textContent=t('Revisioni della chat','Conversation revisions')+' · '+jobs.length;
    const known=new Map([...cards.children].map(node=>[node.getAttribute('data-job'),node]));
    const retained=[...jobs].sort((a,b)=>Number(!!b.retained)-Number(!!a.retained));
    let before=cards.firstElementChild;
    for(const job of retained){
      const key=job.job_id;
      const revision=JSON.stringify([job.status,job.progress,job.retained]);
      const old=known.get(key);known.delete(key);
      if(old?.getAttribute('data-version')===revision){
        if(old!==before)cards.insertBefore(old,before);
        before=old.nextElementSibling;
        continue;
      }
      const item=ui.el('details');
      if(old===before)before=old.nextElementSibling;
      old?.remove();
      cards.insertBefore(item,before);
      item.dataset.job=key;item.dataset.version=revision;
      item.open=previousOpen.has(key)||(!currentJob.has(key)&&job===jobs[0]&&job.status==='succeeded');
      add(item,'summary',[(job.retained?'★ ':'')+job.model.name,job.params.prompt.slice(0,52),
        job.outputs[0]?.sha256.slice(0,8)??job.status].join(' · '));
      const makeCard=()=>{
        if(item.children.length>1)return;
        item.append(mediaCard(job,ui,api,{refresh:()=>void load(),reuse:j=>{seed.value=String(j.seed);brief.value=j.params.prompt;show();brief.focus();}}));
        if(job.status==='succeeded'){
          const buttons=add(item,'div','','production-line');
          const keep=add(buttons,'button',job.retained?t('Rendi temporanea','Make temporary'):t('Conserva revisione','Keep revision'),'button small subtle');
          keep.onclick=()=>void change(()=>api.request('POST','/api/media/'+key+'/retain',{retain:!job.retained}));
          for(const [index,f] of job.outputs.entries())if(['model/gltf-binary','image/png','video/mp4'].includes(f.mime)){
            const use=add(buttons,'button',t('Usa ','Use ')+f.name,'button small subtle');
            use.onclick=()=>{
              const type=f.mime==='image/png'?'image':f.mime==='video/mp4'?'plate':'glb';
              const recipe=recipes.find(r=>r.id===pick.value&&(r.source===type||type==='image'&&r.source==='plate'))??
                recipes.find(r=>r.source===type)??recipes.find(r=>r.source==='plate'&&type==='image');
              if(!recipe)return;
              pick.value=recipe.id;configure();source.value=key+':'+index;show();brief.focus();
            };
          }
        }
        if(!activeMedia(job)&&!job.retained){
          const remove=add(item,'button',t('Elimina i file della revisione','Delete revision files'),'button small subtle');
          remove.onclick=()=>{
            remove.textContent=t('Conferma eliminazione','Confirm deletion');
            remove.onclick=()=>void change(()=>api.request('DELETE','/api/media/'+key));
          };
        }
      };
      item.ontoggle=()=>{if(item.open)makeCard();};
      if(item.open)makeCard();
    }
    for(const old of known.values())old.remove();
  }
  async function load(){
    if(!live())return;
    const tick=++serial;
    const win=root.ownerDocument.defaultView!;
    win.clearTimeout(timer);
    try{
      const query='?conversationId='+encodeURIComponent(conversation);
      const [rows,snapshot]=await Promise.all([api.request<Visible[]>('GET',plans+query),
        api.request<{jobs:MediaJob[]}>('GET','/api/media'+query)]);
      if(!live()||serial!==tick)return;
      const finished=jobs.some(activeMedia)&&!snapshot.jobs.some(activeMedia);
      jobs=snapshot.jobs;
      sources();render(rows);
      if(finished||rows[0]?.state==='succeeded'&&rows[0].id!==library.dataset.last){
        library.dataset.last=rows[0]?.id??'';
        library.open=true;
      }
      if(jobs.some(activeMedia)||rows.some(p=>p.state==='running'))timer=win.setTimeout(load,1500);
    }catch(e){if(serial===tick)message(e);}
    finally{if(live()&&serial===tick)show();}
  }
  grid.oninput=show;grid.addEventListener('change',show);pick.onchange=configure;
  uploaded.onchange=()=>{source.value='';rights.checked=false;show();};
  source.onchange=()=>{uploaded.value='';rights.checked=false;show();};
  history.onclick=()=>void load();
  configure();void load();
}
