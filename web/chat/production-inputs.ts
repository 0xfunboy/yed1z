import type {ViewControls} from '../ui/controls.ts';

const fields=[
  ['character','.glb','Personaggio','Character'],
  ['material','.png','Materiale PBR','PBR material'],
  ['motion','.npz,.glb','Movimento Kimodo o GLB','Kimodo or GLB motion'],
  ['overlay','.png','Primo piano','Foreground'],
  ['mask','.png,.mp4','Maschera','Mask'],
  ['depth','.png,.mp4','Profondità','Depth']
] as const;
export async function upload(file:File,accept:string){
  const ext=file.name.split('.').at(-1)!.toLowerCase();
  if(!accept.split(',').includes('.'+ext)||!file.size||file.size>5242880)throw new Error('Unsupported file or size');
  const data=await new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();reader.onerror=()=>reject(reader.error);reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.readAsDataURL(file);
  });
  return {name:'input.'+ext,base64:data};
}
export function localInputs(grid:HTMLElement,ui:ViewControls,en:boolean){
  const {el}=ui;
  const panel=el('details','production-wide');
  const group=el('div','production-grid');
  panel.append(el('summary','',en?'Additional inputs':'Ingressi aggiuntivi'),group);
  grid.append(panel);
  const items=fields.map(([role,accept,it,eng])=>{
    const row=el('label'),input=el('input');
    input.type='file';input.accept=accept;
    row.append(el('span','',(en?eng:it)+' · '+accept),input);group.append(row);
    return {role,input,row};
  });
  const control=(name:string,type:string)=>{
    const l=el('label',type==='checkbox'?'production-toggle':'');
    const input=el('input');input.type=type;
    l.append(el('span','',name),input);group.append(l);
    return input;
  };
  const mask=control(en?'Isolate foreground with U²-Net':'Scontorna con U²-Net','checkbox');
  const key=control(en?'Remove a colour':'Rimuovi un colore','checkbox');
  const rgb=control(en?'Colour key':'Colore da rimuovere','color');rgb.value='#00ff00';
  const track=control(en?'Track point in a fixed video':'Segui un punto su video fisso','checkbox');
  const x=control('X · px','number'),y=control('Y · px','number');
  x.value='256';y.value='160';
  const files=()=>items.filter(item=>!item.row.hidden&&item.input.files?.[0]&&!panel.hidden);
  const supplied=(role:string)=>files().some(item=>item.role===role);
  const visible=(input:HTMLInputElement,value:boolean)=>{input.parentElement!.hidden=!value;};
  return {
    files,supplied,
    reset(id:string){
      panel.hidden=!['asset','character','unreal-art','fx','shot'].includes(id);panel.open=false;
      for(const {input,row,role} of items){
        input.value='';
        row.hidden=role==='character'?id!=='unreal-art':role==='material'?!['asset','character','unreal-art'].includes(id):
          role==='motion'?!['character','unreal-art'].includes(id):!['fx','shot'].includes(id);
      }
      key.checked=mask.checked=track.checked=false;
    },
    show(automatic:boolean,fixed:boolean){
      const layer=supplied('overlay');
      visible(mask,layer&&automatic&&!supplied('mask'));visible(key,layer);visible(rgb,layer&&key.checked);
      visible(track,layer&&fixed);visible(x,layer&&fixed&&track.checked);visible(y,layer&&fixed&&track.checked);
    },
    async read(){
      const auxiliary:Record<string,{name:string;base64:string}>={};
      for(const {role,input} of files())auxiliary[role]=await upload(input.files![0],input.accept);
      const params=auxiliary.overlay?{foreground:'none',...(key.checked&&{key:{rgb:rgb.value}}),
        ...(mask.checked&&!mask.parentElement!.hidden&&{mask:'auto'}),
        ...(track.checked&&!track.parentElement!.hidden&&{track:{x:Number(x.value),y:Number(y.value)}})}:{};
      return {params,auxiliary};
    }
  };
}
