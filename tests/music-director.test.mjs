import test from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera} from 'three';
import {createMusicDirector} from '../src/music-director.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createTracking} from '../src/orbit.mjs';
import {createRig} from '../src/camera.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {bodies} from '../src/catalog.mjs';

function follow(id,kind,hz) {
  const sim=createFlightSession({...flightConfig,bodies}), rig=createRig(bodies);
  const track=createTracking(bodies), director=createMusicDirector(bodies);
  const command={mode:'guided',burn:true,maneuver:{id,kind,height:4,direction:1}};
  const pilot=(_,s)=>{track(s,command);return command;};
  const state=sim.snapshot(), phases=[], events={};
  rig.resize(hz===60?390:1440,hz===60?844:900);
  const seconds=id==='ochre'?102:45;
  for (let i=0;i<=seconds*hz;i++) {
    if (i) sim.advance(1/hz,pilot);
    sim.snapshot(state);
    rig.update(state,1/hz,true);
    const shot=director.update(state,rig.camera);
    if (shot.id===id && shot.phase!==phases.at(-1)) {
      phases.push(shot.phase);
      events[shot.phase]=state.tick/flightConfig.stepHz;
    }
    if (state.landed) break;
  }
  assert.equal(state.recoveries,0);
  assert.equal(state.landed,kind==='land'?id:null);
  assert.deepEqual(phases,['distant','approach','reveal','near',...(kind==='land'?['surface']:[])]);
  assert.ok(events.near>=events.reveal+4.99);
  return events.reveal;
}
test('B1 powered landings and ring insertion include a single reveal at 30/60/120 Hz',()=>{
  for (const id of ['blue','drift','rings','ochre']) {
    const times=[30,60,120].map(hz=>follow(id,id==='rings'?'orbit':'land',hz));
    assert.ok(Math.max(...times)-Math.min(...times)<.6,JSON.stringify({id,times}));
  }
});

const blue={id:'blue',radius:10,position:[0,0,-90]};
function scene(catalog=[blue]) {
  const camera=new PerspectiveCamera(56,16/9);
  const s={position:[0,0,0],velocity:[0,0,0],time:0,records:[],recoveries:0};
  const director=createMusicDirector(catalog);
  const step=(time,rover)=>{
    s.time=time;
    camera.position.fromArray(s.position);
    return director.update(s,camera,rover);
  };
  return {camera,s,director,step};
}
test('zoom changes angular coverage, not approach speed or discovery',()=>{
  const {step,camera,s}=scene();
  const begin=step(0);
  assert.equal(begin.phase,'distant');
  camera.fov*=.32;
  const zoom=step(.1);
  assert.equal(zoom.phase,'distant');
  assert.ok(zoom.coverage>.7 && Math.abs(zoom.coverage*.32-begin.coverage)<1e-8);
  s.velocity=[1,2,-2];
  const approach=step(.4);
  assert.equal(approach.approach,2);
  assert.equal(approach.phase,'approach');
  assert.deepEqual(s.velocity,[1,2,-2]);
  s.records.push({id:'blue'});
  s.position[2]=-50;
  assert.equal(step(4).phase,'reveal');
  assert.equal(step(5).revisit,false);
  s.velocity.fill(0);
  for (let t=6;t<1800;t+=.25) {
    camera.fov=t%2<1?18:105;
    const shot=step(t);
    assert.equal(shot.phase,t<9?'reveal':'near');
    assert.equal(shot.revisit,false);
  }
});
test('the visible body wins after a dwell, a smaller occluded body cannot win',()=>{
  const hole={id:'hole',position:[78,0,-134],radius:5};
  const {step,camera}=scene([blue,hole]);
  assert.equal(step(0).id,'blue');
  camera.lookAt(...hole.position);
  assert.equal(step(.02).id,'blue');
  camera.lookAt(...blue.position);
  assert.equal(step(.14).id,'blue');
  camera.lookAt(...hole.position);
  assert.equal(step(.17).id,'blue');
  assert.equal(step(.66).id,'hole');
  assert.equal(scene([blue,{id:'star',position:[0,0,-30],radius:2}]).step(0).id,null);
});
test('a recentering sweep after departure does not steal the returning theme',()=>{
  const hole={id:'hole',position:[114,0,-100],radius:5};
  const {camera,step}=scene([blue,hole]);
  assert.equal(step(0).id,'blue');
  camera.lookAt(0,0,100);
  step(.1);
  assert.equal(step(1.9).phase,'space');
  camera.lookAt(...hole.position);
  assert.equal(step(2).id,null);
  assert.equal(step(2.14).id,null);
  camera.lookAt(...blue.position);
  assert.equal(step(2.2).id,'blue');
  camera.lookAt(0,0,100);
  step(3);
  assert.equal(step(5).phase,'space');
  camera.lookAt(...hole.position);
  assert.equal(step(5.2).id,null);
  assert.equal(step(5.7).id,'hole');
});

test('fast pass anticipates capture, quiet departure permits a subsequent visit',()=>{
  const {s,step}=scene([{id:'hole',position:[0,0,-105],radius:5}]);
  s.velocity[2]=-32;
  assert.equal(step(0).phase,'approach');
  s.position[2]=-(32*1.6);
  const reveal=step(1.6);
  assert.equal(reveal.phase,'reveal');
  assert.ok(reveal.coverage<.22 && !reveal.revisit);
  s.velocity[2]=3;
  step(1.7);
  assert.equal(step(2.2).phase,'depart');
  assert.equal(step(3.5).phase,'space');
  s.velocity[2]=-2;
  assert.equal(step(4).revisit,true);
});
test('a held orbit, rover travel, liftoff and recovery do not retrigger first contact',()=>{
  const {step,camera,s,director}=scene();
  s.position[2]=-70;
  s.records=[{id:'blue'}];
  assert.equal(step(0).revisit,true);
  camera.rotateY(Math.PI);
  assert.equal(step(6).phase,'near');
  assert.equal(step(600).phase,'near');
  s.landed='blue';
  assert.equal(step(610).phase,'surface');
  assert.equal(step(620,{id:'blue'}).phase,'surface');
  s.landed=null;
  assert.equal(step(621).phase,'near');
  s.recoveries++;
  s.position=[0,0,0];
  assert.equal(step(622).phase,'space');
  camera.lookAt(...blue.position);
  assert.equal(step(623).phase,'distant');
  director.reset();
  assert.equal(step(624).revisit,true);
});

test('looking back or a local rescue at the same radius holds the near cue until a real departure',()=>{
  const {s,camera,step}=scene();
  s.position[2]=-50;
  assert.equal(step(0).phase,'reveal');
  camera.rotateY(Math.PI);
  step(1);
  assert.equal(step(4).phase,'space');
  camera.rotateY(Math.PI);
  assert.equal(step(5).phase,'near');
  s.recoveries++;
  assert.equal(step(6).phase,'near');
  s.velocity[2]=.12;
  step(8);
  assert.equal(step(8.6).phase,'depart');
  s.position[2]=-20;
  assert.equal(step(10).phase,'space');
  s.position[2]=-50;
  s.velocity[2]=-2;
  const next=step(25);
  assert.equal(next.phase,'reveal');
  assert.equal(next.revisit,true);
});
