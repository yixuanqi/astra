import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera,Vector3} from 'three';
import {bodies,sceneryQuality} from '../src/catalog.mjs';
import {createWorld} from '../src/world.mjs';
import {createSky} from '../src/sky.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig} from '../src/tuning.mjs';

test('six rigid translations preserve every within-group separation and the offline layout comparison',()=>{
  const doc=file=>readFileSync(new URL('../docs/v040/'+file,import.meta.url),'utf8');
  const layout=JSON.parse(doc('layout.json'));
  const base=JSON.parse(doc('baseline.json'));
  const chart=doc('layout.html');
  const raw=name=>JSON.parse(chart.match(new RegExp('const '+name+' = (\\[[^;]+\\]);'))[1]);
  assert.deepEqual(Object.fromEntries(raw('catalog').map(([id,,,p])=>[id,p])),base.current.positions);
  assert.deepEqual(raw('groups'),layout.groups.map(g=>[g.anchor,g.position,g.members]));
  assert.equal(base.reference,layout.base);
  assert.deepEqual(Object.fromEntries(bodies.map(b=>[b.id,b.position])),{...base.candidate.positions,ochre:[-1214,456,-1725]});
  assert.equal(layout.groups.length,6);
  const byId=new Map(bodies.map(b=>[b.id,b]));
  const diff=(a,b)=>a.map((x,j)=>x-b[j]);
  for(const {anchor:key,members:ids,position} of layout.groups) {
    assert.deepEqual(byId.get(key).position,position);
    assert.deepEqual(bodies.filter(b=>b.group===key).map(b=>b.id),ids);
    for(const id of ids) {
      assert.deepEqual(diff(byId.get(id).position,byId.get(key).position),
        diff(base.current.positions[id],base.current.positions[key]));
    }
    for(const {anchor:other} of layout.groups) if(other!==key) {
      const distance=Math.hypot(...diff(byId.get(key).position,byId.get(other).position));
      assert.equal(distance,Math.hypot(...diff(base.candidate.positions[key],base.candidate.positions[other])));
    }
  }
});

test('the B1 disk keeps its viewing angle and world-space basis through orbit and translation',()=>{
  const sky=createSky(), camera=new PerspectiveCamera();
  const legacy=JSON.parse(readFileSync(new URL('fixtures/catalog-a.json',import.meta.url))).find(b=>b.kind==='lens');
  const current=bodies.find(b=>b.kind==='lens');
  assert.ok(current.diskBasis);
  for(const lens of [legacy,current]) {
    const frame=[];
    const renderer={render(scene){
      const uniforms=scene.children[0].material.uniforms;
      frame.push(['uDiskRight','uDiskNormal','uDiskForward'].map(key=>uniforms[key].value.clone()));
    }};
    camera.position.set(0,0,0);
    sky.render(renderer,camera,0,lens);
    camera.position.set(-41,80,733);
    camera.lookAt(...lens.position);
    sky.render(renderer,camera,1,{...lens,position:[702,-283,73]});
    assert.deepEqual(frame[0],frame[1]);
    const [right,normal,forward]=frame[0];
    assert.ok(Math.abs(normal.dot(new Vector3(...lens.position).normalize())+Math.sin(lens.diskTilt))<1e-12);
    assert.ok(Math.abs(right.clone().cross(normal).dot(forward)-1)<1e-12);
  }
  sky.dispose();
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

test('CSS-pixel transitions are continuous across DPRs with a latched detail level',()=>{
  const camera = new PerspectiveCamera(56,16/9,.006,8000);
  const world = createWorld(bodies);
  const ice = bodies.find(b=>b.kind==='rogue');
  const mesh = world.scene.getObjectByName(ice.id);
  const level = mesh.material.uniforms.uDetail;
  const focal = 216*camera.projectionMatrix.elements[5];
  function view(diameter,ratio=1) {
    const d = ice.radius*Math.hypot(1,2*focal/diameter);
    camera.position.fromArray(ice.position);
    camera.position.z+=d;
    world.update(0,{},'high',false,camera);
    const renderer = {getPixelRatio:()=>ratio,getDrawingBufferSize:v=>v.set(768*ratio,432*ratio)};
    world.scene.onBeforeRender(renderer,world.scene,camera);
    return level.value.toArray().map(n=>+n.toFixed(6));
  }
  assert.deepEqual(view(1.9),[0,0]);
  assert.equal(mesh.visible,false);
  assert.deepEqual(view(3),[.5,0]);
  assert.deepEqual(view(3,2),[.5,0]);
  assert.equal(mesh.visible,true);
  assert.deepEqual(view(1.9),[0,0]);
  assert.equal(mesh.visible,true);
  assert.deepEqual(view(12),[1,.5]);
  const small=mesh.geometry;
  assert.deepEqual(view(14.1),[1,1]);
  assert.notEqual(mesh.geometry,small);
  assert.deepEqual(view(12),[1,.5]);
  assert.notEqual(mesh.geometry,small);
  assert.deepEqual(view(11.8),[1,.42525]);
  assert.equal(mesh.geometry,small);
  world.dispose();
});

test('a foreground disk blocks distant signals even outside the depth buffer',()=>{
  const stars=bodies.filter(b=>b.kind==='star');
  const world=createWorld(stars);
  const camera=new PerspectiveCamera(56,16/9,.006,8000);
  const renderer={getDrawingBufferSize:v=>v.set(768,432)};
  const light=world.scene.getObjectByName('unresolved').geometry.attributes.strength;
  const center=new Vector3(...stars[0].position);
  const span=new Vector3(...stars[1].position).sub(center).normalize();
  camera.position.copy(center).addScaledVector(span,-9100);
  world.scene.onBeforeRender(renderer,world.scene,camera);
  assert.ok(light.getX(0)>0 && light.getX(1)===0);
  camera.position.copy(center).addScaledVector(span,9100);
  world.scene.onBeforeRender(renderer,world.scene,camera);
  assert.ok(light.getX(1)>0);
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

test('travel scenery keeps its world coordinates through reversal, quality changes and landing',()=>{
  const camera=new PerspectiveCamera(56,16/9,.2,8000), world=createWorld(bodies);
  const at=name=>world.scene.getObjectByName(name);
  const clouds=at('filaments'), ice=at('ice-grains');
  const matrices=clouds.instanceMatrix.array.slice();
  const clusters=ice.geometry.attributes.position.array.slice();
  const near=at('parallax').material.uniforms, middle=at('midfield').material.uniforms;
  const state=Object.freeze({throttle:0,velocity:Object.freeze([0,0,19.5])});
  const view=(x,tier='high',motion=true)=>{
    camera.position.set(x,-271,826);
    world.update(10,state,tier,motion,camera);
    return [near,middle].map(u=>u.uCell.value.toArray());
  };
  const start=view(-1700);
  assert.equal(near.uGain.value,1);
  assert.deepEqual(middle.uVelocity.value.toArray(),state.velocity);
  assert.notDeepEqual(view(9000,'low'),start);
  assert.equal(at('midfield').geometry.instanceCount,sceneryQuality.low.midfield);
  assert.equal(clouds.material.uniforms.uSteps.value,sceneryQuality.low.wispSamples);
  assert.deepEqual(view(-1700,'high',false),start);
  assert.equal(near.uGain.value,0);
  assert.ok(middle.uGain.value>0 && middle.uGain.value<1);
  assert.equal(middle.uVelocity.value.length(),0);
  assert.deepEqual(view(-1700),start);
  assert.deepEqual(clouds.instanceMatrix.array,matrices);
  assert.deepEqual(ice.geometry.attributes.position.array,clusters);
  for(const body of bodies.filter(b=>['ocean','rock','rogue'].includes(b.kind))) {
    camera.position.fromArray(body.position);
    camera.position.y+=body.radius+.1;
    world.update(11,state,'low',true,camera);
    assert.equal(near.uGain.value,0);
    assert.equal(middle.uGain.value,0);
  }
  world.dispose();
});
