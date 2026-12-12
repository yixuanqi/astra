import test from 'node:test';
import {resolutionGovernor} from '../src/quality.mjs';
import assert from 'node:assert/strict';
import {createRig,createCabin} from '../src/camera.mjs';
import {createFlightSession} from '../src/flight.mjs';
test('look, magnification, cockpit and follow never feed back into flight',()=>{
  const rig = createRig(), sim = createFlightSession();
  rig.resize(1366,768);
  const s = sim.snapshot();
  rig.update(s,0,true);
  rig.look(1,.5);
  rig.magnify(.4);
  rig.update(s,.016,true);
  assert.ok(rig.looking && rig.camera.fov<30);
  rig.changeView();
  assert.ok(rig.cockpit && !rig.looking);
  rig.update(s,.016,true);
  assert.deepEqual(s,sim.snapshot());
  assert.ok(rig.camera.quaternion.equals(rig.camera.quaternion.clone().identity()));
  rig.changeView();
  rig.update(s,0,true);
  sim.advance(.4,()=>({yaw:1}));
  const turn = sim.snapshot();
  rig.update(turn,.016,true);
  assert.ok(Math.abs(rig.camera.quaternion.y)<Math.abs(turn.quaternion[1]));
  rig.update(turn,.016,false);
  assert.deepEqual(rig.camera.quaternion.toArray(),turn.quaternion);
  createCabin().dispose();
});
test('resolution cuts under sustained load, requires stable recovery and backs off after a failed trial',()=>{
  const g = resolutionGovernor(16,.62);
  function frames(n,ms) {
    let scale;
    for(let i=0;i<n;i++) scale = g.sample(ms);
    return scale;
  }
  assert.equal(g.sample(120),1);
  assert.equal(frames(105,16),1);
  assert.equal(frames(60,30),.88);
  assert.equal(frames(3*113,16),.88);
  assert.ok(frames(113,16)>.88);
  const reduced = frames(60,30);
  assert.ok(reduced<.88);
  assert.equal(frames(7*113,16),reduced);
  assert.ok(frames(113,16)>reduced);
  assert.equal(frames(600,30),.62);
  g.reset();
  assert.equal(g.sample(16),1);
  // About 52 FPS on a nominal 60 Hz device should trigger a reduction.
  const desktop = resolutionGovernor(1000/60,.62);
  for (let i=0;i<94;i++) desktop.sample(19);
  assert.equal(desktop.sample(19),.88);
});
