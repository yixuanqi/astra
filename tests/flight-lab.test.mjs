import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies} from '../src/catalog.mjs';
import {createEnvironment} from '../src/environment.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch} from '../src/research.mjs';
import {createLoadMonitor,createPulseMeter,createWaypointLog,nearestLeg,readHull} from '../src/flight-lab.mjs';

const body=id=>bodies.find(b=>b.id===id);
const env=createEnvironment(bodies);
const db=()=>{
  const values=new Map();
  return ()=>({getItem:key=>values.get(key)??null,setItem:(key,data)=>values.set(key,data)});
};
function pose(id,height,tick,velocity=[0,0,-.4]){
  const target=body(id),position=target.position.slice();
  position[2]+=target.radius+height;
  return {tick,position,velocity,forward:[0,0,-1],environment:env.sample(position,tick/120,{},velocity)};
}
test('N1 interpolates height on the actual leg, skipping disconnected segments and large gaps',()=>{
  const points=[[0,1,0],[4,5,8],null,[60,60,60],[100,80,60]];
  assert.deepEqual(nearestLeg(points,2,4,.2),{position:[2,3,4],heading:[4,4,8]});
  assert.equal(nearestLeg(points,32,34,3),null);
  assert.equal(nearestLeg(points,1,9,.1),null);
});
test('N1 measures the return side even across a display frame and never counts a teleport',()=>{
  const store=db();
  const log=createWaypointLog(store);
  const current=log.mark([0,1,2],[0,0,-2]);
  assert.equal(log.mark([0,1,2],[1,0,0]),current);
  const restored=createWaypointLog(store);
  assert.deepEqual(restored.current,current);
  let tick=0;
  const fly=(z,recoveries=0)=>restored.sample({position:[0,1,z],recoveries,tick:++tick});
  for(const z of [2,12,2,-2,2,-7])assert.equal(fly(z),undefined);
  assert.equal(fly(2,1),undefined);
  assert.equal(restored.far,0);
  for(const z of [-8,-1])assert.equal(fly(z,1),undefined);
  assert.deepEqual(fly(5,1),{id:'space',position:[0,1,2],tick,distance:10});
  assert.equal(fly(2,1),undefined);
});
test('N1 keeps only validated bearings and allows a temporary route with blocked storage',()=>{
  const store=db();
  const log=createWaypointLog(store);
  assert.equal(log.mark([1,Infinity,2],[1,0,0]),undefined);
  assert.equal(log.mark([1,0,2],[0,0,0]),undefined);
  for(let z=1;z<=19;z++)log.mark([1,0,z],[0,0,.3]);
  assert.equal(createWaypointLog(store).points.length,12);
  const temp=createWaypointLog(()=>{throw Error('offline')});
  assert.equal(temp.persistent,false);
  assert.equal(temp.mark([1,2,3],[1,0,0]).number,1);
});
test('M1 fuses two distinct layers at the same body with directional load readings',()=>{
  const monitor=createLoadMonitor();
  const read=(id,h)=>{const s=pose(id,h,99);return monitor.sample(s,readHull(s,bodies))};
  assert.equal(read('blue',.6),undefined);
  monitor.begin();
  assert.equal(read('blue',.6),undefined);
  assert.equal(read('blue',.55),undefined);
  assert.equal(read('rings',.2),undefined);
  const ring=read('rings',.5);
  assert.equal(ring.id,'rings');
  assert.ok(ring.low>ring.high);
  assert.equal(read('rings',.5),undefined);
  assert.equal(readHull(pose('blue',2,0),bodies),null);
  const front=readHull(pose('blue',.3,0,[0,0,-1]),bodies);
  const side=readHull(pose('blue',.3,0,[1,0,0]),bodies);
  assert.ok(front.nose>front.tail&&side.side>side.nose);
  assert.equal(front.nose,side.side);
});
test('M1 captures both real layers at 10 and 60 fps before a guided ocean touchdown',()=>{
  for(const fps of [10,60]){
    const monitor=createLoadMonitor();
    const sim=createFlightSession({...flightConfig,bodies});
    const command={maneuver:{id:'blue',kind:'land',height:4,direction:1},burn:true,mode:'guided'};
    monitor.begin();
    let count=0;
    for(let i=0;i<30*fps;i++){
      sim.advance(1/fps,()=>command);
      const s=sim.snapshot();
      if(monitor.sample(s,readHull(s,bodies)))count++;
      if(s.landed)break;
    }
    assert.equal(sim.snapshot().landed,'blue');
    assert.equal(count,1);
    assert.ok(monitor.result.lowHeight<monitor.result.highHeight);
  }
});
test('P1 needs three received peaks and correct tuning, and drops the trace out of range',()=>{
  const m=createPulseMeter(body('pulse'));
  const wave=tick=>m.sample(pose('pulse',80,tick));
  for(let t=0;t<=1200;t+=12)wave(t);
  assert.equal(m.count,3);
  assert.equal(m.ready,false);
  assert.equal(m.extract({tick:1200}),undefined);
  for(let i=0;i<6;i++)m.tune(1);
  assert.equal(m.ready,true);
  assert.deepEqual(m.extract({tick:1200}),{id:'pulse',tick:1200,period:4.8});
  assert.equal(m.extract({tick:1200}),undefined);
  m.sample(pose('pulse',500,1201));
  assert.equal(m.signal,false);
  assert.equal(m.count,0);
  wave(1700);
  wave(2600);
  assert.ok(m.count<2);
});
test('P1 recovers the same period at irregular display intervals with one award across sessions',async()=>{
  const storage=db();
  const d=createDiscovery(bodies,storage),r=createResearch(d,storage);
  for(const id of ['blue','belt','rings'])d.scan({id,tick:3,position:[0,0,0]});
  assert.equal(await r.install('P1'),true);
  const m=createPulseMeter(body('pulse'));
  m.tune(6);
  for(let t=19;t<1900;t+=1+t%11)m.sample(pose('pulse',75,t));
  const evidence=m.extract({tick:1900});
  assert.equal(r.complete('P1',evidence),16);
  const next=createResearch(d,storage);
  assert.equal(next.complete('P1',evidence),0);
  assert.equal(next.balance,16);
});
