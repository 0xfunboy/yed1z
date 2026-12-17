import type { Game } from './engine.ts';

export function platformer():Game {
  const maps=[
    [424,379,316,371,310,356,296,344],
    [410,344,407,340,270,330,264,210],
  ];
  const sprite=[
    '    aaa   ', '   abbba  ', '  abbbbba ', '  abdddba ', '  abcddba ', '   abbbb  ',
    ' eeeeeee  ', 'ee abbbca ', '  acbbba  ', '  aaaaac  ', '  ab  ab  ',
  ];
  const colors:Record<string,string>={a:'#301a42',b:'#fff3df',c:'#8cebff',d:'#30315f',e:'#ff5149'};
  let level=0, x=64, y=424, vy=0, facing=1, grounded=true, coyote=6, buffer=0;
  let gems=0, checkpoint=0, deaths=0, won=false;
  const width=()=>level?146:178;
  const stars=()=>[1,4,6].map(i=>[i*250+78,maps[level][i]-(level?110:52)]);
  function respawn() {
    x=checkpoint*250+66;
    y=maps[level][checkpoint];
    vy=buffer=0;
    coyote=6;
    grounded=true;
  }
  return {
    continuous:true,
    step(cmd) {
      if(won || cmd>=64) return false;
      if(cmd&32) {respawn();return true}
      const dir=Number(!!(cmd&2))-Number(!!(cmd&1));
      if(!dir && !(cmd&16) && grounded && !buffer) return false;
      if(dir) facing=dir;
      if(cmd&16) buffer=7;
      if(buffer && coyote) {vy=-13;buffer=coyote=0}
      if(buffer) buffer--;
      if(coyote) coyote--;
      x=Math.max(16,Math.min(1870,x+dir*4));
      vy+=.62;
      grounded=false;
      maps[level].forEach((h,i)=>{
        if(x>i*250-11 && x<i*250+width()+11 && y<=h && y+vy>=h) {
          y=h; vy=0; grounded=true; coyote=6;
          if(i===3) checkpoint=3;
        }
      });
      y+=vy;
      if(y>590) {deaths++;respawn()}
      stars().forEach(([sx,sy],i)=>{
        if(Math.abs(x-sx)<31&&Math.abs(y-21-sy)<44) gems|=1<<i;
      });
      if(x>1800&&grounded&&gems===7) {
        if(level===1) won=true;
        else {level++;gems=checkpoint=0;respawn()}
      }
      return true;
    },
    status() {
      const count=[1,2,4].filter(i=>gems&i).length;
      return {
        scene:won?'Consegna riuscita':level?'02  /  I tetti di rame':'01  /  La città sospesa',
        stats:'★ '+count+' / 3  ·  Cadute '+deaths,
        hint:won?'La luna ha ricevuto le sue stelle.':gems===7?'Portale aperto! Raggiungi il varco a destra.':x>1640?'Torna a sinistra per le stelle mancanti.':level?'Sfida finale. Salta dal centro dei tetti per le stelle alte.':'Raccogli tre stelle per aprire il portale. Salta dal bordo di ogni tetto.',
        won,
      };
    },
    draw({c,sky,rect,star,oval},t) {
      const cam=Math.floor(Math.min(970, Math.max(x-300,0)));
      if(level) sky('#271c58','#c95269','#f9b575');
      else sky('#171f5d','#6358b6','#fb94ac');
      for(let i=0;i<80;i++) {
        const a=((i*173+960-cam*.08)%960)|0,b=(i*i*13)%280;
        rect('#ffefcc99',a,b,3,3);
        if(i%8===1) star(a,b,5+2*Math.sin(i+t));
      }
      const moon=720-cam*.1;
      oval('#ffdbc22b',moon,137,106);oval('#ffecd84a',moon,137,92);oval('#fff4bb',moon,137,84);
      for(let i=0;i<11;i++) {
        const a=1060-(i*271+cam*.18+t*5)%1260,b=120+i%5*35;
        rect('#ffd9de7a',a,b,147,7);rect('#ffd9de7a',a+32,b-7,75,7);
      }
      for(let layer=0;layer<3;layer++) {
        const color=(level?['#a2435d','#743557','#422555']:['#664da5','#493885','#302664'])[layer];
        for(let i=0;i<26;i++) {
          const a=Math.round(i*72-cam*(layer+1)*.21-34), b=205+layer*70+(i*137+layer*9)%111;
          rect(color,a,b,76,540-b);rect(color,a+15,b-16,40,16);
          if(i%3===0){rect(color,a+22,b-53,4,45);rect('#ff8c9d',a+22,b-57,4,4)}
          for(let k=0;k<32;k++) if((k*k+i)%7<3) rect('#ffe5a654',a+8+k%4*16,b+10+Math.floor(k/4)*24,8,11);
        }
      }
      c.translate(-cam,0);
      maps[level].forEach((h,i)=>{
        const a=i*250,w=width();
        rect('#170f35',a,h,w,540-h);
        rect('#362153',a,h+8,w,18);
        rect('#c8627c',a,h-2,w,12);
        rect('#ffda94',a,h-4,w,6);
        for(let j=0;j<w-16;j+=23) {
          rect('#66345d',a+j,h+10,18,6);
          for(let k=h+36;k<540;k+=38) rect((j+k)%3?'#261946':'#f3a05b',a+j+6,k,11,22);
        }
        if(i===3) {
          rect('#ffead6',a+41,h-80,4,80);
          rect(checkpoint?'#35e7bf':'#f05267',a+45,h-80,42,26);
          star(a+65,h-67,10,'#fff');
        }
        if(i===7){
          rect('#351a52',a+48,h-95,64,95);
          rect(gems===7?'#6cffe2':'#cd80af',a+55,h-88,50,88);
          rect('#1c143b',a+62,h-81,36,81);
          if(gems===7) star(a+80,h-43,16);
        }
      });
      stars().forEach(([a,b],i)=>{
        if(gems&(1<<i))return;
        const yy=b+4*Math.sin(t*3+i);
        oval('#ffda5755',a,yy,25);
        star(a,yy,21,'#ffd44a');star(a,yy,11,'#fff');
      });
      c.translate(x,Math.round(y));
      c.scale(facing,1);
      sprite.forEach((row,j)=>[...row].forEach((ch,i)=>{
        if(ch!==' ')rect(colors[ch],i*4-20,(j-11)*4,4,4);
      }));
      rect('#f64c65',-29,-20+Math.round(Math.sin(t*10)*3),10,5);
      const run=grounded?Math.round(Math.sin(x*.13)*3):5;
      rect('#65dbfc',-13-run,-4,10,4);rect('#65dbfc',4+run,-4,10,4);
    },
  };
}
