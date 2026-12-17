export type Game = {
  // Left, right, up, down, action and alternative occupy bits 0..5.
  // Pointer selections use 64 + cell index. Only changed frames enter the replay.
  step(command: number): boolean;
  status(): {scene: string, stats: string, hint: string, won: boolean};
  draw(paint: ReturnType<typeof painter>, seconds: number): void;
  pointer?(x: number, y: number): number | undefined;
  continuous?: boolean;
};

export function replay(create: () => Game, commands: unknown) {
  if (!Array.isArray(commands) || commands.length > 180000) throw Error('Replay troppo lungo');
  const game = create();
  for (const command of commands) {
    if (!Number.isInteger(command) || command < 0 || command > 88 || !game.step(command)) {
      throw Error('Replay incompatibile');
    }
  }
  return game;
}

export function painter(c: CanvasRenderingContext2D) {
  function poly(color: string, ...points: number[]) {
    c.fillStyle = color;
    c.beginPath();
    for(let i=0;i<points.length;i+=2) c.lineTo(points[i],points[i+1]);
    c.closePath();
    c.fill();
  }
  function oval(color: string, x: number, y: number, w: number, h=w) {
    c.fillStyle=color;
    c.beginPath();
    c.ellipse(x,y,w,h,0,0,Math.PI*2);
    c.fill();
  }
  function rect(color: string, x: number, y: number, w: number,h: number) {
    c.fillStyle=color;
    c.fillRect(x,y,w,h);
  }
  function sky(...stops: string[]) {
    const grad=c.createLinearGradient(0,0,0,540);
    stops.forEach((s,i)=>grad.addColorStop(i/(stops.length-1),s));
    c.fillStyle=grad;
    c.fillRect(0,0,960,540);
  }
  function label(msg: string,x: number,y: number,color='#fff9ce', size=18) {
    c.fillStyle=color;
    c.textAlign='center';
    c.font='bold '+size+'px system-ui';
    c.fillText(msg,x,y);
  }
  function star(x:number,y:number,r:number,color='#ffeb94') {
    poly(color,x,y-r,x+r*.23,y-r*.23,x+r,y,x+r*.23,y+r*.23,x,y+r,x-r*.23,y+r*.23,x-r,y,x-r*.23,y-r*.23);
  }
  return {c,poly,oval,rect,sky,label,star};
}

// These functions run in the standalone file. All dependencies travel as parameters
// so bundlers can rename symbols without changing the saved project's behavior.
export function start(create: () => Game, restore: typeof replay, art: typeof painter, genre: string) {
  const el=(id: string)=>document.getElementById(id)!;
  const canvas=el('play') as HTMLCanvasElement;
  const paint=art(canvas.getContext('2d')!);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const saveKey='studio:v1:'+genre+':'+location.pathname;
  let game=create(), commands:number[]=[], paused=false, changed=false;
  let audio:AudioContext|undefined;
  const keys=new Map<string,number>();
  const queue:number[]=[];
  let previousMask=0, repeat=0;
  let feedback=0;
  function notice(msg:string) {
    el('notice').textContent=msg;
    clearTimeout(feedback);
    feedback=window.setTimeout(()=>el('notice').textContent='',3500);
  }
  function save() {
    try {
      if(commands.length>180000) return notice('Limite della registrazione raggiunto');
      localStorage.setItem(saveKey,JSON.stringify(commands));
      changed=false;
      notice('Partita salvata');
    } catch {notice('Salvataggio locale non disponibile')}
  }
  function load() {
    try {
      const data=localStorage.getItem(saveKey);
      if(!data) return notice('Nessuna partita salvata');
      if(data.length>550000) throw Error();
      const log=JSON.parse(data);
      game=restore(create,log);
      commands=log;
      changed=false;
      resetInput();
      notice('Partita ripristinata');
    } catch {notice('Salvataggio non disponibile o incompatibile')}
  }
  function tone(hz:number,duration=.13,level=.05) {
    if(!audio) return;
    const oscillator=audio.createOscillator(), gain=audio.createGain(), now=audio.currentTime;
    oscillator.frequency.value=hz;
    gain.gain.setValueAtTime(level,now);
    gain.gain.exponentialRampToValueAtTime(.0001,now+duration);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start();
    oscillator.stop(now+duration);
  }
  el('sound').onclick=()=>{
    if(audio) { void audio.close(); audio=undefined; }
    else if(window.AudioContext) {audio=new AudioContext();tone(659)}
    el('sound').textContent=audio?'Audio sì':'Audio no';
  };
  let note=0;
  window.setInterval(()=>{
    if(audio && !paused && !document.hidden) {
      tone([220,329.63,440,493.88,392,329.63,293.66,246.94][note++%8],1.9,.024);
    }
  },880);
  function resetInput() {
    keys.clear();
    queue.length=0;
    previousMask=repeat=0;
  }
  function pause() {
    paused=!paused;
    resetInput();
    el('pause').textContent=paused?'Riprendi':'Pausa';
  }
  el('save').onclick=save;
  el('load').onclick=load;
  el('pause').onclick=pause;
  el('reset').onclick=()=>{
    game=create();
    commands=[];
    changed=false;
    resetInput();
    if(paused) pause();
    notice('Nuova partita');
  };
  window.addEventListener('blur',resetInput);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden && !paused) pause();
  });
  const codes:Record<string,number>={ArrowLeft:1,ArrowRight:2,ArrowUp:4,ArrowDown:8,KeyA:1,KeyD:2,KeyW:4,KeyS:8,Space:16,KeyE:16,KeyX:32};
  function press(key:string,mask:number) {
    if(paused) return;
    keys.set(key,mask);
    if(queue.length<8) queue.push(mask);
  }
  window.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey) return;
    if(e.code==='Escape'&&!e.repeat) return pause();
    if(!codes[e.code] || (e.code==='Space' && e.target instanceof HTMLButtonElement)) return;
    e.preventDefault();
    if(!e.repeat) press(e.code,codes[e.code]);
  });
  window.addEventListener('keyup',e=>keys.delete(e.code));
  for(const button of document.querySelectorAll<HTMLButtonElement>('button')) {
    button.addEventListener('click',e=>{ if(e.detail) button.blur() });
    if(!button.dataset.cmd) continue;
    const mask=Number(button.dataset.cmd);
    button.onpointerdown=e=>{
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      press('p'+e.pointerId,mask);
    };
    button.onlostpointercapture=e=>keys.delete('p'+e.pointerId);
    button.onclick=e=>{if(!e.detail && !paused) queue.push(mask)};
  }
  canvas.onpointerdown=e=>{
    const b=canvas.getBoundingClientRect();
    const command=game.pointer?.((e.clientX-b.left)*960/b.width,(e.clientY-b.top)*540/b.height);
    if(command!==undefined&&!paused) queue.push(command);
  };
  function tick() {
    let mask=0;
    keys.forEach(bit=>mask|=bit);
    const pad=navigator.getGamepads?.()[0];
    if(pad) {
      [14,15,12,13,0,1].forEach((index,i)=>{if(pad.buttons[index]?.pressed) mask|=1<<i});
      if(Math.abs(pad.axes[0])>.55) mask|=pad.axes[0]<0?1:2;
      if(Math.abs(pad.axes[1])>.55) mask|=pad.axes[1]<0?4:8;
    }
    const edge=mask&~previousMask;
    previousMask=mask;
    const queued=queue.shift();
    let command=queued??edge;
    if(game.continuous) command|=(mask&15)|edge;
    else if(command || !mask) repeat=0;
    else if((mask&15) && ++repeat>=16 && (repeat-16)%8===0) command=mask&15;
    if(!command&&!game.continuous) return;
    if(game.step(command)) {
      if(commands.length<=180000) commands.push(command);
      changed=true;
      if(command>=16 || (edge&15 && !game.continuous)) tone(command>=16?784:392,.11,.035);
      if(game.status().won) {tone(523,1);tone(659,1);tone(784,1);save()}
    }
  }
  let last=performance.now(), elapsed=0, debt=0;
  function frame(now:number) {
    const delta=Math.min(100,now-last);
    last=now;
    if(!paused) {
      elapsed+=delta;
      debt+=delta;
      while(debt>=1000/60) {tick();debt-=1000/60}
    }
    const status=game.status();
    for(const id of ['scene','stats','hint'] as const) {
      if(el(id).textContent!==status[id]) el(id).textContent=status[id];
    }
    paint.c.save();
    game.draw(paint,reduced?0:elapsed/1000);
    paint.c.restore();
    if(paused||status.won) {
      paint.rect('#090f22b8',0,0,960,540);
      paint.label(paused?'Pausa':status.scene,480,265,'#fff6dc',42);
      paint.label(paused?'Riprendi con Esc':'Scegli Ricomincia per giocare di nuovo',480,305);
    }
    requestAnimationFrame(frame);
  }
  window.addEventListener('pagehide',()=>{if(changed)save()});
  requestAnimationFrame(frame);
}
