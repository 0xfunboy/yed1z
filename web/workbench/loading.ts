/** A slow or offline pane can keep loading after the rest of the server
 * becomes usable. Only the current selection may dismiss the indicator. */
export class ServerPreparation {
  readonly indicator: HTMLElement;
  private active?: { key:string; server:string; ready:Promise<void>; end:()=>void };
  constructor(doc:Document) {
    this.indicator=doc.createElement('div');
    this.indicator.id='workbench-loading';
    this.indicator.className='boot workbench-loading';
    this.indicator.setAttribute('role','status');
    this.indicator.hidden=true;
  }

  get ready() { return this.active?.ready; }

  reset() {
    this.active?.end();
    this.active=undefined;
    this.indicator.hidden=true;
    this.indicator.textContent='';
  }

  start(server:string, key:string, label:string, startup:boolean, load:()=>Promise<unknown>[]) {
    if (this.active?.key===key) return;
    const show=!startup && (this.active?.server!==server || !this.indicator.hidden);
    this.reset();
    this.indicator.textContent=label;
    this.indicator.hidden=!show;
    let resolve!: () => void;
    const promise=new Promise<void>(done=>{ resolve=done; });
    const end=()=>{
      clearTimeout(timer);
      if (this.active?.ready===promise) this.indicator.hidden=true;
      resolve();
    };
    const timer=setTimeout(end,6000);
    this.active={server,key,ready:promise,end};
    // Navigation can synchronously resolve a server, chat and folder in one
    // stack. Start work for the final authorized destination only.
    void Promise.resolve().then(()=>{
      if (this.active?.ready===promise) return Promise.allSettled(load());
    }).then(end,end);
  }
}
