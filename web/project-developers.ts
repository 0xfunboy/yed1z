import type { ProjectDeveloper, ProjectDevelopers } from '../src/contracts.ts';
import type { ClientApi } from './api.ts';

export function teamRequestId(win:Window): string {
  return Array.from(win.crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
}

export function peopleControls(doc: Document, english: boolean) {
  const say = (it: string, en: string) => english ? en : it;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => {
    const node = doc.createElement(tag); node.className = className; node.textContent = text; return node;
  };
  const button = (text: string, action: () => void | Promise<void>, style = 'button small subtle') => {
    const b = el('button',style,text); b.type = 'button';
    b.addEventListener('click',() => { void action(); }); return b;
  };
  return {say,el,button};
}

function peoplePicker(doc: Document, english: boolean, candidates: ProjectDeveloper[], changed: (ids:string[])=>void) {
  const {el,say,button} = peopleControls(doc,english), selected = new Set<string>();
  const root = el('fieldset','project-people-picker'), list = el('div','project-people-list');
  root.append(el('legend','',say('Developer disponibili','Available developers')));
  const search = el('input','input'); search.type='search'; search.placeholder=say('Cerca per nome','Search by name'); search.setAttribute('aria-label',search.placeholder);
  const count = el('span','fine-print'); count.setAttribute('aria-live','polite');
  const update = () => { count.textContent=say('Selezionati','Selected')+' · '+selected.size+' / '+candidates.length; changed([...selected]); };
  const draw = () => {
    list.replaceChildren();
    for(const person of candidates.filter(person=>person.name.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase()))) {
      const line=el('label','project-person-option'), check=el('input'); check.type='checkbox'; check.checked=selected.has(person.id);
      check.addEventListener('change',()=>{if(check.checked) selected.add(person.id); else selected.delete(person.id);update();});
      line.append(check,el('span','',person.name));list.append(line);
    }
    if(!list.childElementCount) list.append(el('p','fine-print',candidates.length ? say('Nessun risultato.','No results.') : say('Tutti i developer disponibili fanno già parte del progetto.','All available developers are already on the project.')));
  };
  const all=button(say('Seleziona tutti','Select all'),()=>{for (const person of candidates) selected.add(person.id);draw();update();},'text-button');
  const clear=button(say('Deseleziona tutti','Clear selection'),()=>{selected.clear();draw();update();},'text-button');
  const actions=el('div','row');actions.append(all,clear,count);
  if(candidates.length) root.append(search,actions);
  root.append(list); search.addEventListener('input',draw);draw();update();
  return root;
}

export function creationDevelopers(doc:Document,api:ClientApi,english:boolean) {
  const {el,say,button}=peopleControls(doc,english);
  const root=el('details','advanced'), body=el('div'),summary=el('summary','',say('Aggiungi developer','Add developer'));
  root.append(summary,body); let ids:string[]=[],loading=false,loaded=false;
  async function load() {
    if(loading||loaded||!root.open)return; loading=true;
    body.textContent=say('Caricamento…','Loading…');
    try {
      const {candidates}=await api.request<{candidates:ProjectDeveloper[]}>('GET','/api/projects/developer-candidates');
      if(!root.isConnected)return;
      loaded=true; body.replaceChildren(peoplePicker(doc,english,candidates,values=>{ids=values;}));
    } catch { body.replaceChildren(button(say('Riprova il caricamento','Retry loading'),load)); }
    finally {loading=false;}
  }
  root.addEventListener('toggle',()=>{void load();});
  return {root, ids:()=>ids};
}

export function editProjectDevelopers(container:HTMLElement,api:ClientApi,id:string,english:boolean,onChange:()=>Promise<void>,share?:()=>void) {
  const doc=container.ownerDocument,{el,say,button}=peopleControls(doc,english);
  const url='/api/projects/'+encodeURIComponent(id)+'/developers';
  const error=el('p','form-error');error.setAttribute('role','alert');error.hidden=true;
  const state=el('div'),notice=el('p','fine-print');notice.setAttribute('role','status');
  container.append(state,error,notice);
  let pending=false, sequence=0;
  async function get() {
    const request=++sequence;
    try {const team=await api.request<ProjectDevelopers>('GET',url);if(container.isConnected&&request===sequence) draw(team);}
    catch(e){if(!container.isConnected||request!==sequence)return;state.replaceChildren(button(say('Riprova','Retry'),get));error.hidden=false;error.textContent=(e as Error).message;}
  }
  async function change(patch:Record<string,unknown>,result:string) {
    if(pending)return;pending=true;const request=++sequence;error.hidden=true;
    for(const item of state.querySelectorAll<HTMLInputElement|HTMLButtonElement>('button,input'))item.disabled=true;
    try{
      const team=await api.request<ProjectDevelopers>('PATCH',url,patch);await onChange();
      if(container.isConnected && request===sequence){draw(team);notice.textContent=result;state.querySelector<HTMLHeadingElement>('h3')?.focus();}
    }catch(e){if(!container.isConnected)return;await get();error.hidden=false;error.textContent=(e as Error).message;}
    finally{pending=false;}
  }
  function draw(team:ProjectDevelopers){
    error.hidden=true;state.replaceChildren(); const title=el('h3','',say('Team del progetto','Project team'));title.tabIndex=-1;state.append(title);
    state.append(el('p','fine-print',say('Chi accede vede il Journey, le discussioni e i passaggi pubblicati. Scegli tu quali messaggi personali pubblicare.','People with access can see the Journey, discussions and published handoffs. You choose which personal messages to publish.')));
    const roster=el('ul','project-roster');
    for(const person of [team.owner,...team.members]){
      const row=el('li'),identity=el('div','grow');
      const inherited=team.inheritedMemberIds?.includes(person.id);
      identity.append(el('strong','',person.name),el('small','fine-print',person.id===team.owner.id?say('Proprietario','Owner') : inherited?say('Accesso dal team','Team access') : person.role==='viewer'?say('Osservatore','Viewer'):'Developer'));
      row.append(identity);
      if(team.canManage && person.id!==team.owner.id && !inherited){
        const remove=button(say('Rimuovi','Remove'),()=>{
          const controls=el('div','row');
          controls.append(button(say('Conferma rimozione','Confirm removal'),()=>change({remove:[person.id]},say('Accesso rimosso.','Access removed.')),'button small danger'),
            button(say('Annulla','Cancel'),()=>{controls.replaceWith(remove);remove.focus();}));
          remove.replaceWith(controls);controls.querySelector('button')?.focus();
        });remove.setAttribute('aria-label',say('Rimuovi ','Remove ')+person.name);row.append(remove);
      }roster.append(row);
    }
    state.append(roster);
    if(team.canManage){
      let selected:string[]=[];
      const add=button(say('Aggiungi al progetto','Add to project'),()=>change({add:selected},say('Accesso al progetto aggiornato.','Project access updated.')),'button primary');
      state.append(peoplePicker(doc,english,team.candidates,ids=>{selected=ids;add.disabled=!ids.length;}),add);
    }
    if(share)state.append(button(say('Condividi il contesto della chat corrente','Share the current chat context'),share,'text-button'));
  }
  state.textContent=say('Caricamento del team…','Loading team…');void get();
}
