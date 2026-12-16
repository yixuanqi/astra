import test from 'node:test';
import assert from 'node:assert/strict';
import {flightGalaxy,systemAt} from '../src/catalog.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createOrbitComputer} from '../src/orbit.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {orbitTargets,createOrbitRecorder,measureOrbit,compareOrbit} from '../src/gold-orbit.mjs';

const hz=flightConfig.stepHz;
const [gold,shoal,diamond]=['gold','shoal','diamond'].map(id=>flightGalaxy.find(b=>b.id===id));
const computer=createOrbitComputer(flightGalaxy);
function pilot(b,spawn){
  const sim=createFlightSession({...flightConfig,bodies:flightGalaxy,
    position:systemAt(b.position).position,velocity:[0,0,0],...spawn});
  const recorder=createOrbitRecorder();
  function fly(steps,command={}){
    sim.advance(steps/hz,(_,s)=>{recorder.observe(s);return command});
    return sim.snapshot();
  }
  function orbit(height,direction){
    const maneuver={kind:'orbit',id:b.id,height,direction};
    for(let i=0;i<320;i++){
      const s=fly(12,{mode:'explore',maneuver});
      if(computer.read(s,maneuver).stable){
        assert.equal(s.recoveries,0);
        return s;
      }
    }
    assert.fail('did not reach a stable orbit');
  }
  const capture=()=>recorder.capture(b.id,sim.snapshot());
  return {sim,recorder,fly,orbit,capture};
}
function estimate(frames,b){
  const mu=frames.filter((_,i)=>i!==1).map(({position,velocity:v})=>{
    const [x,y,z]=position.map((s,i)=>s-b.position[i]);
    const h=Math.hypot(y*v[2]-z*v[1],z*v[0]-x*v[2],x*v[1]-y*v[0]);
    return h*h/Math.hypot(x,y,z);
  });
  return mu.sort((x,y)=>x-y)[3];
}
assert.deepEqual(orbitTargets,[gold.id,shoal.id,diamond.id]);
for(const [b,direction] of [[gold,1],[shoal,-1],[diamond,1]]){
  test('W8 / real coasts at 4 and 12 u on '+b.id+' use only the measured radii and transverse velocities',t=>{
    const {fly,capture,orbit}=pilot(b);
    const records=[];
    for(const height of [4,12]){
      orbit(height,direction);
      assert.equal(capture().ok,false,'autopilot still maintaining the orbit');
      const s=fly(4*hz);
      assert.ok(!s.piloting&&!s.throttle);
      const {ok,record,message}=capture();
      assert.ok(ok,message);
      assert.ok(Object.isFrozen(record.frames[0].position));
      const {frames}=record;
      assert.deepEqual(frames.map(f=>f.tick-frames[0].tick),[0,1,60,120,180,240,300,360]);
      assert.deepEqual(frames.at(-1),{position:s.position,velocity:s.velocity,tick:s.tick});
      const result=measureOrbit(record);
      assert.deepEqual(measureOrbit(JSON.parse(JSON.stringify(record))),result);
      assert.equal(result.id,b.id);
      assert.equal(result.radius,b.radius);
      assert.ok(Math.abs(result.mu-estimate(frames,b))<1e-10);
      assert.ok(Math.abs(result.r-b.radius-height)<.05);
      assert.ok(Math.abs(result.mu/b.mu-1)<.01);
      assert.ok(result.error<.01&&result.drift<.01);
      assert.equal(result.density,result.mu/(b.radius**3));
      t.diagnostic(JSON.stringify({record,result,relativeError:Math.abs(result.mu/b.mu-1)}));
      records.push(record);
    }
    const [first,second]=records,pair=compareOrbit(first,second);
    assert.ok(pair.ok,pair.message);
    assert.ok(pair.error<.01);
    assert.equal(pair.density,pair.mu/b.radius**3);
    assert.deepEqual(compareOrbit(second,first),pair);
    t.diagnostic(JSON.stringify({id:b.id,pair}));
    assert.ok(!compareOrbit(null,second).ok);
    assert.ok(!compareOrbit(second,second).ok);
    assert.ok(!compareOrbit(first,null).ok);
  });
}

// Independent initial conditions exercise the estimator without a navigator.
// For a nearly circular orbit the velocity at the apsis can vary slightly.
function ring(b,height=4,scale=1,scenario={}){
  const r=b.radius+height;
  return pilot(b,{position:[b.position[0]+r,b.position[1],b.position[2]],
    velocity:[0,Math.sqrt(b.mu/r)*scale,0],...scenario});
}
function reading(b,height,scale,scenario){
  const p=ring(b,height,scale,scenario);
  p.fly(4*hz);
  return p.capture();
}

for(const b of [gold,diamond]){
  test('W8 / '+b.id+' · a different measured speed or isolated source field changes the estimate, while a mismatched pair fails',()=>{
    const low=reading(b,4,.996),high=reading(b,12,1.004);
    assert.ok(low.ok&&high.ok);
    assert.ok(measureOrbit(low.record).mu<b.mu*.995);
    assert.ok(measureOrbit(high.record).mu>b.mu*1.005);
    assert.match(compareOrbit(low.record,high.record).message,/超过 1%/);
    const shifted={...b,mu:b.mu*1.1};
    const other=reading(shifted,4,1,{bodies:[shifted]});
    assert.ok(other.ok);
    assert.ok(Math.abs(measureOrbit(other.record).mu/shifted.mu-1)<.0001);
    assert.match(compareOrbit(low.record,reading(shoal,12).record).message,/同一天体/);
    assert.match(compareOrbit(low.record,reading(b,5).record).message,/至少 2/);
  });

  test('W8 / '+b.id+' · a perturbed trajectory, an eccentric apsis and a wrong target are not coasting mass measurements',()=>{
    const eccentric=reading(b,4,.88);
    assert.ok(!eccentric.ok&&/偏心/.test(eccentric.message));
    const disturbed=ring(b);
    // An external transverse impulse with zero reported engine output still
    // invalidates the retained arc through the independent motion check.
    disturbed.sim.advance(4,(_,s)=>{
      if(s.tick===280)s.velocity[2]+=.12;
      disturbed.recorder.observe(s);
      return {};
    });
    assert.match(disturbed.capture().message,/受扰/);
    const {fly,recorder}=ring(b);
    const s=fly(4*hz);
    assert.equal(recorder.capture('shoal',s).ok,false);
    assert.equal(recorder.capture('blue',s).ok,false);
    assert.ok(recorder.capture(b.id,s).ok);
    assert.equal(reading(b,13).ok,false);
    assert.equal(reading(b,.7).ok,false);
  });

  test('W8 / '+b.id+' · one powered tick between retained samples, dropped ticks and interrupted recovery reset the live window',()=>{
    for(const control of [{throttle:.01},{strafe:.01},{lift:.01},{brake:true},{slow:true}]){
      const p=ring(b);
      p.fly(4*hz);
      assert.ok(p.capture().ok);
      p.fly(1,control);
      assert.ok(!p.capture().ok);
      p.fly(3*hz-1);
      assert.ok(!p.capture().ok);
    }
    const {sim,fly,capture,recorder}=ring(b);
    fly(3*hz-1);
    assert.equal(capture().ok,false);
    fly(1);
    const raw=capture().record;
    assert.ok(raw);
    sim.setPaused(true);
    fly(12*hz);
    assert.deepEqual(capture().record,raw);
    sim.setPaused(false);
    sim.advance(.1);
    assert.ok(!capture().ok);
    const s=fly(4*hz);
    assert.ok(capture().ok);
    assert.ok(!recorder.capture(b.id,{...s,recoveries:s.recoveries+1}).ok);
    assert.deepEqual(raw.frames[0].tick,0);
  });

  test('W8 / '+b.id+' · saved tracks require exact identity, timing, slot count and coherent pose at each checkpoint',()=>{
    const record=reading(b).record;
    const reject=mutate=>{
      const altered=structuredClone(record);
      mutate(altered);
      assert.equal(measureOrbit(altered),null);
      assert.ok(!compareOrbit(record,altered).ok);
    };
    for(const bad of [null,{},0,b.id,[],{...record,frames:null},{...record,frames:Array(8)}])
      assert.equal(measureOrbit(bad),null);
    for(const mutate of [r=>r.v++,r=>r.id='shoal',r=>r.mu=b.mu,r=>r.frames.pop(),
      r=>r.frames.reverse(),r=>r.frames[1].tick++,r=>r.frames[0].tick=-1,
      r=>r.frames[4].engine=[0,0,0],r=>r.frames[5].position[0]=NaN,
      r=>r.frames[6].velocity[1]=Infinity,r=>r.frames[4].velocity.push(0)])reject(mutate);
    for(let i=0;i<8;i++)for(const key of ['position','velocity'])for(let j=0;j<3;j++)
      reject(r=>r.frames[i][key][j]+=.0001);
  });
}

test('W8 / equal-radius planets cannot trade raw arcs or share a coasting window',()=>{
  const lower=reading(gold,4).record,upper=reading(diamond,12).record;
  assert.equal(gold.radius,diamond.radius);
  assert.equal(measureOrbit({...lower,id:diamond.id}),null);
  assert.equal(measureOrbit({...upper,id:gold.id}),null);
  assert.match(compareOrbit(lower,upper).message,/同一天体/);
  const from=ring(gold),to=ring(diamond);
  const halfway=3*hz/2;
  const start=from.fly(halfway);
  assert.equal(to.fly(halfway).tick,start.tick);
  const next=steps=>to.sim.advance(steps/hz,(_,s)=>{from.recorder.observe(s);return {}});
  next(halfway);
  assert.ok(!from.recorder.capture(diamond.id,to.sim.snapshot()).ok);
  next(halfway);
  assert.ok(from.recorder.capture(diamond.id,to.sim.snapshot()).ok);
});
