type GitProgress = {done:Promise<void>; finished:boolean; lastProgress:number};

/** Let an active Git scan finish under the spinner, including empty pages.
 * Slow or offline panes may continue in the background. Only the current
 * selection may dismiss the indicator. */
export class ServerPreparation {
  readonly indicator: HTMLElement;
  private readonly surface: HTMLElement;
  private readonly label: HTMLElement;
  private readonly boot?: HTMLElement;
  private active?: { key:string; server:string; ready:Promise<void>; end:()=>void };
  constructor(surface:HTMLElement, privateBoot?:HTMLElement) {
    this.boot=privateBoot;
    this.surface=surface;
    const doc=surface.ownerDocument;
    this.indicator=doc.createElement('div');
    this.indicator.id='workbench-loading';
    this.indicator.className='boot workbench-loading';
    this.indicator.setAttribute('role','status');
    this.indicator.setAttribute('aria-atomic','true');
    this.label=doc.createElement('span');
    this.indicator.append(this.label);
    this.indicator.hidden=true;
  }

  get ready() { return this.active?.ready; }

  reset() {
    this.active?.end();
    this.active=undefined;
    this.indicator.hidden=true;
    this.label.textContent='';
  }

  start(server:string, key:string, label:string, startup:boolean, load:()=>{work:Promise<unknown>[];git?:GitProgress}) {
    if (this.active?.key===key) return;
    const show=!startup && (this.active?.server!==server || !this.indicator.hidden);
    this.reset();
    this.label.textContent=label;
    this.indicator.hidden=!show;
    // Keep layout measurable for the incoming panes, but block interaction
    // with the previous server. The initial boot screen owns its own lock.
    if (show) this.surface.inert=true;
    let resolve!: () => void;
    const promise=new Promise<void>(done=>{ resolve=done; });
    const enter=this.surface.ownerDocument.createElement('button');
    enter.type='button';
    enter.className='button server-enter';
    const end=()=>{
      clearTimeout(timer); clearTimeout(offer); clearTimeout(slow);
      enter.remove();
      if (this.active?.ready===promise && !this.indicator.hidden) {
        this.indicator.hidden=true;
        if (!this.surface.hidden) this.surface.inert=false;
      }
      resolve();
    };
    let git:GitProgress|undefined;
    // The target has already passed authentication and selection. Leave the
    // scan alive even if the user dismisses this overlay or pages keep arriving.
    const timer=setTimeout(end,30_000);
    const offer=setTimeout(()=>{
      if (!git || git.finished || this.active?.ready!==promise) return;
      const holder=startup ? this.boot : show ? this.label : undefined;
      if(!holder || holder.hidden) return;
      enter.textContent=holder.ownerDocument.documentElement.lang==='en' ? 'Enter while Git continues' : 'Entra mentre Git continua';
      enter.onclick=end;
      holder.append(enter);
      void git.done.then(()=>enter.remove(),()=>enter.remove());
    },3000);
    const slow=setTimeout(()=>{
      if (git && !git.finished) void git.done.then(end,end);
      else end();
    },6000);
    this.active={server,key,ready:promise,end};
    // Navigation can synchronously resolve a server, chat and folder in one
    // stack. Start work for the final authorized destination only.
    void Promise.resolve().then(()=>{
      if (this.active?.ready!==promise) return;
      const tasks=load();
      git=tasks.git;
      return Promise.allSettled(tasks.work);
    }).then(end,end);
    if (show) void promise.then(()=>{
      if (this.active?.ready!==promise || this.surface.hidden || this.surface.inert) return;
      const doc=this.surface.ownerDocument;
      if (doc.activeElement!==doc.body || doc.querySelector('dialog[open]')) return;
      const title=this.surface.querySelector<HTMLElement>('#native-start-title');
      (title?.getClientRects().length ? title : this.surface.querySelector<HTMLElement>('#page-title'))?.focus({preventScroll:true});
    });
  }
}
