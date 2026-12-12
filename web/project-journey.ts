import { shortConversationTitle } from '../src/shared/conversation-title.ts';
import type { Conversation, Project, ProjectJourneyDetail, ProjectJourneyNote, ProjectJourneyPage, ProjectJourneyThread } from '../src/contracts.ts';
import type { ClientApi } from './api.ts';
import { peopleControls, teamRequestId } from './project-developers.ts';

interface Actions {
  thread(id:string):void;
  myChat(id:string):void;
  myRun(id:string):Promise<void>;
  continued(conversation:Conversation):Promise<void>;
  people?():void;
  serverLabel?:string;
  singleThread?:boolean;
  copyLink(id:string):void;
  publish(thread:ProjectJourneyThread):void;
  ownerId:string;
  viewer:boolean;
  canManage:boolean;
  labels:Record<string,string>;
  date(value:string):string;
}
type Selected={id:string;focusDetail:boolean;detail?:ProjectJourneyDetail;notes?:ProjectJourneyPage<ProjectJourneyNote>};

export class ProjectJourney {
  readonly root:HTMLElement;
  private readonly ui:ReturnType<typeof peopleControls>;
  private readonly api:ClientApi;
  private readonly base:string;
  private readonly actions:Actions;
  private readonly index:HTMLElement;
  private readonly detail:HTMLElement;
  private readonly threads:HTMLElement;
  private readonly input:HTMLInputElement;
  private readonly more:HTMLButtonElement;
  private readonly status:HTMLElement;
  private rows:ProjectJourneyThread[]=[];
  private next:string|null=null;
  private selected?:Selected;
  private indexGeneration=0;
  private detailGeneration=0;
  private noteDraft='';
  private draftId='';
  private active=true;
  private showingRun='';
  private updatingNote=false;

  constructor(doc:Document,api:ClientApi,project:Project,english:boolean,actions:Actions){
    this.ui=peopleControls(doc,english);this.api=api;this.actions=actions;
    this.base='/api/projects/'+encodeURIComponent(project.id)+'/journey';
    const {el,say,button}=this.ui;
    this.root=el('section','project-journey');
    const head=el('header','project-journey-header'),copy=el('div','grow');
    copy.append(el('h2','',actions.serverLabel ? say('Percorso di lavoro','Work history') : say('Percorso del progetto','Project journey')),
      el('p','fine-print',actions.serverLabel ?? project.name));
    head.append(copy);
    if (actions.people) head.append(button(actions.canManage?say('Aggiungi developer','Add developer'):say('Team del progetto','Project team'),actions.people));
    const layout=el('div','project-journey-layout');
    this.index=el('section','project-journey-index');this.index.setAttribute('aria-labelledby','project-journey-conversations');
    const conversations=el('h3','',say('Conversazioni','Conversations'));conversations.id='project-journey-conversations';
    this.input=el('input','input');this.input.type='search';this.input.placeholder=say('Cerca per titolo o autore','Search by title or author');this.input.setAttribute('aria-label',this.input.placeholder);
    this.input.addEventListener('input',()=>this.drawIndex());
    this.threads=el('div','project-thread-list');this.status=el('p','fine-print');this.status.setAttribute('role','status');
    this.more=button(say('Carica altri thread','Load more threads'),()=>this.loadIndex(true));this.more.hidden=true;
    this.index.append(conversations,this.input,this.threads,this.status,this.more);
    this.detail=el('section','project-journey-detail');
    if (!actions.singleThread) layout.append(this.index);
    if (!actions.singleThread || actions.people) this.root.append(head);
    layout.append(this.detail);this.root.append(layout);this.drawEmpty();
  }
  private get doc(){return this.root.ownerDocument;}
  dispose(){this.active=false;this.indexGeneration++;this.detailGeneration++;this.root.remove();this.rows=[];this.selected=undefined;this.noteDraft='';this.draftId='';}
  refresh(){if(!this.actions.singleThread)void this.loadIndex(false);if(this.selected)void this.loadDetail();}
  private drawEmpty(){
    const {el,say}=this.ui;
    if (this.actions.singleThread) {
      this.detail.replaceChildren(el('p','fine-print',say('Caricamento…','Loading…')));
      return;
    }
    this.detail.replaceChildren(el('h3','',say('Discussioni e attività','Discussions and activity')),el('p','fine-print',say('Apri un thread per leggere i passaggi pubblicati, discutere con i developer o seguire le attività.','Open a thread to read published handoffs, discuss with developers or follow the work.')));
  }
  private async loadIndex(append:boolean){
    if(!this.active||append&&!this.next)return;
    const gen=++this.indexGeneration,{el,say,button}=this.ui, cursor=append?this.next:null;
    this.more.disabled=true;
    if(!this.rows.length)this.status.textContent=say('Caricamento…','Loading…');
    try{
      const page=await this.api.request<ProjectJourneyPage<ProjectJourneyThread>>('GET',this.base+'?limit=30'+(cursor?'&cursor='+encodeURIComponent(cursor):''));
      if(!this.active||gen!==this.indexGeneration)return;
      this.rows=append?[...new Map([...this.rows,...page.items].map(row=>[row.id,row])).values()]:page.items;
      this.next=page.nextCursor;this.more.hidden=!this.next;this.drawIndex();
    }catch(e){
      if(!this.active||gen!==this.indexGeneration)return;
      this.rows=[];this.threads.replaceChildren();this.more.hidden=true;this.status.replaceChildren(el('span','',(e as Error).message),button(say('Riprova','Retry'),()=>this.loadIndex(false)));
    } finally {if(this.active&&gen===this.indexGeneration)this.more.disabled=false;}
  }
  private drawIndex(){
    const {el,say,button}=this.ui, q=this.input.value.trim().toLocaleLowerCase();
    const visible=this.rows.filter(row=>[row.title,row.ownerName,row.sharedTitle].some(value=>value?.toLocaleLowerCase().includes(q)));
    this.threads.replaceChildren();
    for(const row of visible){
      const choose=button('',()=>this.actions.thread(row.id),'project-thread-choice');
      choose.dataset.projectThread=row.id;
      const name=row.personal ? shortConversationTitle(row.title) : row.sharedTitle || say('Conversazione condivisa','Shared conversation');
      if(this.selected?.id===row.id)choose.setAttribute('aria-current','true');
      const facts=[row.ownerName,this.actions.date(row.updatedAt)];
      if(row.runCount) facts.push(String(row.runCount)+' '+say('attività','runs'));
      choose.append(el('strong','',name),el('small','',facts.join(' · ')));
      this.threads.append(choose);
    }
    this.status.textContent=visible.length?'':q?say('Nessun risultato tra i thread caricati.','No results among loaded threads.'):say('Non ci sono ancora conversazioni.','No conversations yet.');
  }
  select(id:string){
    if(this.selected?.id===id)return;
    const focusDetail=!!this.doc.activeElement?.closest('[data-project-thread]') && this.index.contains(this.doc.activeElement);
    this.selected=id?{id,focusDetail}:undefined;this.noteDraft='';this.draftId='';this.showingRun='';this.updatingNote=false;this.detailGeneration++;
    this.drawIndex();
    if(!id){this.drawEmpty();return;}
    this.detail.textContent=this.ui.say('Caricamento del thread…','Loading thread…');void this.loadDetail();
  }
  private get threadUrl(){return this.base+'/'+encodeURIComponent(this.selected!.id);}
  private async loadDetail(more?:'notes'|'runs'){
    const selected=this.selected;if(!selected||!this.active)return;
    const gen=++this.detailGeneration,base=this.threadUrl,{el,say,button}=this.ui;
    const suffix=(cursor:string|null|undefined)=>'?limit=30'+(cursor?'&cursor='+encodeURIComponent(cursor):'');
    try{
      const [detail,notes]=await Promise.all([
        more==='notes'?selected.detail!:this.api.request<ProjectJourneyDetail>('GET',base+suffix(more==='runs'?selected.detail?.nextCursor:null)),
        more==='runs'?selected.notes!:this.api.request<ProjectJourneyPage<ProjectJourneyNote>>('GET',base+'/notes'+suffix(more==='notes'?selected.notes?.nextCursor:null))
      ]);
      if(!this.active||this.selected!==selected||gen!==this.detailGeneration)return;
      if(detail.thread.id!==selected.id)throw new Error(say('Thread non disponibile.','Thread unavailable.'));
      const combined=<T extends {id:string}>(a:T[],b:T[])=>[...new Map([...a,...b].map(row=>[row.id,row])).values()];
      const firstVisit=!selected.detail;
      selected.detail=more==='runs'&&selected.detail?{...detail,items:combined(selected.detail.items,detail.items)}:detail;
      selected.notes=more==='notes'&&selected.notes?{...notes,items:combined(selected.notes.items,notes.items)}:notes;
      // Preserve the active note editor across updates and keep all rendered shared texts current.
      const editor=this.detail.querySelector('textarea'),focused=!!editor&&this.doc.activeElement===editor;
      const start=editor?.selectionStart,end=editor?.selectionEnd;
      this.drawDetail(selected);
      if(firstVisit && selected.focusDetail){
        const heading=this.detail.querySelector('h3');
        heading?.focus({preventScroll:true});
        if((this.root.clientWidth || this.doc.defaultView!.innerWidth)<720)heading?.scrollIntoView?.({block:'start'});
      }
      if(focused){const next=this.detail.querySelector('textarea');next?.focus({preventScroll:true});if(start!==undefined&&end!==undefined)next?.setSelectionRange(start,end);}
    }catch(e){
      if(!this.active||this.selected!==selected||gen!==this.detailGeneration)return;
      selected.detail=undefined;selected.notes=undefined;
      this.detail.replaceChildren(el('p','form-error',(e as Error).message),button(say('Riprova','Retry'),()=>this.loadDetail()));
    }
  }
  private drawDetail(selected:Selected){
    const {el,say,button}=this.ui;
    const data=selected.detail,notes=selected.notes;if(!data||!notes)return;
    const thread=data.thread, mine=thread.ownerId===this.actions.ownerId;
    const threadTitle=mine?shortConversationTitle(thread.title):thread.sharedTitle || say('Conversazione condivisa','Shared conversation');
    const head=el('header','project-thread-head'),title=el('h3','',threadTitle);
    title.tabIndex=-1;head.append(title,el('span','fine-print',thread.ownerName+' · '+this.actions.date(thread.createdAt)));
    const error=el('p','form-error');error.setAttribute('role','alert');error.hidden=true;
    const action=async(b:HTMLButtonElement,f:()=>Promise<void>)=>{if(b.disabled)return;b.disabled=true;error.hidden=true;try{await f();}catch(e){if(this.active&&this.selected===selected){error.hidden=false;error.textContent=(e as Error).message;}}finally{b.disabled=false;}};
    const controls=el('div','project-thread-actions');
    controls.setAttribute('role','group');
    controls.setAttribute('aria-label',say('Azioni della discussione','Discussion actions'));
    head.append(controls);
    if(mine)controls.append(button(say('Apri la mia chat','Open my chat'),()=>this.actions.myChat(thread.id),'button small primary'));
    if(!this.actions.viewer){
      const continuation=mine?say('Usa discussione con l’orchestratore','Use discussion with orchestrator'):say('Continua nella mia chat','Continue in my chat');
      const c=button(continuation,()=>action(c,async()=>{
        const {conversation}=await this.api.request<{conversation:Conversation}>('POST',this.threadUrl+'/continue',{});
        if(this.active&&this.selected===selected)await this.actions.continued(conversation);
      }),mine?'button small subtle':'button small primary');controls.append(c);
    }
    controls.append(button(say('Collegamento al thread','Thread link'),()=>this.actions.copyLink(thread.id)));
    if(mine&&!this.actions.viewer)controls.append(button(say('Modifica passaggio condiviso','Edit shared handoff'),()=>this.actions.publish(thread)));
    if(thread.sourceThreadId)controls.append(button(say('Apri discussione di origine','Open source discussion'),()=>this.actions.thread(thread.sourceThreadId!)));
    const handoff=el('section','project-handoff');
    if(thread.handoff)handoff.append(el('h4','',say('Passaggio condiviso','Shared handoff')),el('p','shared-text',thread.handoff));
    const discussion=el('section','project-discussion');discussion.append(el('h4','',say('Discussione del team','Team discussion')));
    if(notes.nextCursor)discussion.append(button(say('Carica note precedenti','Load earlier notes'),()=>this.loadDetail('notes')));
    const list=el('ol','project-notes');
    for(const note of [...notes.items].sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id))){
      const row=el('li'),who=el('div','row spread'),stamp=el('time','fine-print',this.actions.date(note.createdAt));stamp.dateTime=note.createdAt;
      who.append(el('strong','',note.authorName),stamp);row.append(who,el('p','shared-text',note.text));
      if(!this.actions.viewer&&(note.authorId===this.actions.ownerId||this.actions.canManage)){
        const noteActions=el('div','project-note-actions');
        const withdraw=button(say('Ritira nota','Withdraw note'),()=>{
          const yes=button(say('Conferma ritiro','Confirm withdrawal'),()=>action(yes,async()=>{await this.api.request('DELETE',this.threadUrl+'/notes/'+encodeURIComponent(note.id));if(this.active&&this.selected===selected)await this.loadDetail();}),'button small danger');
          const cancel=button(say('Annulla','Cancel'),()=>{noteActions.replaceChildren(withdraw);withdraw.focus();});
          noteActions.replaceChildren(cancel,yes);cancel.focus();
        });
        noteActions.append(withdraw);row.append(noteActions);
      }
      list.append(row);
    }
    if(!notes.items.length)discussion.append(el('p','fine-print',say('Ancora nessuna nota condivisa.','No shared notes yet.')));
    discussion.append(list);
    if(!this.actions.viewer){
      const form=el('form','project-note-editor'),label=el('label','',say('Nota visibile al team','Note visible to the team')),input=el('textarea','input');
      input.maxLength=8000;input.readOnly=this.updatingNote;input.required=true;input.rows=2;input.value=this.noteDraft;label.append(input);
      const submit=el('button','button small primary',say('Pubblica nota','Post note'));submit.type='submit';submit.disabled=!this.noteDraft.trim()||this.updatingNote;
      input.addEventListener('input',()=>{if(input.value!==this.noteDraft)this.draftId='';this.noteDraft=input.value;submit.disabled=!input.value.trim()||this.updatingNote;});
      form.addEventListener('submit',e=>{e.preventDefault();void action(submit,async()=>{
        if(this.updatingNote)return;this.updatingNote=true;input.readOnly=true;
        const text=input.value.trim();this.draftId||=teamRequestId(this.doc.defaultView!);
        try{await this.api.request('POST',this.threadUrl+'/notes',{text,clientId:this.draftId});if(this.active&&this.selected===selected){this.noteDraft='';this.draftId='';}}
        finally{if(this.selected===selected)this.updatingNote=false;input.readOnly=false;}
        if(this.active&&this.selected===selected)await this.loadDetail();
      });});
      form.append(label,submit);discussion.append(form);
    }
    const activity=el('section','project-run-list'), rows=el('div','project-run-rows');
    activity.append(el('h4','',say('Attività della conversazione','Conversation activity')),rows);
    const activityScroll=this.detail.querySelector<HTMLElement>('.project-run-rows')?.scrollTop ?? 0;
    for(const run of data.items){const row=el('article','project-run-summary');
      const b=button('',()=>{
        if(mine)return this.actions.myRun(run.id);
        this.showingRun=this.showingRun===run.id?'':run.id;this.drawDetail(selected);
        [...this.detail.querySelectorAll<HTMLButtonElement>('[data-project-run]')]
          .find(button=>button.dataset.projectRun===run.id)?.focus({preventScroll:true});
      },'project-run-choice');
      b.dataset.projectRun=run.id;
      if(!mine)b.setAttribute('aria-expanded',String(this.showingRun===run.id));
      const label=run.mode==='mission'?say('Missione','Mission'):'Chat';
      const timestamp=el('time','fine-print',this.actions.date(run.createdAt));timestamp.dateTime=run.createdAt;
      b.append(el('strong','',label),el('span','pill',this.actions.labels[run.status]??run.status),timestamp);
      row.append(b);
      if(!mine&&this.showingRun===run.id){const facts=el('div','project-run-facts');
        facts.append(el('p','',say('Verifica','Verification')+' · '+(run.verificationPassed?say('Superata','Passed'):say('Senza verifica superata','No passed verification'))),
          el('p','',say('File consegnati','Delivered files')+' · '+run.deliveredFiles));
        for(const task of run.tasks)facts.append(el('p','', (this.actions.labels[task.role]??task.role)+' · '+(this.actions.labels[task.status]??task.status)));
        row.append(facts);
      }rows.append(row);
    }
    if(!data.items.length)activity.append(el('p','fine-print',say('Nessuna attività registrata.','No recorded activity.')));
    if(data.nextCursor)activity.append(button(say('Carica altre attività','Load more activity'),()=>this.loadDetail('runs')));
    const content=el('div','project-thread-content'), messages=el('div','project-thread-discussion');
    if(thread.handoff)messages.append(handoff);
    messages.append(discussion);content.append(messages,activity);
    this.detail.replaceChildren(head,error,content);
    rows.scrollTop=activityScroll;
  }
}
