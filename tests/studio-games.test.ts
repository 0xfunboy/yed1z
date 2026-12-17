import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {gameFiles} from '../src/studio/games.ts';
import {replay} from '../src/studio/games/engine.ts';
import {rpg} from '../src/studio/games/rpg.ts';
import {platformer} from '../src/studio/games/platformer.ts';
import {puzzle} from '../src/studio/games/puzzle.ts';

const left=1, right=2, up=4, down=8, act=16, guard=32;
const village=[act,right,up,act,left,up,act,right,up,right,right,act];
const fight=[act,act,guard,act,act];
const dungeon=[up,...fight,up,up,up,up,...fight,guard,act,act];
const home=[left,left,down,down,down,left,act];

test('the village quest survives defeat, a mid-boss save and the return to Mira',()=>{
  const start=rpg();
  assert.equal(start.step(left),false,'cannot walk through Mira');
  const defeat=[...village,up,act,act,act,act];
  assert.match(replay(rpg,defeat).status().hint,/Riprova/);
  const midFight=[...defeat,...dungeon.slice(0,-6)];
  const saved=replay(rpg,midFight);
  assert.match(saved.status().scene,/Guardiano/);
  assert.match(saved.status().hint,/parare/);
  for(const cmd of [...dungeon.slice(-6),...home]) assert.ok(saved.step(cmd));
  assert.equal(saved.status().won,true);
  assert.deepEqual(replay(rpg,[...village,...dungeon,...home]).status(),saved.status());
});

test('both rooftops can be completed using only directional movement and timed jumps',()=>{
  const commands:number[]=[];
  for(const level of [0,1]) {
    const takeoff=level?140:160;
    for(let x=64;x<=(level?1796:1836);x+=4) {
      const i=Math.floor(x/250),offset=x%250;
      if(level && [1,4,6].includes(i) && offset>=78 && offset<82) commands.push(act,...Array(40).fill(0));
      commands.push(right | (offset>=takeoff&&offset<takeoff+4?act:0));
    }
  }
  const game=replay(platformer,commands.slice(0,444));
  assert.match(game.status().scene,/02/);
  for(const cmd of commands.slice(444)) assert.ok(game.step(cmd));
  assert.equal(game.status().won,true);
  assert.match(game.status().stats,/Cadute 0/);
  assert.deepEqual(replay(platformer,commands).status(),game.status());
});

test('the solver handles pointer mistakes and all ten boards after reload',()=>{
  const game=puzzle();
  assert.equal(game.pointer!(0,0),undefined);
  const first=game.pointer!(300,90)!;
  assert.equal(first,64);
  const log=[first];
  game.step(first);
  for(let i=0;i<80 && !game.status().won;i++) {
    for(const cmd of [guard,act]) {
      log.push(cmd);
      assert.ok(game.step(cmd));
    }
  }
  assert.equal(game.status().won,true);
  assert.match(game.status().stats,/10 \/ 10/);
  assert.deepEqual(replay(puzzle,log).status(),game.status());
});

test('reject malformed, excessive or impossible saves',()=>{
  for(const log of [{},[89],[-1],[1.5],['16'],[0],Array(180001).fill(1)]) {
    assert.throws(()=>replay(puzzle,log));
  }
  assert.throws(()=>replay(rpg,[left]));
  assert.throws(()=>replay(platformer,[64]));
});

test('native stripped TypeScript and minified bundles both generate self-contained browser code',async()=>{
  const bundle=await build({entryPoints:['src/studio/games.ts'],bundle:true,format:'esm',write:false,minify:true});
  const minified=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
  for(const generate of [gameFiles,minified.gameFiles]){
    for(const genre of ['rpg','platformer','puzzle']){
      const files=generate(genre);
      assert.deepEqual(Object.keys(files),['index.html','GUIDA.md']);
      const dom=new JSDOM(files['index.html'],{runScripts:'outside-only',url:'https://demo.invalid/'});
      try {
        const {window}=dom;
        const script=window.document.querySelector('script')!;
        assert.equal(window.document.querySelector('[src],[href]'),null);
        const context=new Proxy({},{
          get:(_,k)=>k==='createLinearGradient'?()=>({addColorStop(){}}):()=>{},
        });
        let render:FrameRequestCallback;
        Object.assign(window,{
          matchMedia:()=>({matches:true}),
          requestAnimationFrame:(fn:FrameRequestCallback)=>{render=fn;return 0},
        });
        Object.assign(window.HTMLCanvasElement.prototype,{getContext:()=>context});
        window.eval(script.textContent!);
        render!(window.performance.now()+40);
        assert.ok(window.document.getElementById('scene')!.textContent);
        window.document.getElementById('save')!.click();
        window.document.getElementById('load')!.click();
        assert.match(window.document.getElementById('notice')!.textContent!,/ripristinata/);
      } finally {dom.window.close()}
    }
  }
});
