import type { ClientApi } from '../api.ts';

/** Window-scoped opt-in. The OS/host receives only a generic, localized alert. */
export class ApprovalAlerts {
  private owner?:string;
  private enabled=false;
  private english=false;
  private changed=false;
  private pending?:Set<string>;
  private readonly win:Window & {Notification?:typeof Notification};
  private readonly api:ClientApi;
  private readonly toast:(text:string)=>void;
  constructor(win:Window,api:ClientApi,toast:(text:string)=>void) {
    this.win=win;this.api=api;this.toast=toast;
    win.document.addEventListener('visibilitychange',this.onReturn);
  }
  private readonly onReturn=()=>{
    if(!this.changed || this.win.document.hidden) return;
    this.changed=false;
    this.toast((this.english?'Approvals updated · Pending requests':'Conferme aggiornate · In attesa')+' · '+(this.pending?.size??0));
  };
  private sync() {
    for(const input of this.win.document.querySelectorAll<HTMLInputElement>('.approval-notify')) input.checked=this.enabled;
  }
  control(english:boolean) {
    const C=this.win.Notification;
    if(!C && !this.api.notifyApproval) return;
    const label=this.win.document.createElement('label');
    const input=this.win.document.createElement('input');
    input.type='checkbox'; input.className='approval-notify'; input.checked=this.enabled;
    label.append(input,english?'Alert me to new approvals in the background for this session':'Avvisami delle nuove conferme in background per questa sessione');
    input.onchange=async()=>{
      const owner=this.owner;
      if(!input.checked) {this.enabled=false;this.sync();return;}
      input.disabled=true;
      try {
        const allowed=!!this.api.notifyApproval || C?.permission==='granted' ||
          (C?.permission==='default' && await C.requestPermission()==='granted');
        if(!allowed) throw Error();
        if(owner && owner===this.owner) this.enabled=true;
      } catch {
        if(owner===this.owner) this.fallback();
      } finally {input.disabled=false;this.sync();}
    };
    return label;
  }
  private fallback(){
    this.enabled=false;this.sync();
    this.toast(this.english?'Alerts are only available inside YED1Z.':'Avvisi disponibili solo dentro YED1Z.');
  }
  update(owner:string|undefined, ids:string[],english:boolean){
    this.english=english;
    if(owner!==this.owner){
      this.owner=owner;this.enabled=false;this.changed=false;this.pending=undefined;this.sync();
    }
    const before=this.pending;
    this.pending=new Set(ids);
    if(!owner || !before || !this.win.document.hidden) return;
    const fresh=ids.filter(id=>!before.has(id));
    if(fresh.length || before.size!==ids.length) this.changed=true;
    if(fresh.length && this.enabled) this.notify(owner,fresh);
  }
  private notify(owner:string,ids:string[]){
    const send=()=>{
      if(!this.enabled || this.owner!==owner || !this.win.document.hidden || !ids.some(id=>this.pending?.has(id))) return;
      const key='yed1z.approval-alert.sent';
      try {
        if(Date.now()-Number(this.win.localStorage.getItem(key))<2000) return;
      } catch { /* Notification.tag still coalesces alerts with storage disabled. */ }
      try {
        if(this.api.notifyApproval) this.api.notifyApproval(this.english);
        else {
          const C=this.win.Notification;
          if(!C || C.permission!=='granted') throw Error();
          new C('YED1Z',{body:this.english?'Approval required.':'Serve la tua approvazione.',tag:'yed1z-approval'});
        }
      } catch { this.fallback(); return; }
      try { this.win.localStorage.setItem(key,String(Date.now())); } catch { /* optional */ }
    };
    if(this.win.navigator.locks) void this.win.navigator.locks.request('yed1z-approval',send).catch(send);
    else send();
  }
  dispose(){
    this.enabled=false;this.owner=undefined;
    this.win.document.removeEventListener('visibilitychange',this.onReturn);
  }
}
