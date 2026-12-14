import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies} from '../src/catalog.mjs';
import {cruiseStops} from '../src/deep-space.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch,researchPrefix} from '../src/research.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {cruiseMeasurement,cruisePlan,cruiseRecorder,longLeg,readCruise} from '../src/cruise.mjs';

const [home,station,signal]=cruiseStops;
const flight=(options={})=>createFlightSession({...flightConfig,bodies,...options});
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const command=plan=>({maneuver:plan,burn:true,mode:'guided'});

// Follow the same tick order as navigation. No teleport, fixed time seeds
// or rewrites of ship state, including on the way home.
function travel(sim,target,rate=30,mode='guided'){
  const initial=sim.snapshot(),plan=cruisePlan(initial,target);
  const log=cruiseRecorder(plan),controls={...command(plan),mode,burn:mode==='guided'};
  const phases=new Set(),scratch={};
  let record;
  for(let frame=0;!record&&frame<rate*150;frame++){
    sim.advance(1/rate,(_,s)=>{
      if(log.finished)return {};
      phases.add(readCruise(bodies,s,plan,scratch).phase);
      assert.ok(Math.hypot(...s.engine)<=flightConfig.cruiseAccel+.00001);
      record=log.step(s,true);
      return record?{}:controls;
    });
  }
  assert.ok(record,target.id+' should settle');
  assert.ok(phases.has('accelerate')&&phases.has('brake'));
  const last=sim.snapshot();
  assert.equal(last.recoveries,initial.recoveries);
  assert.equal(last.landed,null);
  assert.equal(last.piloting,false);
  assert.ok(distance(last.position,plan.point)<.05);
  assert.ok(Math.hypot(...last.velocity)<.01);
  assert.ok(record.peakSpeed<=flightConfig.cruiseSpeed+.000001);
  const data=cruiseMeasurement(record,cruiseStops);
  assert.equal(!!data,distance(record.start,record.normal)>=longLeg);
  return {record,data,phases};
}

test('N3 reaches both stations and the remote source and can return with the original fixed-step engine',()=>{
  const sim=flight();
  for(const stop of [station,signal,station,home]){
    const {data,phases}=travel(sim,stop);
    assert.ok(data&&phases.has('coast'));
    assert.equal(data.target,stop.id);
    assert.ok(data.time>data.distance/flightConfig.cruiseSpeed);
  }
  assert.ok(distance(home.position,sim.snapshot().position)<.05);
});

test('N3 corrects transverse drift and agrees across display rates and assisted pilot modes',()=>{
  const attempt=(rate,mode)=>travel(flight({velocity:[24,10,-7]}),station,rate,mode).data;
  const result=attempt(30,'guided');
  assert.deepEqual(result,attempt(60,'guided'));
  assert.deepEqual(result,attempt(120,'explore'));
  assert.ok(result.normal.every((n,i)=>Math.abs(n-station.position[i])<.05));
});

test('every original body can be approached, with no landing, insertion or award for a short leg',()=>{
  for(const b of bodies){
    const {record}=travel(flight(),b);
    const radius=distance(record.normal,b.position);
    assert.ok(Math.abs(radius-(b.radius?b.radius+14:0))<.05,b.id);
  }
});

test('guided release and manual mode coast, held thrust or brake takes precedence',()=>{
  const sim=flight(),plan=cruisePlan(sim.snapshot(),station),burn=command(plan);
  sim.advance(.1,()=>burn);
  assert.equal(sim.snapshot().piloting,true);
  const state=sim.snapshot();
  for(const override of [{burn:false},{mode:'manual'},{brake:true},{slow:true},{throttle:1},{lift:-1},{strafe:1},{cruise:true}]){
    const next=sim.predict(.1,()=>({...burn,...override}));
    assert.equal(next.piloting,false);
    if(override.burn===false||override.mode==='manual')assert.equal(Math.hypot(...next.engine),0);
    if(override.brake)assert.ok(Math.hypot(...next.velocity)<Math.hypot(...state.velocity));
  }
  assert.deepEqual(sim.snapshot().position,state.position);
  assert.equal(cruisePlan({...state,landed:'blue'},station),null);
  assert.equal(cruisePlan({...state,sliding:'drift'},station),null);
  assert.equal(cruisePlan(state,{id:'bad',position:[0,NaN,1]}),null);
});

test('an intervening body stops the powered flight and an actual crossing velocity triggers a brake',()=>{
  const obstacle={id:'wall',kind:'star',position:[0,0,-90],mu:4,radius:8};
  const sim=flight({bodies:[obstacle],velocity:[0,0,-25]});
  const plan=cruisePlan(sim.snapshot(),station),controls=command(plan);
  const before=readCruise([obstacle],sim.snapshot(),plan);
  assert.equal(before.blocked,'wall');assert.ok(before.brake>25**2/(2*flightConfig.cruiseAccel));
  for(let i=0;i<80;i++)sim.advance(.1,()=>controls);
  const parked=sim.snapshot();
  assert.equal(parked.recoveries,0);
  assert.ok(parked.position[2]>-40&&Math.hypot(...parked.velocity)<.001);
  const side={...obstacle,position:[28,0,0]};
  assert.equal(readCruise([side],{position:home.position,velocity:[20,0,0]},plan).blocked,'wall');
  assert.equal(readCruise([side],{position:home.position,velocity:[-20,0,0]},plan).blocked,'');
});

test('N3 restores only valid coordinates, chronology, speeds and known destinations',()=>{
  const {record,data}=travel(flight(),station);
  assert.deepEqual(cruiseMeasurement({...record,distance:1e9,time:0,points:999},cruiseStops),data);
  for(const wrong of [{id:'blue'},{target:'unlisted'},{target:'drift'},{normal:[0,0,-181]},
    {start:[1,2,NaN]},{start:[0,0,-90]},{start:[1e6,1e6,1e6]},{tick:2},{tick:-12},
    {burnTicks:0},{burnTicks:1e6},{finishSpeed:1},{peakSpeed:34},{peakSpeed:0}]){
    assert.equal(cruiseMeasurement({...record,...wrong},cruiseStops),null);
  }
  const state=flight().snapshot(),log=cruiseRecorder(cruisePlan(state,station));
  assert.equal(log.step(state,true),null);
  assert.equal(log.step({...state,inputEpoch:state.inputEpoch+1,position:station.position},true),null);
  assert.equal(log.finished,true);
});

test('N3 honors the two-star unlock, skips short trips and pays once across reloads and a return',async()=>{
  const db=new Map(),storage=()=>({setItem:(k,v)=>db.set(k,v),getItem:k=>db.get(k)??null});
  const discovery=createDiscovery(bodies,storage);
  const open=()=>createResearch(discovery,storage);
  const scan=id=>discovery.scan({id,tick:1,position:[0,0,0]});
  for(const {id} of bodies)if(id!=='dusk')scan(id);
  for(const id of ['blue','drift','ochre'])discovery.land(id);
  discovery.observe({id:'rings',kind:'ring',tick:5,position:[0,0,0]});
  const lab=open();
  assert.ok(await lab.install('N1'));
  lab.complete('N1',{id:'space',tick:20,distance:9,position:[0,0,0]});
  assert.ok(await lab.install('N2'));
  assert.ok(lab.balance>=40);
  assert.equal(await lab.install('N3'),false);
  scan('dusk');
  const before=lab.balance;
  assert.ok(await lab.install('N3'));
  assert.equal(lab.balance,before-40);
  assert.equal(lab.complete('N3',travel(flight(),bodies.find(b=>b.id==='blue')).record),0);
  const sim=flight(),outbound=travel(sim,station);
  assert.equal(lab.complete('N3',outbound.record),40);
  assert.equal(open().complete('N3',travel(sim,home).record),0);
  assert.equal(open().balance,before);
  const record=JSON.parse(db.get(researchPrefix+'N3:space'));
  assert.equal(record.target,station.id);
  db.set(researchPrefix+'N3:space',JSON.stringify({...record,normal:[0,0,0]}));
  assert.equal(open().balance,before-40);
});
