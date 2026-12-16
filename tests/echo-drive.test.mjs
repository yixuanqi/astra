import test from 'node:test';
import assert from 'node:assert/strict';
import {createEchoDrive} from '../src/echo-drive.mjs';
import {createSurfaceLab} from '../src/surface-lab.mjs';
import {createRover} from '../src/rover.mjs';
import {bodies} from '../src/catalog.mjs';
import {bayNormal,bayForward} from '../src/echo-bay.mjs';
import {flightConfig} from '../src/tuning.mjs';

const hz=flightConfig.stepHz;
const fix=()=>({id:'blue',water:true,phase:'drive',normal:bayNormal(0,-.45),tick:0,distance:0});
const sampleDrive=(s,drive=createEchoDrive())=>(ticks=0,motion=true,installed=true)=>{
  s.tick+=ticks;
  return {...drive.sample(s,installed,motion)};
};

test('S1 equipment starts folded on each sortie, never inferred from a ping or an old trace',()=>{
  const drive=createEchoDrive(),s=fix(),sample=sampleDrive(s,drive);
  assert.equal(drive.sample(null,false,true).phase,'absent');
  s.sonar={ping:0,done:true};
  assert.equal(sample(5,true,false).phase,'absent');
  assert.equal(sample(66).phase,'measuring');
  const other=fix();other.tick=800;
  other.echoPing={depth:12};
  assert.equal(drive.sample(other,true,true).phase,'stowed');
  assert.equal(drive.sample(null,true,true).open,0);
});

test('A camera, a paused draw and a reversal share one tick and one stroke',()=>{
  const s=fix(),sample=sampleDrive(s);
  assert.equal(sample().phase,'stowed');
  s.sonar={ping:0};
  assert.equal(sample().pulse,1);
  const mid=sample(33);
  assert.equal(mid.open,.5);
  const before=structuredClone(s);
  for(let i=0;i<90;i++)assert.deepEqual(sample(),mid);
  assert.deepEqual(s,before);
  s.sonar=null;
  assert.deepEqual(sample(),{...mid,active:false,phase:'closing',pulse:0});
  assert.equal(sample(11).open,1/3);
  s.sonar={ping:s.tick};
  assert.equal(sample().open,1/3);
  assert.equal(sample(44).phase,'measuring');
  s.sonar=null;
  assert.equal(sample(65).phase,'closing');
  assert.equal(sample(1).phase,'stowed');
});

test('Weak motion has static end stops and no pulse, including a switch during a stroke',()=>{
  const s=fix(),sample=sampleDrive(s);
  sample();s.sonar={ping:0};
  assert.equal(sample(21).phase,'opening');
  assert.deepEqual(sample(0,false),{installed:true,active:true,motion:false,phase:'measuring',open:1,pulse:0});
  assert.equal(sample().open,1);
  s.sonar=null;
  assert.equal(sample(0,false).open,0);
  assert.equal(sample().phase,'stowed');
});

test('Deploy, ashore, dive, return, recall, dock and loss of S1 prevent a stuck measurement',()=>{
  for(const change of [{phase:'deploy'},{water:false},{dive:{}},{phase:'return'},{phase:'recall'},{phase:'dock'}]){
    const s=fix(),sample=sampleDrive(s);
    sample();s.sonar={ping:0};
    assert.equal(sample(66).open,1);
    Object.assign(s,change);
    assert.equal(sample().phase,'closing');
    assert.equal(sample(66).phase,'stowed');
  }
  let owned=true;
  const s=fix(),sample=sampleDrive(s),lab=createSurfaceLab({has:()=>owned});
  lab.toggle(s,'S1');
  sample();sample(66);
  owned=false;
  lab.step(s);
  assert.equal(s.sonar,null);
  assert.equal(s.echoPing,null);
  assert.equal(sample(0,true,owned).phase,'absent');
  owned=true;
  lab.step(s);
  assert.equal(sample().phase,'stowed');
});

test('Identical sea crossing with or without a rig reader, including lead-in, capture and automatic return',()=>{
  function run(motion){
    const rover=createRover(bodies,()=>null);
    const b=bodies.find(b=>b.id==='blue'),normal=bayNormal(0,-.45);
    const records=[],lab=createSurfaceLab({has:k=>k==='S1',complete(k,record){records.push([k,record]);return 16}});
    const rig=createEchoDrive();
    assert.ok(rover.deploy({landed:b.id,tick:50,forward:bayForward,
      position:normal.map((n,i)=>b.position[i]+n*(b.radius+.04))}));
    const s=rover.state;
    const step=command=>{
      const vehicle=rover.step(command);
      lab.step(vehicle);
      if(motion!==null)return rig.sample(vehicle,true,motion);
    };
    for(let i=0;i<5*hz;i++)step({});
    assert.ok(lab.toggle(s,'S1'));
    const start=s.tick;
    for(let i=1;i<=4*hz;i++){
      const pose=step({drive:1});
      if(!pose)continue;
      assert.equal(pose.active,true);
      assert.equal(pose.pulse===1,motion&&i%hz===0);
      assert.equal(pose.open,motion?Math.min(1,i/66):1);
      assert.equal(s.sonar.ping,start+hz*Math.floor(i/hz));
    }
    assert.ok(s.sonar.done);
    assert.equal(records.length,1);
    const crossing=structuredClone(s);
    rover.recall();
    for(let i=0;i<66;i++)step({});
    assert.equal(s.sonar,null);
    assert.equal(rig.sample(s,true,true).open,0);
    return {crossing,records,recalled:structuredClone(s)};
  }
  const baseline=run(null);
  for(const motion of [true,false])assert.deepEqual(run(motion),baseline);
});
