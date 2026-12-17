import type { Game } from './engine.ts';

export function rpg():Game {
  const people=[
    [3,5,'Mira','La campana ha perso la voce. Cerca Elio, il fabbro dal mantello rosso.'],
    [6,4,'Elio','Prendi il mio scudo. Vai da Noa, la custode con le trecce viola.'],
    [4,2,'Noa','La chiave è tua. Entra nella grotta oltre il portale rosso.'],
  ] as const;
  const houses=[[2,5],[6,3],[3,2]];
  const trees=[[0,3],[0,4],[1,1],[1,6],[1,7],[2,1],[3,8],[4,0],[5,0],[5,7],[6,7],[7,6],[8,3],[8,4],[7,0]];
  const rocks=[[1,4],[3,3],[5,2],[6,4],[3,7],[7,6],[2,2],[1,7],[7,3]];
  const gate=[7,1];
  let x=4,y=5,stage=0,zoom=false,combat=false,hp=6,enemy=0,turn=0,won=false;
  let message='';
  const cave=()=>stage===4 || stage===5;
  const monster=()=>stage===4?[4,5]:[4,1];
  const target=()=>stage<3?people[stage]:stage===3?gate:cave()?monster():people[0];
  const distance=(p:{readonly 0:number,readonly 1:number}|number[])=>Math.abs(x-p[0])+Math.abs(y-p[1]);
  const charging=()=>turn%3===1;
  function blocked(a:number,b:number) {
    if(a<0||b<0||a>8||b>8)return true;
    const obstacles=cave()?[...rocks, monster()]:[...trees,...houses,...people,gate];
    if(cave() && stage===4 && b<5)return true;
    return obstacles.some(p=>a===p[0]&&b===p[1]);
  }
  function fight(guard:boolean) {
    if(!guard && !charging()) enemy-=2;
    if(enemy<=0) {
      stage++;
      hp=6;
      combat=false;
      if(stage===5) message='La nebbia svanisce. Il guardiano ti attende in fondo alla grotta.';
      else {x=7;y=2;message='Hai trovato il batacchio di corallo! Riportalo a Mira.'}
      return;
    }
    if(!guard) hp-=charging()?4:1;
    turn++;
    if(hp<=0) {
      combat=false;hp=6;
      x=4;y=7;
      message='La lanterna ti ha salvato. Riprova e usa X quando il nemico carica.';
    }
  }
  function interact() {
    if(distance(target())===1) {
      if(stage<3) {
        const npc=people[stage++];
        message=npc[2]+'  ·  '+npc[3];
      } else if(stage===3) {
        stage=4;x=4;y=7;
        message='Un cucciolo di nebbia sbarra la strada. Avvicinati e premi E.';
      } else if(cave()) {
        combat=true;enemy=stage===4?6:10;turn=0;
      } else won=true;
    } else if(!cave()) {
      const npc=people.find(p=>distance(p)===1);
      if(npc) message=npc[2]+'  ·  '+(stage>people.indexOf(npc)?npc[3]:'Mira ti aspetta in piazza.');
      else if(distance(gate)===1) message='Il portale è chiuso. Noa custodisce la chiave.';
    }
  }
  return {
    step(cmd) {
      if(!cmd||cmd>=64||won) return false;
      if(combat) {
        if(!(cmd&48)) return false;
        fight(!!(cmd&32));
      } else if(cmd&32) zoom=!zoom;
      else if(cmd&16) {message='';interact()}
      else {
        const a=x+(cmd&1?-1:cmd&2?1:0),b=y+(cmd&4?-1:cmd&8?1:0);
        if(blocked(a,b))return false;
        message='';x=a;y=b;
      }
      return true;
    },
    status() {
      const objective=['Parla con Mira','Chiedi lo scudo a Elio','Chiedi la chiave a Noa','Attraversa il portale','Sfida il cucciolo','Sfida il guardiano','Torna da Mira'][stage];
      return {
        scene:won?'La campana risuona':combat?stage===4?'Cucciolo di nebbia':'Guardiano del sale':cave()?'Grotta delle maree':'Borgo di Corallo',
        stats:'♥ '+hp+' / 6   ·   '+(combat?'Nemico '+enemy+' PV':['Viandante','Missione attiva','Scudo','Scudo + chiave','Scudo + chiave','Scudo + lanterna','Batacchio di corallo'][stage]),
        hint:won?'Il suono guida di nuovo le barche verso casa.':combat?charging()?'Carica in arrivo! Premi X per parare.':'La guardia è bassa. Premi E per colpire.':message||objective+'  ·  '+(distance(target())===1?'Premi E ora.':'Raggiungi il segnale dorato.'),
        won,
      };
    },
    draw({c,sky,rect,poly,oval,star,label},t) {
      const night=cave(), goal=target(), bob=Math.sin(t*3)*3;
      const project=(a:number,b:number)=>[480+(a-b)*51,285+(a+b-8)*25];
      const shadow=(r:number)=>oval('#17233c50',0,2,r,r*.37);
      function tile(l:string,r:string,top:string,depth:number) {
        poly(l,-51,0,0,25,0,25+depth,-51,depth);
        poly(r,0,25,51,0,51,depth,0,25+depth);
        poly(top,-51,0,0,-25,51,0,0,25);
      }
      function pine(seed:number) {
        shadow(29);
        rect('#6e4140',-5,-35,10,38);
        for(let i=0;i<3;i++) {
          const y=-14-i*20,w=33-i*5;
          poly('#115558',-w,y,0,y-48,w,y,0,y+11);
          poly(seed%2?'#338466':'#489563',-w,y,0,y-48,0,y+11);
          poly('#8cc46a',-w,y,0,y-48,-8,y-6);
          poly('#c4d975',-w,y,0,y-48,-20,y-9);
        }
      }
      function home(i:number) {
        shadow(51);
        poly('#ffe1a0',-44,-48,0,-29,0,22,-44,0);
        poly('#d79464',0,-29,44,-49,44,0,0,22);
        for(let a=-40;a<=0;a+=19) rect('#7c4438',a,a*.45-29,4,50);
        poly('#75403a',11,-13,31,-23,31,6,11,16);
        oval('#ffbc4c',16,0,2);
        poly('#6b3936',-38,-25,-25,-19,-25,-5,-38,-11);
        poly('#fff78a',-36,-23,-27,-19,-27,-8,-36,-12);
        rect('#874436',16,-103,12,43);
        rect('#d47456',13,-104,18,6);
        for(let j=0;j<3;j++) {
          const h=(t*14+j*11)%33;
          oval('#fff9dc6b',23+h*.45,-111-h,5+h/5);
        }
        for(let j=0;j<3;j++) {
          const w=57-j*11,b=-44-j*17;
          poly('#693842',-w,b,0,b+20,w,b,0,b-38);
          poly(['#dd553d','#177880','#c64257'][i],0,b+15,w,b-5,0,b-44);
          poly(['#ff8b4e','#40b6b1','#ff7775'][i],-w,b-5,0,b+15,0,b-44);
          poly('#ffda81',-w,b-5,0,b+15,w,b-5,0,b+18);
        }
        oval('#ffbd56',0,-124,5);
      }
      function arch() {
        shadow(42);
        for(const u of [-26,26]){
          rect('#932945',u-5,-80,10,87);
          rect('#ff6740',u-5,-80,5,85);
          rect('#252f44',u-7,-11,14,18);
          oval('#ffb233',u+(u>0?-11:11),-43,6,10);
        }
        rect('#a53530',-38,-65,76,6);
        poly('#e84e34',-47,-83,47,-83,40,-73,-40,-73);
        poly('#192d40',-51,-92,0,-88,51,-92,47,-81,-47,-81);
        rect('#ffc451',-7,-79,14,18);
        star(0,-70,6,'#ad2a38');
      }
      function actor(i:number) {
        const ink='#302039', coat=['#f5a735','#c33339','#8452ca','#1886b1'][i], hair=['#855042','#3b2740','#593474','#152345'][i];
        shadow(21);
        if(i===3) {
          oval('#fff3af',0,0,21,10); oval('#26b7be',0,0,17,7);
          poly('#633430',13,-15,29,-58,33,-57,19,-13);
          star(31,-59,9);
        }
        c.translate(0,Math.sin(t*3+i)*1.6);
        if(i===2) for(const side of [-1,1]) for(let j=0;j<4;j++) oval(hair,side*20,-42+j*7,6);
        rect(ink,-10,-15,7,17);rect(ink,3,-15,7,17);
        poly(ink,-10,-36,10,-36,17,-8,0,-4,-17,-8);
        poly(coat,-9,-35,9,-35,15,-9,0,-6,-15,-9);
        poly('#fff6c1',-9,-27,8,-27,-4,-14,0,-20);
        oval(hair,0,-48,23,23);
        oval('#ffcfac',0,-43,18,15);
        for(const side of [-1,1]) {
          oval(ink,side*8,-42,3.8,5.6);
          oval('#fffce2',side*8-1,-44,1.6);
          oval('#f5a088',side*12,-36,3,1.5);
        }
        poly(hair,-22,-55,-21,-32,-11,-53,-6,-47,0,-55,5,-45,10,-53,21,-34,21,-58,0,-71);
        poly('#ffffff47',-15,-57,-8,-65,5,-63,-5,-60);
        if(i===3) {
          poly('#c8f6ff',-22,-50,-24,-74,-9,-63);
          poly('#c8f6ff',22,-50,24,-74,9,-63);
          poly('#f35547',-15,-32,7,-27,-9,-21,-33,-19+bob);
        }
        star(17,-55,7,i===2?'#ff92ba':'#fedd72');
      }
      function beast() {
        const large=stage===5;
        shadow(35);
        c.translate(0,bob-5);
        if(large)c.scale(1.38,1.38);
        for(const side of [-1,1]) {
          poly('#8da2df',side*26,-31,side*34,-67,side*9,-45);
          poly('#f59abe',side*24,-36,side*30,-57,side*14,-42);
        }
        oval('#51408f',0,-23,32,27);
        oval('#a99be4',-3,-29,28,21);
        oval('#2b2151',0,-24,24,17);
        for(const side of [-1,1]) oval(combat&&charging()?'#ff4646':'#9bfaff',side*9,-25,4,7);
        star(0,-46,10);
        if(combat&&charging()) label('!',0,-73,'#ff8368',30);
      }
      if(night)sky('#111632','#27224e','#126577');
      else sky('#74d9f4','#1fb4cf','#16739a');
      for(let i=0;i<144;i++) {
        const a=(i*127+t*6)%960,b=i*i*13%540;
        if(night)star(a,b,3+Math.sin(t+i),'#a6d9fc88');
        else oval('#b3fbff66',a,b,8+i%24,1.4);
      }
      if(zoom||combat) {
        const [u,v]=project(x,y);
        c.translate(480,combat?358:328);
        c.scale(combat?2:1.55,combat?2:1.55);
        c.translate(-u,-v);
      }
      for(let sum=0;sum<=16;sum++)for(let a=Math.max(0,sum-8);a<=Math.min(sum,8);a++) {
        const b=sum-a,seed=a*17+b*23,[u,v]=project(a,b);
        c.save();c.translate(u,v);
        const road=a===4||b===5||b===4||a===7&&b<=4;
        const colors=night?['#484075','#50497e','#544982']:road?['#e9cc94','#efd598','#f1dcac']:['#91c85f','#a4d16a','#a4cf65'];
        tile(night?'#302959':'#966341',night?'#201c46':'#684134',colors[seed%3],35);
        if(!night) tile('#70934a','#4e8848',colors[seed%3],7);
        for(let k=0;k<8;k++) {
          const xx=(seed*k*13)%51-25, yy=(seed+k*31)%21-10;
          if(road||night)oval(night?'#34235255':'#b77a4b33',xx,yy,4,1.7);
          else {
            poly('#639e4a',xx-2,yy,xx+3,yy-5,xx+1,yy);
            if((k+seed)%4===0)oval(k%3?'#fffbd0':'#ffaf92',xx+2,yy-5,2);
          }
        }
        if(!night) {
          const house=houses.findIndex(p=>p[0]===a&&p[1]===b);
          if(house>=0) home(house);
          if(trees.some(p=>p[0]===a&&p[1]===b))pine(seed);
          const npc=people.findIndex(p=>p[0]===a&&p[1]===b);
          if(npc>=0)actor(npc);
          if(a===gate[0]&&b===gate[1])arch();
        } else {
          if(rocks.some(p=>p[0]===a&&p[1]===b)) for(let j=-1;j<=1;j++){
            const start=j*15,h=j===0?78:45;
            poly('#55d8ed',start-12,0,start,-h,start+11,0,start,9);
            poly('#5374de',start,-h,start+11,0,start,9);
            poly('#beffff',start-12,0,start,-h,start-5,-13);
          }
          if(stage===4&&b===4)oval('#c7faff50',0,-16,48,20+bob);
          if(a===monster()[0]&&b===monster()[1])beast();
        }
        c.restore();
      }
      // Keep the controllable character visible even behind a tall roof.
      const [px,py]=project(x,y);
      c.save();
      c.translate(px,py);
      actor(3);
      c.restore();
      if(!combat) {
        const [u,v]=project(goal[0],goal[1]);
        const yy=v-(stage===3?122:101)+bob;
        oval('#58331b',u,yy,14);
        oval('#ffda57',u,yy,12);
        label('!',u,yy+7,'#653718',20);
        poly('#ffda57',u-6,yy+10,u+6,yy+10,u,yy+19);
      }
    },
  };
}
