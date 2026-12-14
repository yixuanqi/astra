import test from 'node:test';
import assert from 'node:assert/strict';
import {flightGalaxy,flightSystems,sector,systemAt} from '../src/catalog.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {readTransit,transitPlan} from '../src/transit.mjs';
import {flightConfig} from '../src/tuning.mjs';

const [home]=flightSystems;
const distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
const upgraded={has:code=>['A4','C4','N4'].includes(code)};
function fly(sim,target,gear){
  const start=sim.snapshot(),origin=systemAt(start.position);
  const plan=transitPlan(start,target,gear),command={mode:'explore',maneuver:plan};
  const reading=readTransit(flightGalaxy,start,plan),eta=reading.eta;
  const context=origin.id+' to '+target.id;
  assert.equal(reading.blocked,'',context);
  let [x,y,z]=start.position,peakStep=0,peakSpeed=0;
  function input(tick,s){
    const p=s.position;
    peakStep=Math.max(peakStep,Math.hypot(p[0]-x,p[1]-y,p[2]-z));
    [x,y,z]=p;
    peakSpeed=Math.max(peakSpeed,Math.hypot(...s.velocity));
    if(s.warning||s.recoveries||s.recoveryFailed)assert.fail(context+' at tick '+tick);
    return command;
  }
  for(let frame=0;frame<4*(eta+3);frame++){
    sim.advance(.25,input);
    const state=sim.snapshot(),system=systemAt(state.position);
    assert.ok(system===origin||system===target||system===home,context+' crossed '+system.id);
    assert.equal(state.recoveries,0,context);
    readTransit(flightGalaxy,state,plan,reading);
    assert.equal(reading.blocked,'',context);
    if(!reading.arrived)continue;
    const elapsed=(state.tick-start.tick)/flightConfig.stepHz;
    assert.ok(Math.abs(elapsed-eta)<2,context);
    assert.ok(Math.abs(peakSpeed-plan.limits.speed)<.1,context);
    assert.ok(peakStep<=plan.limits.speed/flightConfig.stepHz+1e-7,context);
    assert.ok(reading.speed<=plan.limits.settle,context);
    assert.ok(distance(state.position,target.position)<=plan.limits.radius,context);
    assert.equal(system,target,context);
    return;
  }
  assert.fail('Transit did not settle at '+target.id);
}

test('all 12 generated berths capture from launch, with the longest crossing and return in one session',()=>{
  let farthest=0,from,to;
  for(const a of sector.systems)for(const b of sector.systems){
    const span=distance(a.position,b.position);
    if(span>farthest){farthest=span;from=a;to=b}
  }
  assert.ok(farthest>25000);
  for(const target of sector.systems){
    const sim=createFlightSession({...flightConfig,bodies:flightGalaxy});
    fly(sim,target);
    if(target===from){
      fly(sim,to,upgraded);
      fly(sim,home,upgraded);
    }
  }
});

// Removing the optimization tag keeps all masses, coordinates and the
// 600 u gravity cutoff intact while forcing the unfiltered integrator.
const reference=flightGalaxy.map(({generated,...body})=>body);
test('boundary and prediction probes leave cached gravity identical to full integration on all three axes',()=>{
  const star=sector.bodies[0];
  for(let axis=0;axis<3;axis++){
    // 856.05 u initially keeps the star just beyond the cache. Crossing
    // 256 u along this axis puts it inside its gravity shell on the same step.
    const position=star.position.slice(),velocity=[0,0,0];
    position[axis]+=856.05;
    velocity[axis]=-12;
    const full=createFlightSession({...flightConfig,bodies:reference,position,velocity});
    const live=createFlightSession({...flightConfig,bodies:flightGalaxy,position,velocity});
    function advance(seconds){
      live.advance(seconds);
      full.advance(seconds);
      assert.deepEqual(live.snapshot(),full.snapshot());
      return distance(star.position,live.snapshot().position);
    }
    assert.ok(advance(21.30)>600);
    // Only the cached session looks ahead. Its shared scratch space may
    // now point at a different neighbourhood than the actual vehicle.
    const forecast=live.predict(30);
    assert.ok(advance(.05)<600);
    assert.ok(advance(12)<480);
    advance(17.95);
    assert.deepEqual(live.snapshot(),forecast);
    assert.equal(live.snapshot().recoveries,0);
  }
});

test('a single custom step through an uncached giant still finds the same first pressure contact',()=>{
  const giant=sector.bodies.find(b=>b.id===sector.systems[0].planet);
  const position=giant.position.slice();
  position[0]+=930;
  function sweep(bodies){
    // The uncapped numerical session covers more than one cell per tick.
    const sim=createFlightSession({bodies,position,velocity:[-1200*flightConfig.stepHz,0,0]});
    sim.advance(1/flightConfig.stepHz);
    return sim.snapshot();
  }
  const live=sweep(flightGalaxy),full=sweep(reference);
  assert.equal(live.contact?.bodyId,giant.id);
  assert.equal(live.contact.kind,'pressure');
  assert.equal(live.recoveries,1);
  assert.deepEqual(live.contact,full.contact);
  assert.deepEqual(live.position,full.position);
  assert.deepEqual(live.velocity,full.velocity);
});
