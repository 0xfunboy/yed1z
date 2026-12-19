import type { Artifact, Conversation, Run } from '../../src/contracts.ts';
import type { ViewControls } from '../ui/controls.ts';
import { attachmentButton } from './attachment-preview.ts';

type Scope = { ownerId:string; projectId:string; thread:string; workspace?:string; revision:number };
type Controls = ViewControls & { openAttachment(file:Artifact):void };

/** A local echo is separate from the authoritative transcript. It never has
 * a message ID and cannot be shared, edited, used as context or submitted again. */
export class OutgoingTurn {
  readonly scope: Scope;
  readonly text: string;
  readonly files: Artifact[];
  readonly previouslyVisible: Set<string>;
  readonly request: HTMLElement;
  private readonly status: HTMLElement;
  private readonly english: boolean;
  private readonly ui: Controls;
  private answer?: HTMLElement;
  private body?: HTMLElement;
  run?: Run;
  nextDraftStarted = false;
  delivered = false;
  failed = false;

  constructor(scope:Scope, chat:Conversation | undefined, text:string, files:Artifact[], author:string, ui:Controls) {
    this.scope=scope;
    this.text=text;
    this.files=files;
    this.previouslyVisible=new Set(chat?.messages.map(message=>message.id));
    this.ui=ui;
    this.english=ui.document.documentElement.lang==='en';
    this.status=ui.el('span','message-role',this.english?'Sending…':'Invio in corso…');
    this.status.setAttribute('role','status');
    this.request=this.bubble('user',author,this.status);
    this.request.append(ui.el('div','message-body message-content message-section',text));
    if (files.length) {
      const row=ui.el('div','message-attachments message-section');
      for (const file of files) row.append(attachmentButton(file,ui,ui.openAttachment));
      this.request.append(row);
    }
  }

  private bubble(role:'user'|'assistant', label:string, status?:HTMLElement) {
    const ui=this.ui, article=ui.el('article','message '+role);
    article.dataset.outgoing=role;
    const head=ui.el('header','message-header');
    const meta=ui.el('div','message-meta');
    const avatar=ui.el('span','message-avatar');
    avatar.append(role==='user' ? ui.icon('person') : ui.el('span','product-logo'));
    avatar.setAttribute('aria-hidden','true');
    const name=ui.el('div','message-identity record-fields');
    name.append(ui.el('strong','message-author',label));
    if (status) name.append(status);
    const time=new Date().toISOString();
    const stamp=ui.el('time','timestamp',ui.time(time));
    stamp.dateTime=time;
    meta.append(avatar,name,stamp);
    head.append(meta);
    article.append(head);
    return article;
  }

  matches(scope:Scope) {
    return this.scope.ownerId===scope.ownerId && this.scope.projectId===scope.projectId &&
      this.scope.thread===scope.thread && this.scope.workspace===scope.workspace && this.scope.revision===scope.revision;
  }

  saved(chat?:Conversation) {
    return chat?.messages.some(m=>m.role==='user' && (this.run ? (m.runId===this.run.id || m.id===this.run.sourceMessageId) :
      !this.previouslyVisible.has(m.id) && m.text.trim()===this.text.trim() &&
        (m.attachmentIds ?? []).join('/')===this.files.map(file=>file.id).join('/')));
  }

  accept(run: Run | undefined, queued:boolean) {
    this.delivered=true;
    if (run?.id && run.ownerId===this.scope.ownerId && run.projectId===this.scope.projectId &&
        run.conversationId===this.scope.thread) this.run=run;
    this.status.textContent=queued ? (this.english?'Queued':'In coda') : (this.english?'Sent':'Inviato');
  }

  recover(action:()=>void) {
    this.failed=true;
    this.status.textContent=this.english?'Delivery unconfirmed':'Invio non confermato';
    this.request.append(this.ui.button(this.english?'Recover draft':'Recupera bozza',action,{className:'button small subtle'}));
  }

  elements(chat:Conversation | undefined, preview?:string): HTMLElement[] {
    const elements=this.saved(chat) ? [] : [this.request];
    const run=this.run;
    if (run?.mode!=='chat' || !run.sourceMessageId || chat?.messages.some(m=>m.role==='assistant' && m.runId===run.id)) return elements;
    const text=preview || (run.status==='succeeded' && run.intent==='service' ? run.summary : undefined);
    if (!text && ['failed','interrupted','cancelled','succeeded'].includes(run.status)) return elements;
    if (!this.answer) {
      this.answer=this.bubble('assistant','YED1Z');
      this.body=this.ui.el('div','message-body message-content message-section');
      this.answer.append(this.body);
    }
    const value=text || (this.english?'Waiting for a reply…':'In attesa della risposta…');
    if (this.body!.textContent!==value) this.body!.textContent=value;
    this.answer.classList.toggle('pending',!text);
    elements.push(this.answer);
    return elements;
  }
}
