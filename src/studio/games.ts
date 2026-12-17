import {painter, replay, start} from './games/engine.ts';
import {platformer} from './games/platformer.ts';
import {puzzle} from './games/puzzle.ts';
import {rpg} from './games/rpg.ts';

const games = {
  rpg: {
    create:rpg, title:'La baia dei venti', kind:'RPG isometrico', action:'Interagisci', alt:'Difendi',
    guide:'Segui i segnali dorati. Muoviti lungo le diagonali della baia. Fermati accanto ai personaggi per parlare. Nella grotta usa lo scudo quando il nemico carica e attacca quando si scopre. Fuori dalla battaglia X cambia la visuale.',
  },
  platformer: {
    create:platformer, title:'Corriere lunare', kind:'Platform', action:'Salta', alt:'Rientra',
    guide:'Corri con sinistra e destra, salta con spazio. Tocca le tre stelle e raggiungi il portale. Le bandiere sono punti di ripartenza. Se hai saltato una stella, torna a sinistra. X ti riporta al punto di ripartenza.',
  },
  puzzle: {
    create:puzzle, title:'Atlante di luce', kind:'Rompicapo', action:'Accendi', alt:'Indizio',
    guide:'Accendi tutti gli astri. Tocca una casella oppure selezionala con le frecce e premi spazio. Cambierà anche i quattro vicini in croce. X seleziona una mossa utile, spazio la esegue.',
  },
};

export function gameFiles(genre: keyof typeof games): Record<string,string> {
  const {create,title,kind,action,alt,guide}=games[genre];
  const buttons=genre==='platformer'?['←','→']:genre==='rpg'?['↖','↘','↗','↙']:['←','→','↑','↓'];
  const labels=['Sinistra','Destra','Su','Giù'];
  const controls=buttons.map((symbol,i)=>'<button aria-label="'+labels[i]+'" data-cmd="'+(1<<i)+'">'+symbol+'</button>').join('');
  return {
    'index.html': `<!doctype html>
<html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(ellipse at 50% 20%,#263350,#0a0e1b 80%);min-height:100vh;color:#fcf4dd;font:16px system-ui}
main{width:min(96vw, 1060px, max(720px, 128vh));margin:auto;padding:clamp(10px,2.4vh,30px) 0}
header,footer,nav,aside{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
header,aside{justify-content:space-between}
h1{font:normal clamp(26px,4vw,42px) Georgia,serif;margin:3px 0 7px;letter-spacing:-.03em}
small{color:#f9c978;font:700 11px system-ui;text-transform:uppercase;letter-spacing:.18em}
button{color:#e6eaf7;background:#202b41;border:1px solid #485674;padding:8px 11px;font:600 14px system-ui;cursor:pointer;border-radius:6px;touch-action:none;user-select:none}
button:hover,button:focus-visible{background:#465577;outline:1px solid #a6cef8}
button:active{translate:0 2px}
figure{margin:12px 0 16px;border:1px solid #50607d;border-radius:12px;overflow:hidden;background:#101729;box-shadow:0 12px 45px #05081980}
canvas{display:block;width:100%;touch-action:none}
aside{padding:10px 18px;font-size:15px;letter-spacing:.025em}
#stats{color:#ffdc95;font-weight:600}
#hint{padding:13px 18px;min-height:52px;color:#e3eaf9;line-height:1.55}
footer{justify-content:center}
[data-cmd]{font-size:17px;min-width:52px;min-height:46px}
[data-cmd="16"]{background:#ffcf80;color:#25203a}
p{font-size:14px;color:#c1cce3;line-height:1.5;text-align:center;margin:10px auto}
#notice{position:fixed;bottom:15px;left:50%;transform:translateX(-50%);background:#11172b;color:#fce5a9;padding:10px;pointer-events:none}
#notice:empty{display:none}
@media(max-width:640px){header,nav{justify-content:center}header div{text-align:center}button{padding:8px;font-size:13px}nav,footer{gap:4px}aside,#hint{font-size:14px;padding:8px} [data-cmd]{font-size:15px;min-width:38px}}
</style>
<main><header><div><small>✦ &nbsp; ${kind}</small><h1>${title}</h1></div>
<nav><button id="sound">Audio no</button><button id="pause">Pausa</button><button id="save">Salva</button><button id="load">Carica</button><button id="reset">Ricomincia</button></nav>
</header><figure><aside><b id="scene"></b><span id="stats"></span></aside>
<canvas id="play" width="960" height="540" aria-label="${title}"></canvas>
<div id="hint" role="status"></div></figure>
<footer>${controls}<button data-cmd="16">${action} · E</button><button data-cmd="32">${alt} · X</button></footer>
<p>${guide}</p><div id="notice" role="status"></div></main>
<script>(${start})(${create},${replay},${painter},${JSON.stringify(genre)})</script></html>`,
    'GUIDA.md':`# ${title}

${guide}

Apri index.html in un browser moderno. Non occorrono installazione, server o rete.
Usa frecce o WASD, spazio o E per ${action.toLowerCase()}, X per ${alt.toLowerCase()}, Esc per la pausa.
Sono disponibili anche i pulsanti a schermo e la croce direzionale con A e B su gamepad standard.

Salva registra nel browser le mosse valide (fino a 180.000). Carica ripete le mosse dall'inizio.
La vittoria e l'uscita dalla pagina dopo una modifica aggiornano lo stesso slot. La disponibilità dipende dalle impostazioni di archiviazione del browser e dal percorso locale. Ricomincia avvia una nuova partita.

Disegni e suoni procedurali originali, Canvas 2D e Web Audio. Nessun servizio esterno.
`,
  };
}
