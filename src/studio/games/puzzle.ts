import type { Game } from './engine.ts';

export function puzzle():Game {
  const titles=['Orsa di vetro','Doppia vela','Tre sorelle','Ponte di brina','Faro spento','Fuoco fatuo','Aurora','Vento solare','Soglia di Orione','Alba boreale'];
  // Start with a solved field and apply a known sequence of involutions.
  // Updating the bitset on each move preserves a solution even after mistakes.
  const seeds=[[12],[6,18],[0,9,17],[12,4,20,24],[2,8,11,16,24],[0,3,7,10,14,23],[2,6,9,11,17,18,24],[0,8,11,20,4,6,18,16],[1,5,6,9,12,17,19,21,24],[0,3,4,5,13,16,18,20,21,23]];
  let level=0, cursor=12, moves=0, solution=0, dark=0, tip=false;
  function flip(i:number) {
    for(const j of [i,i-1,i+1,i-5,i+5]) {
      if(j>=0 && j<25 && Math.abs(i%5-j%5)<=1) dark^=1<<j;
    }
    solution^=1<<i;
  }
  seeds[level].forEach(flip);
  return {
    pointer(x,y) {
      const col=Math.floor((x-255)/90),row=Math.floor((y-45)/90);
      if(col>=0&&col<5&&row>=0&&row<5) return 64+col+5*row;
    },
    step(cmd) {
      if(!cmd || level===10) return false;
      tip=false;
      if(cmd>=64) cursor=cmd-64;
      else if(cmd&32) {
        cursor=31-Math.clz32(solution);
        tip=true;
        return true;
      } else if(!(cmd&16)) {
        const col=cursor%5,row=Math.floor(cursor/5);
        cursor=(col+(cmd&1?4:cmd&2?1:0))%5+5*((row+(cmd&4?4:cmd&8?1:0))%5);
        return true;
      }
      moves++;
      flip(cursor);
      if(!dark && ++level<10) {
        seeds[level].forEach(flip);
        cursor=12;
      }
      return true;
    },
    status() {
      return {
        scene:titles[level]??'Atlante completato',
        stats:Math.min(level+1,10)+' / 10   ·   '+moves+' mosse',
        hint:level===10?'La rotta è completa.':tip?'Premi spazio per provare questa mossa.':'Accendi tutti gli astri. Ogni tocco inverte anche i vicini in croce.',
        won:level===10,
      };
    },
    draw({c,sky,oval,star,rect,label},t) {
      sky('#141339','#30285c','#533366');
      for(let i=0;i<155;i++) star((i*177.63)%960,(i*i*12.6)%540,1.8+Math.sin(t+i),'#e7daff95');
      for(const x of [100,860]) {
        c.strokeStyle='#e7d2fd36';
        for(const r of [62,82,185,217]) {
          c.beginPath(); c.arc(x,270,r,0,Math.PI*2); c.stroke();
        }
        oval('#ffcc86',x,270,42);
        oval('#28204c',x+Math.cos(level*.68+t*.12)*47,261,40);
        star(x+62*Math.sin(t*.2),270+62*Math.cos(t*.2),10);
      }
      for(let i=0;i<25;i++){
        const x=300+i%5*90,y=90+Math.floor(i/5)*90, off=dark&(1<<i);
        if(cursor===i) rect('#fff4dd',x-44,y-44,88,88);
        rect(off?'#161631':'#81513e',x-41,y-41,82,82);
        rect(off?'#2a2a57':'#ffc071',x-41,y-41,82,76);
        oval(off?'#181a3e':'#ffdf95',x,y-3,29);
        star(x,y-3,off?11:24+2*Math.sin(t+i),off?'#a99fd7':'#ffffff');
        if(cursor===i && tip) label('!',x+28,y-15,'#fe6185',26);
      }
      for(let i=0;i<10;i++) star(354+28*i,514,i===level?11:6,i<=level?'#ffcd79':'#9486b2');
    }
  };
}
