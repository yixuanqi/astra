import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies} from '../src/catalog.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {createRover,roverConfig} from '../src/rover.mjs';
import {createVehicleMotion} from '../src/vehicle-motion.mjs';

const duration=Math.round(roverConfig.transferSeconds*flightConfig.stepHz);
const silent={lid:0,rail:0,turn:0,roll:0,water:false,transfer:false};

function session(id='blue',stride=1) {
  const body=bodies.find(b=>b.id===id),position=body.position.slice();
  position[1]+=body.radius;
  const car=createRover(bodies,()=>({getItem:()=>null}));
  const events=[];
  const audio=createVehicleMotion((name,level,pan=0)=>{
    assert.ok(level>0 && level<=1 && Math.abs(pan)<=1);
    events.push(name);
  });
  const motion=audio.update(null);
  car.deploy({landed:id,position,forward:[1,0,0],tick:100});
  audio.update(car.state);
  const max={lid:0,rail:0,roll:0};
  function run(count,command) {
    for(let i=1;i<=count;i++) {
      car.step(command);
      if(i%stride && i!==count) continue;
      assert.equal(audio.update(car.state),motion);
      audio.update(car.state); // No new physics tick when redrawing.
      for(const key of Object.keys(max)) {
        assert.ok(motion[key]>=0 && motion[key]<=1);
        max[key]=Math.max(max[key],motion[key]);
      }
    }
  }
  return {motion,car,audio,max,events,run};
}

test('both directions follow hatch, full rail travel and the actual axle contacts at 10–120 Hz',()=>{
  for(const id of ['blue','drift','ochre']) for(const stride of [1,2,4,12]) {
    const {run,events,car,motion,max}=session(id,stride);
    run(duration);
    assert.deepEqual(events,['hatchOpen','railOut',id==='blue'?'waterTouch':id==='ochre'?'rockTouch':'iceTouch','axle','axle','railIn','hatchLock']);
    assert.deepEqual(motion,{...silent,water:id==='blue'});
    assert.ok(max.lid>.8 && max.rail>.8 && max.roll>.25);
    events.length=0;
    car.recall();
    run(duration+1);
    assert.deepEqual(events,['hatchOpen','railOut','board','axle','axle','railIn','hatchLock']);
    assert.deepEqual(motion,silent);
  }
});

test('reversing on the incline only plays the remaining strokes, skipping a dock drops them',()=>{
  const {run,events,car,motion}=session();
  run(duration/2);
  car.recall();
  run(duration/2);
  assert.deepEqual(events,['hatchOpen','railOut','railIn','hatchLock']);
  assert.deepEqual(motion,silent);

  const dock=session('drift');
  dock.run(duration);
  dock.car.dock();
  dock.run(100);
  assert.ok(dock.motion.rail>0);
  dock.events.length=0;
  dock.car.dock();
  dock.run(5);
  assert.deepEqual(dock.events,[]);
  assert.deepEqual(dock.motion,silent);
});

test('driving, braking and resetting never replay ramp, wheel or collision cues',()=>{
  const {run,events,car,audio,motion}=session();
  run(duration);
  events.length=0;
  run(20,{drive:1,turn:-1});
  assert.ok(motion.roll>0 && motion.turn===-1);
  run(30,{brake:true});
  assert.deepEqual(events,['roverStop']);
  run(220,{drive:-1});
  assert.equal(car.state.contact.kind,-1);
  assert.deepEqual(events,['roverStop','bump']);
  audio.reset();
  assert.deepEqual(motion,silent);
  audio.update(car.state);
  run(80,{drive:-1});
  assert.deepEqual(events,['roverStop','bump']);
});

test('enabling audio mid-stroke does not reconstruct past events',()=>{
  const {run,car,audio,events}=session();
  run(duration/2);
  events.length=0;
  audio.reset();
  audio.update(car.state);
  run(duration/2);
  assert.deepEqual(events,['waterTouch','axle','axle','railIn','hatchLock']);
});

test('long-range recall stays quiet through the scene cut and still plays the docking sequence',()=>{
  const {run,events,car,motion}=session('blue',4);
  run(duration);
  run(620,{drive:1,boost:true});
  events.length=0;
  car.dock();
  assert.equal(car.state.phase,'recall');
  run(Math.round(roverConfig.fadeSeconds*flightConfig.stepHz));
  assert.equal(car.state.phase,'dock');
  assert.deepEqual(events,[]);
  assert.deepEqual(motion,{...silent,water:true,transfer:true});
  run(duration);
  assert.deepEqual(events,['hatchOpen','railOut','board','axle','axle','railIn','hatchLock']);
  assert.deepEqual(motion,silent);
});
