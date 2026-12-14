import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies} from '../src/catalog.mjs';
import {createReentry} from '../src/reentry.mjs';
import {flightConfig} from '../src/tuning.mjs';

const blue=bodies.find(b=>b.id==='blue');
const offset=d=>blue.position.map((v,i)=>i===2?v+d:v);
const before={velocity:[0,0,-9],position:offset(blue.radius+.16),quaternion:[0,0,0,1]};
const rescue=(d,kind='impact')=>({
  contact:{kind,bodyId:'blue'},position:offset(blue.radius+d),velocity:[0,0,.1],
  quaternion:[0,1,0,0],eventSeq:2,tick:120
});
function start(s,motion=true){
  const film=createReentry(bodies);
  film.remember(before);film.begin(s,motion);
  return film;
}
for(const [kind,d] of [['hard',2.5],['impact',74]]){
  test(kind+' rescue is a continuous view only, with a stable pause and a live endpoint',()=>{
    const s=rescue(d,kind),film=start(s);
    const first=film.pose(s);
    assert.equal(film.phase,'retreat');
    assert.deepEqual(first.position,before.position);
    assert.deepEqual(first.velocity,before.velocity);
    assert.deepEqual(first.quaternion,before.quaternion);
    let prev=first.position[2];
    for(let step=1;step<=flightConfig.stepHz*1.5;step++){
      s.tick++;s.position[2]+=.001;
      const truth=structuredClone(s);
      film.remember(s);
      const frame=film.pose(s);
      assert.deepEqual(film.pose(s),frame);
      assert.deepEqual(s,truth);
      assert.ok(frame.position[2]>=prev&&frame.position[2]-prev<d*.02);
      assert.ok(Math.abs(Math.hypot(...frame.quaternion)-1)<1e-9);
      if(frame.retreat)assert.ok(Math.abs(Math.hypot(...frame.forward)-1)<1e-9);
      prev=frame.position[2];
    }
    assert.equal(film.phase,'');
    assert.equal(film.pose(s),s);
  });
}
test('manual input, active guidance and a changed event immediately return the physical state',()=>{
  for(const reason of ['control','piloting','transit','eventSeq']){
    const s=rescue(30),film=start(s);
    s.tick+=4;
    if(reason!=='control')s[reason]=3;
    assert.equal(film.phase,'retreat');
    assert.equal(film.pose(s,reason==='control'),s);
    assert.equal(film.phase,'');
    assert.equal(film.pose(s),s);
  }
});
test('weak motion, a blocked chord and a distant source never fly the view through a planet',()=>{
  for(const [d,motion] of [[15,false],[-30,true],[195,true]]){
    const s=rescue(d),film=start(s,motion);
    assert.equal(film.phase,'fade');
    const frame=film.pose(s);
    assert.equal(frame.position,s.position);
    assert.ok(frame.retreatOpacity<.1);
    s.tick+=48;
    assert.equal(film.pose(s),s);
    assert.equal(film.phase,'');
  }
});
test('no retreat on other hazards, manual recovery, success or lack of a valid rescue',()=>{
  for(const change of [{kind:'capture'},{kind:'land'},{kind:'manual'},{kind:'skim'},{bodyId:'hole'},{bodyId:'missing'}]){
    const s=rescue(2);
    Object.assign(s.contact,change);
    assert.equal(start(s).pose(s),s);
  }
  const failed={...rescue(12),recoveryFailed:true};
  assert.equal(start(failed).pose(failed),failed);
});
