import assert from 'node:assert/strict';
import test from 'node:test';
import {bodies} from '../src/catalog.mjs';
import {createEnvironment} from '../src/environment.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createTiming,timingMeasurement} from '../src/timing.mjs';
import {flightConfig} from '../src/tuning.mjs';

const pulse=bodies.find(b=>b.id==='pulse'),env=createEnvironment(bodies);
const hz=flightConfig.stepHz;
function pose(t,x,y=0,v=0){
  const position=pulse.position.map((p,i)=>p+[x,y,0][i]);
  return {position,velocity:[v,0,0],tick:Math.round(t*hz),recoveries:0,environment:env.sample(position,t)};
}
function acquire(clock,start,x,step=12){
  assert.equal(clock.begin(pose(start,x)),true);
  const events=[];
  for(let t=0;t<hz*11&&clock.active;t+=step){
    const event=clock.sample(pose(start+t/hz,x));
    if(event)events.push(event);
  }
  return events;
}
function pair(step=12){
  const clock=createTiming();
  assert.deepEqual(acquire(clock,0,120,step),['peak','A']);
  assert.deepEqual(acquire(clock,10,100,step),['peak','B']);
  return clock;
}
function finish(clock){
  const n=clock.error/50;
  for(let i=0;i<Math.abs(n);i++)clock.tune(-Math.sign(n));
  return clock.calibrate(pose(21,100));
}
test('P2 requires a real received signal and two consecutive peaks at low speed',()=>{
  const clock=createTiming();
  assert.equal(clock.begin(pose(0,185)),false);
  assert.equal(clock.begin({...pose(0,120),landed:'blue'}),false);
  assert.equal(clock.begin({...pose(0,120),warning:{}}),false);
  assert.equal(clock.begin(pose(0,120,0,.51)),false);
  assert.ok(clock.begin(pose(0,120)));
  for(let i=0;i<12;i++)assert.equal(clock.sample(pose(i*.1,120)),undefined);
  assert.equal(clock.sample(pose(1.2,120)),'peak');
  assert.equal(clock.sample(pose(1.2,120)),undefined);
  assert.equal(clock.sample(pose(1.3,120,0,1)),'lost');
  assert.equal(clock.peaks,0);
  assert.ok(clock.begin(pose(2,120)));
  assert.equal(clock.sample(pose(3,120)),'lost');
  assert.ok(clock.begin(pose(4,120)));
  assert.equal(clock.sample(pose(4.1,100)),'lost');
  assert.ok(clock.begin(pose(5,120)));
  assert.equal(clock.sample({...pose(5.1,120),environment:{pulse:0}}),'lost');
  assert.ok(!clock.a);
});
test('P2 refuses overlapping or equal-radius stations and clears unfinished fixes on recovery',()=>{
  const clock=createTiming();
  acquire(clock,0,120);
  assert.equal(clock.read(pose(7,115)).reason,'near');
  assert.equal(clock.begin(pose(7,115)),false);
  assert.equal(clock.read(pose(10,0,120)).reason,'radial');
  assert.equal(clock.begin(pose(10,0,120)),false);
  assert.equal(clock.begin(pose(10,108)),true);
  clock.stop();
  assert.ok(clock.a);
  assert.equal(clock.sample({...pose(11,108),recoveries:1}),'reset');
  assert.ok(!clock.a);
  acquire(clock,12,108);
  assert.equal(clock.sample(pose(1,123)),'reset');
  assert.ok(!clock.a);
});
test('P2 separates path delay from absolute clock error and requires manual correction',()=>{
  const clock=pair(),s=pose(21,100);
  assert.equal(clock.a.cycle,1);
  assert.equal(clock.b.cycle,3);
  assert.ok(Math.abs(clock.delay+.2)<1e-9);
  assert.equal(clock.calibrate(s),null);
  for(let i=0;i<10;i++)clock.tune(1);
  assert.equal(clock.correction,350);
  assert.equal(clock.calibrate(s),null);
  const saved=finish(clock);
  assert.equal(saved.distance,20);
  assert.equal(saved.correction,-.2);
  assert.ok(Math.abs(saved.a.arrival+saved.correction-6)<1e-9);
  assert.ok(Math.abs(saved.b.arrival+saved.correction-15.4)<1e-9);
  assert.equal(clock.calibrate({...s,recoveries:1}),null);
  assert.deepEqual(finish(pair(1)),saved);
  assert.deepEqual(finish(pair(11)),saved);
  const later=clock.read(pose(22,160),saved.a);
  assert.equal(later.lag,.4);
  assert.ok(later.next>0&&later.next<=pulse.period);
});
test('P2 interpolates reception on a moving ship and handles both signs of differential delay',()=>{
  const clock=createTiming();
  clock.begin(pose(0,90));
  for(let i=1;i<95&&clock.active;i++)clock.sample(pose(i*.1,90+i*.03,0,.3));
  // r = 90 + .3t and t = P + r/100.
  const t=(pulse.period+.9)/.997;
  assert.ok(Math.abs(clock.a.position[0]-pulse.position[0]-90-.3*t)<1e-8);
  acquire(clock,11,155);
  assert.ok(clock.delay>.6);
  assert.ok(finish(clock));
});
test('P2 reload rechecks both positions, emission times, delays and calibration',()=>{
  const r=finish(pair());
  assert.deepEqual(timingMeasurement({...JSON.parse(JSON.stringify(r)),points:999}),r);
  assert.ok(Object.isFrozen(r.a.position));
  for(const bad of [
    null,{}, {...r,id:'blue'},{...r,tick:1},{...r,distance:0},{...r,delay:0},{...r,correction:.1},
    {...r,a:{...r.a,position:[1,null,1]}},{...r,b:r.a},{...r,a:null},
    {...r,b:{...r.b,cycle:2}},{...r,b:{...r.b,arrival:r.b.arrival+.01}},
    {...r,b:{...r.b,position:pose(0,200).position,arrival:r.b.arrival+1}},
  ])assert.equal(timingMeasurement(bad),null);
});
test('P2 records a continuous coast, burn and braking run at 10 and 60 fps',()=>{
  for(const fps of [10,60]){
    const position=[...pulse.position];position[2]+=120;
    const sim=createFlightSession({...flightConfig,bodies,position,velocity:[0,0,0]});
    const clock=createTiming();
    function fly(seconds,control){
      for(let i=0;i<seconds*fps;i++){
        sim.advance(1/fps,()=>control);
        clock.sample(sim.snapshot());
      }
    }
    assert.ok(clock.begin(sim.snapshot()));
    fly(10,{brake:true});
    assert.ok(clock.a);
    assert.equal(clock.begin(sim.snapshot()),false);
    fly(2.7,{throttle:1});
    assert.equal(clock.read(sim.snapshot()).reason,'speed');
    fly(1.6,{brake:true});
    assert.ok(clock.begin(sim.snapshot()));
    fly(10,{brake:true});
    assert.ok(clock.b);
    for(let i=0;i<7&&clock.error;i++)clock.tune(-Math.sign(clock.error));
    const record=clock.calibrate(sim.snapshot());
    assert.ok(record.distance>12&&record.delay<-.12);
    assert.equal(sim.snapshot().recoveries,0);
  }
});
