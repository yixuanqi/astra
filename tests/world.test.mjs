import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera,Vector3} from 'three';
import {bodies,sceneryQuality} from '../src/catalog.mjs';
import {createWorld} from '../src/world.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig} from '../src/tuning.mjs';

test('six rigid translations preserve every within-group separation and the offline layout comparison',()=>{
  const doc=file=>readFileSync(new URL('../docs/v040/'+file,import.meta.url),'utf8');
  const layout=JSON.parse(doc('layout.json'));
  const base=JSON.parse(doc('baseline.json'));
  const chart=doc('layout.html');
  assert.ok(chart.includes('const start='+JSON.stringify(base.positions)+';'));
  assert.ok(chart.includes('const end='+JSON.stringify(layout.positions)+';'));
  assert.deepEqual(Object.fromEntries(bodies.map(b=>[b.id,b.position])),layout.positions);
  assert.equal(Object.keys(layout.groups).length,6);
  const byId=new Map(bodies.map(b=>[b.id,b]));
  const diff=(a,b)=>a.map((x,j)=>x-b[j]);
  for(const [key,ids] of Object.entries(layout.groups)) {
    assert.deepEqual(bodies.filter(b=>b.group===key).map(b=>b.id),ids);
    for(const id of ids) {
      assert.deepEqual(diff(byId.get(id).position,byId.get(key).position),
        diff(base.positions[id],base.positions[key]));
    }
    for(const other of Object.keys(layout.groups)) if(other!==key) {
      const distance=Math.hypot(...diff(byId.get(key).position,byId.get(other).position));
      assert.ok(distance>800,key+' vs '+other);
    }
  }
});

test('approach reuses both angular detail levels, retains near-surface precision and frees both geometries', () => {
  const world = createWorld(bodies);
  const camera = new PerspectiveCamera(56,16/9,.006,8000);
  const renderer = {getDrawingBufferSize:size=>size.set(768,432)};
  const ice = bodies.find(b=>b.kind==='rogue');
  const globe = world.scene.getObjectByName(ice.id);
  const center = new Vector3().fromArray(ice.position);
  const glints = world.scene.getObjectByName('unresolved');
  const index = bodies.filter(b=>b.radius>0).indexOf(ice);
  function draw(distance) {
    camera.position.set(0,0,distance).add(center);
    world.update(1,{position:camera.position.toArray()},'high',true,camera);
    world.scene.onBeforeRender(renderer,world.scene,camera);
    assert.ok(Math.abs(glints.geometry.attributes.position.getZ(index)+distance)<.001);
    assert.ok(Math.abs(globe.material.uniforms.uEye.value.z-distance)<1e-10);
    return globe.geometry;
  }
  const high = draw(ice.radius+.0401);
  const low = draw(6000);
  assert.ok(low.index.count<high.index.count/4);
  assert.equal(draw(ice.radius+.04),high);
  assert.equal(draw(6000),low);
  let releases=0;
  for (const geometry of [low,high]) geometry.addEventListener('dispose',()=>releases++);
  world.dispose();
  assert.equal(releases,2);
});

test('skid contact wakes the particle batch and a manual return clears it', () => {
  const world = createWorld(bodies);
  const batch = world.scene.getObjectByName('encounter');
  for (const body of bodies.filter(b=>b.kind==='ocean'||b.kind==='rogue')) {
    const position = [...body.position];
    position[1] += body.radius+.041;
    const session = createFlightSession({...flightConfig,bodies,position,velocity:[1.2,-.18,0]});
    session.advance(.18);
    const slide = session.snapshot();
    assert.equal(slide.sliding,body.id);
    world.update(.18,slide,'high');
    assert.ok(batch.geometry.drawRange.count>0);
    assert.equal(batch.material.uniforms.uContact.value.w,body.kind==='rogue' ? 1 : 0);
    session.recover();
    world.update(.18,session.snapshot(),'low');
    assert.equal(batch.geometry.drawRange.count,0);
  }
  world.dispose();
});

test('shared catalog retains the old journal IDs and each object is reachable and scannable', () => {
  const ids = new Set(bodies.map(body => body.id));
  assert.equal(ids.size,bodies.length);
  for (const id of ['blue','belt','hole','rings','pulse','veil','dawn','dusk','drift']) assert(ids.has(id));
  for (const body of bodies) {
    assert.ok(body.position.length === 3 && body.position.every(Number.isFinite));
    assert.ok(body.name && body.note && body.phenomenon);
    assert.ok(body.radius >= 0 && body.mu >= 0 && body.scanRange > body.radius);
    if (body.companion) assert.ok(ids.has(body.companion));
    if (body.parent) assert.ok(ids.has(body.parent));
    const position = [...body.position];
    position[2] += body.radius+8;
    const session = createFlightSession({...flightConfig,bodies,position});
    session.advance(.8,() => ({scan:true}));
    assert.deepEqual(session.snapshot().discoveries,[body.id],body.id);
  }
});

test('cloud traversal is continuous, while a solid companion really intercepts a scan', () => {
  const cloud = bodies.find(body => body.kind === 'nebula');
  const position = [...cloud.position];
  position[2] += 60;
  const session = createFlightSession({...flightConfig,bodies,position,velocity:[0,0,-30]});
  session.advance(4);
  assert.equal(session.snapshot().recoveries,0);
  assert.ok(session.snapshot().position[2] < cloud.position[2] - cloud.visualRadius);

  const stars = bodies.filter(body => body.kind === 'star');
  const [a,b] = stars;
  const behind = a.position.map((x,i) => x + (x-b.position[i])*.5);
  const pose = {position:behind,quaternion:[0,-.5,0,Math.sqrt(.75)]};
  const blocked = createFlightSession({...pose,bodies:[{...a,scanRange:0},b]});
  const clear = createFlightSession({...pose,bodies:[b]});
  blocked.advance(.8,() => ({scan:true}));
  clear.advance(.8,() => ({scan:true}));
  assert.deepEqual(clear.snapshot().discoveries,[b.id]);
  assert.deepEqual(blocked.snapshot().discoveries,[]);
});

test('quality and motion updates reuse scenery resources and release each exactly once', () => {
  const world = createWorld(bodies);
  const {scene} = world;
  for (const body of bodies) {
    if (body.kind !== 'lens') assert.ok(scene.getObjectByName(body.id));
  }
  function resources() {
    const set = new Set();
    scene.traverse(object => {
      if (object.geometry) set.add(object.geometry);
      if (object.material) set.add(object.material);
      if (object.material?.uniforms?.uField) set.add(object.material.uniforms.uField.value);
      if (object.isInstancedMesh) set.add(object);
    });
    return set;
  }
  const before = resources();
  const state = {velocity:[13,0,19]};
  const motes = scene.getObjectByName('parallax');
  const magnetic = scene.getObjectByName('pulse').children.find(o => o.isGroup);
  const {period} = bodies.find(body => body.kind === 'pulsar');
  world.update(0,state);
  const start = magnetic.quaternion.clone();
  world.update(period/2,state);
  assert.ok(magnetic.quaternion.angleTo(start)>3);
  world.update(period,state);
  assert.ok(magnetic.quaternion.angleTo(start)<1e-6);
  for (let i=0;i<7200;i++) world.update(i/60,state,i%2 ? 'high':'low');
  assert.equal(motes.geometry.instanceCount,sceneryQuality.high.streaks);
  assert.deepEqual(motes.material.uniforms.uVelocity.value.toArray(),state.velocity);
  world.update(120,state,'low',false);
  assert.equal(motes.geometry.instanceCount,sceneryQuality.low.streaks);
  assert.equal(motes.material.uniforms.uVelocity.value.length(),0);
  const after = resources();
  assert.equal(before.size,after.size);
  for (const r of before) assert.ok(after.has(r));
  const released = new Set();
  for (const r of before) r.addEventListener('dispose',() => {
    assert.ok(!released.has(r));
    released.add(r);
  });
  world.dispose();
  assert.equal(released.size,before.size);
  assert.equal(scene.children.length,0);
});
