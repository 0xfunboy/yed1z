import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { runInContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { combineObservation } from '../src/hardware-observations.ts';
import { normalizeTelemetry } from '../src/adapters/telemetry.ts';

const first = '2026-11-20T08:30:00.000Z', second = '2026-11-20T08:30:10.000Z';
function sample(id: string, at: string, cpuTemp?: number, watts?: number, rpm?: number) {
  return normalizeTelemetry({
    schema:'yed1z.telemetry.v1', observedAt:at, cpu:{temperatureC:cpuTemp},
    gpus:[{name:'AMD',vendor:'amd',powerWatts:watts}], cooling:{fanRpm:rpm}
  }, {id}, Date.parse(at));
}

test('the legacy Strix fan curve reproduces both gauges and never borrows missing inputs or masquerades as a tachometer', () => {
  const hot=combineObservation(undefined,sample('strix01',first,75,85),1,'strix');
  assert.deepEqual(hot.fanEstimate,{source:'strix-probe-thermal-curve',rpm:4800,observedAt:first,cpuTempC:75,apuPowerW:85});
  assert.equal(hot.fanRpm,undefined); assert.equal(hot.metricObservedAt?.fanRpm,undefined);
  const idle=combineObservation(undefined,sample('strix02',first,33.9,5.1),1,'strix');
  assert.equal(idle.fanEstimate?.rpm,1800);
  assert.equal(combineObservation(undefined,sample('strix01',first,42.25,10),1,'strix').fanEstimate?.rpm,1921);
  const partial=combineObservation(hot,sample('strix01',second,35,undefined),1,'strix');
  assert.equal(partial.observedAt,second); assert.deepEqual(partial.fanEstimate, hot.fanEstimate);
  const offline=combineObservation(partial,{...sample('strix01',second),status:'offline',quality:'unknown',observedAt:undefined},1,'strix');
  assert.equal(offline.status,'offline'); assert.deepEqual(offline.fanEstimate,hot.fanEstimate);
  const actual=combineObservation(hot,sample('strix01',second,75,85,0),1,'strix');
  assert.equal(actual.fanRpm,0);assert.equal(actual.metricObservedAt?.fanRpm,second);assert.equal(actual.fanEstimate,undefined);
  for(const data of [sample('strix01',first,75,undefined),sample('strix01',first,undefined,85),sample('other',first,75,85)]) {
    assert.equal(combineObservation(undefined,data,1,'strix').fanEstimate,undefined);
  }
  assert.equal(combineObservation(undefined,sample('strix01',first,75,85),1,'cuda').fanEstimate,undefined);
});

test('dial keeps the dated estimate in the tooltip in either language, keeps the last estimate offline and gives a same-sample tachometer zero priority', async t => {
  const dom=new JSDOM('<span id="node01-fan-val"></span><canvas id="dial-node01-fan"></canvas>',{runScripts:'outside-only'});
  t.after(()=>dom.window.close());
  const bundle=await build({entryPoints:[fileURLToPath(new URL('../web/classic-hud.ts',import.meta.url))],bundle:true, format:'iife',globalName:'ClassicHud',write:false});
  runInContext(bundle.outputFiles[0].text,dom.getInternalVMContext());
  const field=dom.window.document.getElementById('node01-fan-val')!;
  let gauge: unknown[]=[];
  const hot=combineObservation(undefined,sample('strix01',first,75,85),1,'strix');
  const draw=(node:typeof hot, lang='it', connected=true) => (dom.window as any).ClassicHud.readings({upstreamTelemetry:[node]},lang,connected,(...args: unknown[])=>{gauge=args;},()=>{});
  draw(hot);assert.match(field.textContent!,/^4\.?800 RPM$/);assert.match(field.title,/Stima · .+ · Curva storica · Tctl 75 °C · APU 85 W/);
  assert.deepEqual(gauge,['dial-node01-fan',4800,0,5000,' RPM',3500,4400]);
  draw(hot,'en',false);assert.match(field.textContent!,/^4,800 RPMLast · .+$/);assert.doesNotMatch(field.textContent!,/Estimate/);assert.match(field.title,/Last · Estimate/);
  draw({...hot,fanRpm:0,metricObservedAt:{fanRpm:first}},'en');
  assert.equal(field.textContent,'0 RPM');assert.doesNotMatch(field.title,/Estimate/);
  draw({...hot,fanRpm:0,metricObservedAt:{fanRpm:'2026-11-19T08:20:00.000Z'}},'en');
  assert.equal(field.firstChild?.textContent,'0 RPM');assert.match(field.textContent!,/Last · .+/);
  assert.match(field.title,/Last/);assert.doesNotMatch(field.title,/Estimate/);
});
