import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies,layoutId} from '../src/catalog.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig as cfg} from '../src/tuning.mjs';

const hz=cfg.stepHz, dt=1/hz;
const launch=(options={})=>createFlightSession({...cfg,bodies,layoutId,...options});
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
const body=id=>bodies.find(b=>b.id===id);
const brake=()=>({mode:'guided',brake:true});
function straight(id) {
  const aim=body(id).position.map((n,i)=>n-cfg.position[i]);
  const push=()=>({mode:'guided',aim,cruise:true,throttle:1});
  function start() {
    const sim=launch();
    sim.advance(1.3,()=>({mode:'guided',aim}));
    return sim;
  }
  return {start,push};
}

for (const id of ['blue','hole']) test('S03 '+id+' warns before scanning and gives a full second to brake',t=>{
  const {start,push}=straight(id), target=body(id), sim=start(), s=sim.snapshot();
  let hit, alert, scan, urgent;
  for (let k=1;k<=hz*16;k++) {
    sim.advance(dt,push);sim.snapshot(s);
    if (s.warning) {
      assert.equal(s.warning.id,id);
      alert??=k;
      if (s.warning.urgent) urgent??=k;
    }
    if (distance(s.position,target.position)<=target.scanRange) scan??=k;
    if (s.recoveries) { hit=k; break; }
  }
  const context=()=>JSON.stringify({id,input:'Shift after 1.3s fixed aim',position:cfg.position,
    initialVelocity:cfg.velocity,alert,urgent,scan,hit,tick:s.tick});
  assert.equal(s.contact?.id,id,context());
  assert.ok(alert<scan && scan<hit && alert<urgent && urgent<hit,context());
  // The same fixed-input experiment as the original probe. The high side
  // must fail on the very next tick after the last safe switch to X.
  function stops(k) {
    const run=start();
    run.advance(k/hz,push);
    run.advance(4,brake);
    const rest=run.snapshot();
    return !rest.recoveries && !rest.landed && !rest.sliding && Math.hypot(...rest.velocity)<.01;
  }
  let lo=0,hi=hit;
  while (hi-lo>1) {
    const mid=(hi+lo)>>1;
    if (stops(mid)) lo=mid; else hi=mid;
  }
  t.diagnostic(JSON.stringify({layoutId,id,alert,urgent,scan,hit,lastSafe:lo,firstFailed:hi,lead:(lo-alert)/hz}));
  assert.ok(stops(lo) && !stops(lo+1),context());
  assert.ok(stops(alert) && stops(alert+hz),context());
  assert.ok(lo-alert>=hz,context());
  const cancelled=start();
  cancelled.advance(alert/hz,push);cancelled.advance(.2,brake);
  assert.ok(cancelled.snapshot().warning,context());
  cancelled.advance(.3,brake);
  assert.equal(cancelled.snapshot().warning,null,context());
});

test('S03 safe off-axis pass of the pulsar never signals a collision',t=>{
  const {start,push}=straight('pulse'), target=body('pulse'), sim=start(), s=sim.snapshot();
  let closest=Infinity;
  for (let tick=0;tick<45*hz;tick++) {
    sim.advance(dt,push);sim.snapshot(s);
    closest=Math.min(closest,distance(s.position,target.position));
    if (s.warning || s.recoveries) assert.fail(JSON.stringify({input:'Shift to pulse',tick,s}));
  }
  // The probe reports clearance from the surface, not centre distance.
  const gap=closest-target.radius;
  assert.ok(Math.abs(gap-2.3735)<.1,'closest surface clearance '+gap);
  t.diagnostic('closest centre distance: '+closest+' u');
});

test('S03 one low orbit and a controlled landing have no warnings',()=>{
  const b=body('blue'), r=b.radius+1;
  const sim=launch({position:b.position.map((v,i)=>i===0?v+r:v),velocity:[0,0,-Math.sqrt(b.mu/r)]});
  const period=2*Math.PI*Math.sqrt(r*r*r/b.mu), s=sim.snapshot();
  const land=()=>({mode:'guided',burn:true,maneuver:{kind:'land',id:b.id,height:1,direction:1}});
  for (let tick=0;tick<(period+8)*hz && !s.landed;tick++) {
    sim.advance(dt,tick<period*hz ? undefined : land);sim.snapshot(s);
    if (s.warning || s.recoveries) assert.fail(JSON.stringify({input:tick<period*hz?'coast':'G',tick,s}));
  }
  assert.equal(s.landed,b.id);
});

test('S03 immediate braking is unsafe during a fast terminal approach',()=>{
  const target={...body('blue'),position:[0,0,0]};
  const sim=launch({bodies:[target],position:[0,0,target.radius+4],velocity:[0,0,-20]});
  sim.advance(dt);
  assert.equal(sim.snapshot().warning?.urgent,true);
  sim.advance(.4,brake);
  assert.equal(sim.snapshot().recoveries,1);
  assert.equal(sim.snapshot().warning,null);
});
