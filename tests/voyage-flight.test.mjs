import test from 'node:test';
import assert from 'node:assert/strict';
import {galaxy,systems} from '../src/catalog.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {transitLimits,transitProfile,transitPlan,readTransit} from '../src/transit.mjs';

const [home,red,white]=systems,dt=1/flightConfig.stepHz;
const all=new Set(['A4','C4','N4']);
const flight=from=>createFlightSession({...flightConfig,bodies:galaxy,position:from.position});
const speed=s=>Math.hypot(...s.velocity);
const gap=(p,q)=>Math.hypot(...p.map((n,i)=>n-q[i]));
const command=(sim,target,gear)=>({mode:'explore',maneuver:transitPlan(sim.snapshot(),target,gear)});

test('departure captures equipped parts once and an orphaned N4 cannot raise the cap',()=>{
  assert.equal(transitProfile(),transitLimits);
  for(const gear of [[],['A4'],['C4']]){
    const installed=new Set([...gear,'N4']);
    assert.equal(transitProfile(installed).speed,240);
  }
  const crew=new Set(['A4']),sim=flight(home),first=command(sim,red,crew);
  crew.add('C4').add('N4');
  const next=command(sim,red,crew);
  assert.deepEqual(first.maneuver.limits,{...transitLimits,accel:120});
  assert.deepEqual(next.maneuver.limits,{...transitLimits,accel:120,brake:80,speed:320});
  assert.ok(Object.isFrozen(next.maneuver.limits));
  assert.ok(Math.abs(speed(sim.predict(4,()=>first))-240)<1e-6);
  assert.ok(Math.abs(speed(sim.predict(4,()=>next))-320)<1e-6);
  assert.deepEqual(sim.predict(4,()=>({...next,mode:'manual'})),sim.predict(4,()=>({mode:'manual'})));
});

// Measure on the exact tick that navigation would drop the active plan.
function run(from,to,gear){
  const sim=flight(from),cmd=command(sim,to,gear),plan=cmd.maneuver;
  const reading=readTransit(galaxy,sim.snapshot(),plan),eta=reading.eta;
  const phases=new Set();
  let arrival,peak=0,thrust=0,brake=0,last=from.position;
  for(let frame=0;frame<450&&!arrival;frame++){
    sim.advance(.1,(_,s)=>{
      if(arrival)return;
      assert.equal(s.recoveries,0);
      assert.equal(s.warning,null);
      readTransit(galaxy,s,plan,reading);
      assert.equal(reading.blocked,'');
      assert.ok(gap(last,s.position)<=plan.limits.speed*dt+1e-7);
      last=s.position.slice();
      phases.add(reading.phase);
      peak=Math.max(peak,reading.speed);
      brake=Math.max(brake,reading.brake);
      thrust=Math.max(thrust,Math.hypot(...s.engine));
      if(!reading.arrived)return cmd;
      arrival=s.tick*dt;
    });
  }
  assert.deepEqual([...phases],['accelerate','coast','brake','arrived']);
  assert.ok(Math.abs(arrival-eta)<.6);
  assert.ok(reading.remaining<.002&&reading.speed<=transitLimits.settle);
  assert.equal(reading.eta,0);
  assert.ok(Math.abs(peak-plan.limits.speed)<1e-6);
  assert.ok(Math.abs(thrust-plan.limits.accel)<1e-6);
  return {arrival,eta,brake,thrust,peak};
}

test('A4 changes thrust, C4 shortens braking and both work independently at 240 u/s',()=>{
  const basic=run(home,red),a=run(home,red,new Set(['A4'])),c=run(home,red,new Set(['C4']));
  const pair=run(home,red,new Set(['A4','C4']));
  for(const leg of [basic,a,c,pair])assert.ok(Math.abs(leg.peak-240)<1e-6);
  assert.ok(Math.abs(a.thrust-120)<1e-6&&Math.abs(c.thrust-84)<1e-6);
  assert.ok(Math.abs(a.brake-540)<1e-6&&Math.abs(c.brake-432)<1e-6);
  for(const leg of [a,c]){
    assert.ok(pair.arrival<leg.arrival&&leg.arrival<basic.arrival);
    assert.ok(pair.eta<leg.eta&&leg.eta<basic.eta);
  }
});

test('N4 reaches 320 u/s and shortens all twelve actual star-to-star flights',t=>{
  for(const from of systems)for(const to of systems){
    if(from===to)continue;
    const basic=run(from,to),fast=run(from,to,all);
    assert.ok(Math.abs(fast.peak-320)<1e-6);
    assert.ok(Math.abs(fast.brake-736)<1e-6);
    assert.ok(fast.arrival<.81*basic.arrival);
    t.diagnostic(from.id+' → '+to.id+' · '+basic.arrival.toFixed(3)+' s → '+fast.arrival.toFixed(3)+' s');
  }
});

test('N4 guided prediction, release, manual braking, replan and recovery keep normal controls',()=>{
  const sim=flight(home),cmd={...command(sim,white,all),mode:'guided',burn:true};
  const projection=sim.predict(6,()=>cmd);
  for(let i=0;i<180;i++)sim.advance(1/30,()=>cmd);
  const fast=sim.snapshot();
  assert.deepEqual(fast.position,projection.position);
  assert.ok(Math.abs(speed(fast)-320)<1e-6);
  for(const action of [{burn:false},{brake:true},{mode:'manual'},{lift:1}]){
    const next=sim.predict(dt,()=>({...cmd,...action}));
    assert.ok(!next.transit&&next.transitRelease);
    assert.ok(speed(next)>319&&speed(next)<320);
  }
  const coast=new Float64Array(51);
  assert.equal(sim.trajectory(coast,3),17);
  assert.ok(gap(coast.slice(-3),sim.predict(3).position)<1e-7);
  assert.ok(speed(sim.predict(3))<=flightConfig.cruiseSpeed+1e-6);
  assert.equal(speed(sim.predict(6,()=>({brake:true}))),0);
  const back=command(sim,home,all);
  assert.ok(gap(fast.velocity,sim.predict(dt,()=>back).velocity)<1.001);
  const returned=sim.predict(20,()=>back);
  assert.equal(returned.recoveries,0);
  assert.ok(readTransit(galaxy,returned,back.maneuver).arrived);
  assert.ok(sim.safeAnchors().every(a=>speed(a)<=flightConfig.cruiseSpeed+1e-6));
  sim.recover();
  sim.advance(.25,()=>cmd);
  assert.equal(sim.snapshot().transit,false);
  assert.ok(speed(sim.snapshot())<1);
});

test('an N4 replan checks the full 736 u stop corridor before turning',()=>{
  const state={position:[0,0,0],velocity:[320,0,0]};
  const plan=transitPlan(state,{id:'far',position:[0,0,-3500]},all);
  const star={id:'star',position:[730,0,0],mu:5,radius:9,kind:'star'};
  const blocked=readTransit([star],state,plan);
  assert.equal(blocked.blocked,'star');
  assert.equal(blocked.limit,0);
  assert.equal(readTransit([star],{...state,velocity:[-320,0,0]},plan).blocked,'');
});
