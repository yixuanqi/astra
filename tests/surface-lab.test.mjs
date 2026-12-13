import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies} from '../src/catalog.mjs';
import {createRover,surfaceNormal,surfaceRegion} from '../src/rover.mjs';
import {createResearch} from '../src/research.mjs';
import {bayNormal,bayForward,bayReading} from '../src/echo-bay.mjs';
import {createSurfaceLab} from '../src/surface-lab.mjs';
import {flightConfig} from '../src/tuning.mjs';

const hz=flightConfig.stepHz;
function memory(){
  const values=new Map();
  return ()=>({getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)});
}
async function sortie(id,storage=memory(),tools=['S1','V1']){
  const rover=createRover(bodies,storage);
  const research=createResearch({points:24,persistent:true},storage);
  for(const name of tools)if(!research.has(name))assert.ok(await research.install(name));
  const lab=createSurfaceLab(research);
  const body=bodies.find(b=>b.id===id);
  const n=id==='blue'?bayNormal(0,-.45):surfaceNormal('drift',30.55,133.59);
  const ship={landed:id,tick:49,forward:id==='blue'?bayForward:[1,0,0],
    position:n.map((x,i)=>body.position[i]+x*(body.radius+.04))};
  assert.ok(rover.deploy(ship));
  const s=rover.state;
  assert.equal(lab.toggle(s,'S1'),false,'no controls during deployment');
  function step(count,command={}){
    for(let i=0;i<count;i++)lab.step(rover.step(command));
  }
  step(5*hz);
  assert.equal(s.phase,'drive');
  return {s,rover,research,step,toggle:name=>lab.toggle(s,name)};
}

test('surface tools respect installation, explicit activation and automatic return',async()=>{
  const {s,rover,research,step,toggle}=await sortie('blue',memory(),['S1']);
  assert.equal(toggle('V1'),false);
  assert.ok(toggle('S1'));
  assert.equal(s.echoPing.depth,bayReading(s.normal).depth);
  step(hz);
  assert.equal(s.echoPing.water,true);
  assert.equal(s.sonar.trace.length,1);
  assert.ok(toggle('S1'));assert.equal(s.echoPing,null);
  step(4*hz,{drive:1});
  assert.equal(research.evidence.length,0,'an inactive tool must not measure');
  assert.ok(toggle('S1'));
  rover.recall();step(1);
  assert.equal(s.sonar,null);
  assert.equal(s.echoPing,null);
  assert.equal(toggle('S1'),false,'cannot use a tool on autopilot');
});

for(const id of ['blue','drift']){
  test(id+' buoy or vane is independent of the rover and turning in place earns nothing',async()=>{
    const {s,research,step,toggle}=await sortie(id);
    toggle('V1');toggle('S1');
    const n=s.beacon.normal.slice(),initial=s.echoPing;
    assert.notDeepEqual(n,s.normal,'the instrument must clear the chassis');
    step(2*hz,{turn:1});
    assert.notEqual(initial,s.echoPing);
    if(id==='blue')assert.notDeepEqual(n,s.beacon.normal);
    else assert.deepEqual(n,s.beacon.normal);
    assert.ok(Math.abs(Math.hypot(...s.beacon.normal)-1)<1e-9);
    assert.equal(research.evidence.length,0);
    toggle('V1');
    assert.equal(s.beacon,null);
  });
}

test('the actual bay and ice drives each yield two profiles but each instrument pays only once',async()=>{
  const storage=memory();
  for(const id of ['blue','drift']){
    const {s,research,step,toggle}=await sortie(id,storage);
    assert.ok(toggle('S1'));assert.ok(toggle('V1'));
    step(4*hz,{drive:1});
    assert.ok(s.sonar.done && s.beacon.done);
    assert.equal(research.balance,32);
    const measured=research.evidence.filter(e=>e.id===id);
    assert.equal(measured.length,2);
    const sonar=measured.find(e=>e.tech==='S1');
    const beacon=measured.find(e=>e.tech==='V1');
    const depth=n=>id==='blue'?bayReading(n).depth:surfaceRegion('drift',n).thickness;
    assert.equal(sonar.from,depth(sonar.start));
    assert.equal(sonar.to,depth(sonar.normal));
    assert.ok(Math.abs(sonar.from-sonar.to)>=(id==='blue'?9:3));
    assert.ok(Math.abs(beacon.from-beacon.to)>=(id==='blue' ? .42 : 1.1));
    for(const e of measured){
      assert.ok(e.distance>=.15 && e.tick>s.departureTick);
      assert.equal(e.points,id==='blue'?16:0);
    }
    step(4*hz,{drive:-1});
    assert.equal(research.evidence.filter(e=>e.id===id).length,2);
    assert.equal(research.balance,32);
    assert.ok(s.sonar.trace.length<=64);
  }
  const restored=createResearch({points:24,persistent:true},storage);
  assert.equal(restored.evidence.length,4);
  assert.equal(restored.balance,32);
});
