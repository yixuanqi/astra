// Standalone by design. Parallel node:test workers or Chromium render load
// would obscure the latency distribution. This does not measure GPU time.
import assert from 'node:assert/strict';
import os from 'node:os';
import {mkdirSync,writeFileSync} from 'node:fs';
import {flightGalaxy as bodies,systems,layoutId} from '../src/catalog.mjs';
import {transitPlan,transitLimits} from '../src/transit.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig,recoveryConfig} from '../src/tuning.mjs';

const runs=120;
const report={layoutId,bodyCount:bodies.length,platform:process.platform,cpu:os.cpus()[0]?.model,node:process.version,runs,
  stepHz:flightConfig.stepHz,unit:'ms',thresholds:{warning:4,rescue:16},samples:{}};
function measure(name,prepare,act,verify) {
  const values=[];
  for (let i=-32;i<runs;i++) {
    const context=prepare();
    const start=performance.now();
    const result=act(context);
    const elapsed=performance.now()-start;
    verify?.(result,context);
    if(i>=0) values.push(elapsed);
  }
  values.sort((a,b)=>a-b);
  const percentile=p=>+values[Math.ceil(p*runs)-1].toFixed(4);
  report.samples[name]={median:percentile(.5),p95:percentile(.95),max:percentile(1)};
}
const launch=opts=>createFlightSession({...flightConfig,bodies,...opts});
const star=bodies.find(b=>b.id==='dawn'), companion=bodies.find(b=>b.id==='dusk');
const axis=star.position.map((x,j)=>companion.position[j]-x);
const norm=Math.hypot(...axis), unit=axis.map(x=>x/norm);
// Both stars lie on the inbound ray. The held path must hit the nearer
// star first, while immediate X is safe and delayed X is unsafe.
const inbound={position:star.position.map((x,j)=>x-60*unit[j]),velocity:unit.map(x=>32*x)};
const path=new Float64Array(129*3);
const frame=sim=>{sim.advance(1/60);return sim.snapshot();};
measure('ordinaryFrame',()=>launch(),frame,s=>assert.equal(s.tick,2));
for(const [name,gear,cap] of [
  ['transitFrame',new Set(),transitLimits.speed],
  ['upgradedTransitFrame',new Set(['A4','C4','N4']),320],
]){
  const passage=launch();
  const maneuver=transitPlan(passage.snapshot(),systems[1],gear);
  const autopilot=()=>({mode:'explore',maneuver});
  passage.advance(4,autopilot);
  measure(name,()=>passage,sim=>{
    sim.advance(1/60,autopilot);
    return sim.snapshot();
  },s=>{
    assert.ok(s.transit&&!s.warning&&!s.recoveries);
    assert.ok(Math.abs(Math.hypot(...s.velocity)-cap)<.5);
  });
}
measure('twoStarWarningFrame',()=>launch(inbound),frame,s=>{
  assert.equal(s.warning.id,'dawn');
  assert.equal(s.warning.urgent,false);
});
const r=11;
const orbit=launch({position:bodies[0].position.map((x,j)=>x+(j===0?r:0)),
  velocity:[0,0,-Math.sqrt(bodies[0].mu/r)]});
measure('orbit8s',()=>orbit,sim=>sim.trajectory(path,8),count=>assert.equal(count,129));
// Exactly one recent candidate, no orbit or landed anchors. Each call
// revalidates a complete 5 s coast, so the batch executes 6 × 600 ticks
// even though an actual rescue can stop at the first success.
const validateSix=sim=>{
  let point;
  for(let i=0;i<recoveryConfig.trials;i++) point=sim.recentSafe();
  return point;
};
for(const [name,position] of [
  ['sixDeepChecks',[0,0,0]],
  ['sixDeepChecksBinary',star.position.map((x,j)=>x-35*unit[j])],
]) {
  const sim=launch({position,velocity:[0,0,0]});
  sim.advance(1/recoveryConfig.sampleHz);
  assert.equal(sim.snapshot().safeSamples,1);
  measure(name,()=>sim,validateSix,p=>assert.equal(p.tick,60));
}
report.warningWithinTarget=report.samples.twoStarWarningFrame.p95<=report.thresholds.warning;
report.rescueWithinTarget=Math.max(report.samples.sixDeepChecks.max,report.samples.sixDeepChecksBinary.max)<=report.thresholds.rescue;
mkdirSync('reports/browser',{recursive:true});
writeFileSync('reports/browser/physics-cost.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
