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
test('speed changes briefly widen and compress the view, then leave steady coasting unchanged',()=>{
  const traces = [];
  for (const hz of [30,60,120]) {
    const rig = createRig(), s = createFlightSession().snapshot();
    rig.resize(1366,768);
    s.velocity.fill(0);
    rig.update(s,0,true);
    const base = rig.chase.position.length();
    const trace = [];
    let steadySpeed = 0;
    for (let i=1;i<=hz*16;i++) {
      const t = i/hz;
      s.velocity[0] = Math.max(0,Math.min(t*11,32,32-(t-9)*13));
      // Compare to the existing quarter-second speed response without a transient.
      steadySpeed += (s.velocity[0]-steadySpeed)*(1-Math.exp(-4/hz));
      rig.update(s,1/hz,true);
      const fov = rig.camera.fov;
      const pulse = fov-(56+10*steadySpeed/32);
      assert.ok(Math.abs(pulse)<1.201);
      assert.ok(fov>=56 && fov<67.2);
      assert.ok(Math.abs(rig.chase.position.length()/base-(1+.015*(fov-56)))<.00002);
      if (i%(hz/2)===0) trace.push(fov);
      if (t===2) {
        assert.ok(pulse>.7);
        rig.center();
        rig.update(s,0,true);
        assert.equal(rig.camera.fov,fov);
        assert.deepEqual(rig.ray(0,0),[0,0,-1]);
      }
      if (t===9) assert.ok(Math.abs(fov-66)<.002);
      if (t===10.5) assert.ok(pulse<-.7);
    }
    assert.ok(Math.abs(rig.camera.fov-56)<.002);
    traces.push(trace);
  }
  for (const trace of traces) trace.forEach((value,i)=>assert.ok(Math.abs(traces[0][i]-value)<.1));
});
test('throttle, change of direction, rescue and restoring motion never manufacture acceleration',()=>{
  const rig = createRig(), s = createFlightSession().snapshot();
  rig.resize(1366,768);
  s.velocity = [0,0,-16];
  rig.update(s,0,true);
  const range = rig.chase.position.length();
  s.velocity = [-16,0,0];
  s.throttle = 1;
  rig.update(s,.1,true);
  assert.equal(rig.camera.fov,61);
  assert.equal(rig.chase.position.length(),range);
  s.recoveries++;
  s.velocity = [0,0,32];
  rig.update(s,.1,true);
  assert.equal(rig.camera.fov,66);
  for (const [motion,photo] of [[false,false],[true,true]]) {
    rig.update(s,.1,motion,photo);
    assert.equal(rig.camera.fov,56);
    assert.ok(rig.chase.position.length()<range);
    s.velocity = [0,16,0];
    rig.update(s,.1,true);
    assert.equal(rig.camera.fov,61);
    assert.equal(rig.chase.position.length(),range);
  }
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
