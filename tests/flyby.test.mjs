import assert from 'node:assert/strict';
import test from 'node:test';
import {bodies} from '../src/catalog.mjs';
import {flightConfig as cfg} from '../src/tuning.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createOrbitComputer,createTracking} from '../src/orbit.mjs';
import {flybyMeasurement,createRecorder,flybyFailureText} from '../src/flyby.mjs';

const ring=bodies.find(b=>b.id==='rings');
const goal=bodies.find(b=>b.id==='ochre');
const position=ring.position.map((v,i)=>v+[15,0,24][i]);
const norm=v=>Math.hypot(...v);
const dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0);
const angle=(a,b)=>Math.acos(Math.min(1,dot(a,b)/norm(a)/norm(b)))*180/Math.PI;
function flight(options={}){
  const measurements=[];
  const sim=createFlightSession({...cfg,bodies,flybyEnabled:true,onFlyby:r=>measurements.push(r),...options});
  return {sim,measurements};
}

test('N2 / two safe exits from spawn use finite burns and actual no-thrust coasts at 30/60/120 Hz',()=>{
  const outcomes=[];
  for(const hz of [30,60,120]){
    const pair=[];
    for(const index of [0,1]){
      const {sim,measurements}=flight();
      const initial=sim.snapshot(),{arcs,reason}=sim.flybyOptions(goal.position);
      assert.equal(arcs.length,2,reason);
      assert.deepEqual(sim.snapshot(),initial);
      const arc=arcs[index],maneuver=arc.maneuver;
      assert.equal(maneuver.kind,'flyby');
      assert.ok(arc.approach>30&&arc.approach<38);
      assert.ok(arc.time>=20&&arc.time<=35);
      assert.ok(Math.abs(arc.height-(index?6.1:1.4))<.15);
      if(!index)assert.ok(arc.error<3);
      const nav=createOrbitComputer(bodies),drawn=new Float64Array(3*129);
      assert.equal(nav.preview(initial,maneuver,drawn),arc.trace.length);
      assert.deepEqual([...drawn.subarray(0,3)],arc.entry.position);
      const tracking=createTracking(bodies);
      const cmd={mode:'guided',burn:true,maneuver};
      const control=(_,s)=>tracking(s,cmd);
      const forecast=sim.predict(64,control);
      assert.deepEqual(sim.snapshot(),initial);
      assert.equal(measurements.length,0,'forecast is never a flight');
      const out={};
      let seen=false;
      for(let i=0;i<hz*64;i++){
        sim.advance(1/hz,control);
        const s=sim.snapshot(out);
        assert.ok(norm(s.engine)<=cfg.cruiseAccel+1e-9);
        if(s.flybyPhase==='coast'){
          seen=true;
          assert.equal(s.flybyRecording,true);
          assert.equal(s.piloting,false);
          assert.equal(norm(s.engine),0);
        }
      }
      assert.ok(seen);
      assert.equal(out.recoveries,0);
      assert.equal(out.flybyPhase,'done');
      assert.equal(out.piloting,false,'holding G cannot restart the approach');
      assert.deepEqual(out,forecast);
      assert.equal(measurements.length,1);
      const r=measurements[0];
      assert.deepEqual(flybyMeasurement(r),r);
      assert.deepEqual(r.planned,maneuver.planned);
      assert.ok(Math.abs(r.height-arc.height)<=.15);
      assert.ok(angle(arc.exit.velocity,r.exit.velocity)<1);
      assert.ok(r.trace.length<=65&&r.trace.length>5);
      assert.deepEqual(r.trace[0],r.entry.position);
      assert.deepEqual(r.trace.at(-1),r.exit.position);
      assert.ok(r.trace.some(v=>v.every((x,i)=>x===r.peri.position[i])));
      pair.push(r);
    }
    assert.ok(angle(pair[0].exit.velocity,pair[1].exit.velocity)>=10);
    outcomes.push(pair);
  }
  assert.deepEqual(outcomes[0],outcomes[1]);
  assert.deepEqual(outcomes[0],outcomes[2]);
});

test('N2 / passive recording is optional, unaffected by steering, pauses or previews',()=>{
  const start={position,velocity:[0,0,-2]};
  const {sim,measurements}=flight(start);
  const off=flight({...start,flybyEnabled:false});
  assert.equal(off.sim.flybyOptions().arcs.length,0);
  sim.advance(2);
  assert.equal(sim.snapshot().flybyRecording,true);
  const future=sim.predict(26);
  assert.equal(future.flybyRecording,false);
  assert.equal(measurements.length,0);
  assert.equal(sim.snapshot().flybyRecording,true);
  sim.setPaused(true);
  sim.advance(90);
  assert.equal(sim.snapshot().tick,240);
  sim.setPaused(false);
  sim.advance(28,()=>({yaw:.6,roll:.2}));
  off.sim.advance(30);
  assert.deepEqual(sim.snapshot().position,off.sim.snapshot().position);
  assert.deepEqual(sim.snapshot().velocity,off.sim.snapshot().velocity);
  assert.equal(off.measurements.length,0);
  assert.equal(measurements.length,1);
  const r=measurements[0];
  assert.equal(r.planned,null);
  assert.deepEqual(flybyMeasurement(r),r);
  for(const mutate of [
    e=>e.entry.velocity[0]+=1,e=>e.exit.position[1]++,e=>e.peri.tick++,
    e=>e.entry.position[0]=Infinity,e=>e.layoutId='other',e=>e.tick=-1,
    e=>e.id='blue',e=>e.exit.tick=e.tick+=5000,
  ]){
    const invalid=structuredClone(r);
    mutate(invalid);
    assert.equal(flybyMeasurement(invalid),null);
  }
  assert.deepEqual(flybyMeasurement({...r,time:0,height:777,turn:-9,trace:[]}),r);
});

test('N2 / release, emergency brake, explicit abort, manual reset and predictor never splice a pass',()=>{
  const {sim}=flight();
  const {maneuver}=sim.flybyOptions().arcs[0];
  const cmd={mode:'guided',burn:true,maneuver};
  sim.advance(2,()=>cmd);
  assert.equal(sim.snapshot().piloting,true);
  sim.advance(1/120,()=>({...cmd,burn:false}));
  assert.equal(norm(sim.snapshot().engine),0);
  sim.advance(.1,()=>cmd);
  assert.equal(sim.snapshot().piloting,true);
  sim.advance(.1,()=>({...cmd,brake:true}));
  assert.equal(sim.snapshot().braking,true);
  sim.advance(.1,()=>cmd);
  assert.equal(sim.snapshot().piloting,false);
  for(const action of ['abort','reset','brake','takeover']){
    const {sim,measurements}=flight({position,velocity:[0,0,-2]});
    sim.advance(.5);
    assert.ok(sim.snapshot().flybyRecording);
    if(action==='abort')sim.cancelFlyby();
    if(action==='reset')sim.recover();
    if(action==='brake')sim.advance(.01,()=>({brake:true}));
    if(action==='takeover')sim.advance(.01,()=>({throttle:1}));
    sim.advance(35);
    assert.equal(measurements.length,0,action);
  }
});

test('N2 / high-speed pass, collision, orbit and blocked preview never grant a discovery',()=>{
  for(const [deg,speed] of [[-5,32],[-8,2]]){
    const rad=deg*Math.PI/180;
    const {sim,measurements}=flight({position,velocity:[speed*Math.sin(rad),0,-speed*Math.cos(rad)]});
    if(speed===32){
      const result=sim.flybyOptions();
      assert.equal(result.arcs.length,0);
      assert.equal(result.code,'speed');
      assert.match(result.reason,/入射过快/);
    }
    sim.advance(35);
    if(deg===-8)assert.ok(sim.snapshot().recoveries>0);
    assert.equal(sim.snapshot().flybyFailure,'','natural passes are silent');
    assert.equal(measurements.length,0);
  }
  const orbit=flight({position:ring.position.map((x,i)=>x+(i===0?13:0)),velocity:[0,0,Math.sqrt(ring.mu/13)]});
  orbit.sim.advance(70);
  assert.equal(orbit.measurements.length,0);
  const obstacle={id:'wall',position:ring.position.map(x=>x*.5),radius:30,mu:0};
  const blocked=flight({bodies:[...bodies,obstacle]});
  const before=blocked.sim.snapshot(),result=blocked.sim.flybyOptions();
  assert.equal(result.arcs.length,0);
  assert.match(result.reason,/遮挡/);
  assert.equal(result.code,'blocked');
  assert.deepEqual(blocked.sim.snapshot(),before);
  assert.equal(blocked.measurements.length,0);
});

test('N2 / either coast can be followed by a guided rock landing without resetting or editing the ship',()=>{
  for(const i of [0,1]){
    const {sim,measurements}=flight();
    const arc=sim.flybyOptions(goal.position).arcs[i];
    const approach={mode:'guided',burn:true,maneuver:arc.maneuver};
    sim.advance(36,()=>approach);
    assert.equal(sim.snapshot().flybyPhase,'coast');
    approach.burn=false;
    sim.advance(27,()=>approach);
    assert.equal(sim.snapshot().flybyPhase,'done');
    const landing={mode:'guided',burn:true,maneuver:{kind:'land',id:'ochre',height:4,direction:1}};
    sim.advance(75,()=>landing);
    const arrived=sim.snapshot();
    assert.equal(arrived.landed,'ochre');
    assert.equal(arrived.recoveries,0);
    assert.equal(measurements.length,1);
  }
});

test('N2 / re-ignition refreshes only the selected arc and compares actual and predicted exit directions',()=>{
  for(const [burn,pause] of [[33,.5],[34.5,.5]]){
    const {sim,measurements}=flight();
    const arc=sim.flybyOptions(goal.position).arcs[0];
    const cmd={mode:'guided',burn:true,maneuver:arc.maneuver};
    const original=structuredClone(cmd.maneuver);
    sim.advance(burn,()=>cmd);
    const baseline=sim.snapshot().flybyExpected;
    assert.equal(baseline.tick,0);
    cmd.burn=false;
    sim.advance(pause,()=>cmd);
    const paused=sim.snapshot();
    assert.equal(paused.flybyExpected,null);
    assert.equal(sim.flybyTrace().length,0);
    cmd.burn=true;
    const projected=sim.predict(1,()=>cmd);
    assert.equal(sim.snapshot().flybyExpected,null);
    assert.deepEqual(cmd.maneuver,original);
    sim.advance(1,()=>cmd);
    const first=sim.snapshot();
    assert.deepEqual(first,projected);
    assert.equal(first.flybyExpected.tick,paused.tick);
    assert.notDeepEqual(first.flybyExpected.direction,baseline.direction);
    const copy=sim.flybyTrace();
    copy[0][0]+=99;
    assert.notDeepEqual(sim.flybyTrace(),copy);
    const direction=first.flybyExpected.direction.slice();
    first.flybyExpected.direction.fill(0);
    assert.deepEqual(sim.snapshot().flybyExpected.direction,direction);
    sim.advance(31,()=>cmd);
    const actual=sim.snapshot();
    assert.equal(actual.flybyPhase,'done');
    assert.equal(actual.flybyExpected.tick,paused.tick);
    assert.equal(measurements.length,1);
    const [r]=measurements;
    assert.deepEqual(r.planned.direction,direction);
    assert.equal(r.planned.time,r.time);
    assert.notEqual(r.planned.time,arc.time);
    assert.ok(Number.isFinite(r.exitError)&&r.exitError<1e-4);
    assert.deepEqual(cmd.maneuver,original);
    const forged={...r,exitError:90,planned:{...r.planned,direction:[0,0,0]}};
    assert.equal(flybyMeasurement(forged).exitError,null);
    const reversed={...r,exitError:0,planned:{...r.planned,direction:direction.map(x=>-x)}};
    assert.ok(flybyMeasurement(reversed).exitError>179.99);
    assert.equal(flybyMeasurement({...r,exitError:133}).exitError,r.exitError);
  }
});

test('N2 / the first active failure survives closing the planner, a new plan clears it',()=>{
  for(const [code,input] of [['thrust',{throttle:.4}],['brake',{brake:true}],['abort'],['reset']]){
    const {sim,measurements}=flight();
    const arcs=sim.flybyOptions().arcs;
    const cmd={maneuver:arcs[0].maneuver,mode:'guided',burn:true};
    sim.advance(36,()=>cmd);
    assert.equal(sim.snapshot().flybyPhase,'coast');
    if(input){
      const predicted=sim.predict(.25,()=>({...cmd,...input}));
      assert.equal(predicted.flybyFailure,code);
      assert.equal(sim.snapshot().flybyFailure,'');
      sim.advance(.25,()=>({...cmd,...input}));
    }else if(code==='abort')sim.cancelFlyby();
    else sim.recover();
    const end=sim.snapshot();
    assert.equal(end.flybyPhase,'cancelled');
    assert.equal(end.flybyFailure,code);
    assert.ok(flybyFailureText(code));
    assert.equal(end.flybyRecording,false);
    assert.equal(end.flybyExpected,null);
    assert.equal(sim.flybyTrace().length,0);
    sim.cancelFlyby();
    assert.equal(sim.snapshot().flybyFailure,code);
    sim.advance(30);
    assert.equal(measurements.length,0);
    sim.recover(); // return to the same approach corridor before re-planning
    const fresh=sim.flybyOptions().arcs[0];
    assert.ok(fresh);
    sim.advance(1/cfg.stepHz,()=>({maneuver:fresh.maneuver,mode:'guided'}));
    assert.equal(sim.snapshot().flybyFailure,'');
  }
});

test('N2 / invalid re-ignition and rescue leave separate reasons and no evidence',()=>{
  const maneuver=flight().sim.flybyOptions().arcs[0].maneuver;
  for(const [speed,burn,expected] of [[32,true,'speed'],[2,false,'rescue']]){
    const a=-8*Math.PI/180,velocity=[speed*Math.sin(a),0,-speed*Math.cos(a)];
    const {sim,measurements}=flight({position,velocity});
    const cmd={maneuver,mode:'guided',burn};
    const secs=burn ? .1 : 18;
    assert.equal(sim.predict(secs,()=>cmd).flybyFailure,expected);
    assert.equal(sim.snapshot().flybyFailure,'');
    sim.advance(secs,()=>cmd);
    assert.equal(sim.snapshot().flybyFailure,expected);
    assert.equal(sim.snapshot().piloting,false);
    assert.equal(measurements.length,0);
  }
});

test('N2 / incomplete coast reasons distinguish clearance, turn, timeout and discontinuity',()=>{
  const point=(tick,x,v=-2)=>({tick,position:[x,0,0],velocity:[v,0,0]});
  const body={position:[0,0,0],radius:9};
  for(const [reason,path] of [
    ['low',[point(1,9.99)]],
    ['high',[point(1,18),point(2,29,2)]],
    ['turn',[point(1,12),point(2,-29)]],
    ['lost',[point(3,20)]],
    ['timeout',Array.from({length:40*cfg.stepHz+1},(_,i)=>point(i+1,26))],
  ]){
    const rec=createRecorder(body);
    rec.observe(point(0,28));
    assert.ok(rec.active);
    for(const p of path)assert.equal(rec.observe(p),undefined);
    assert.equal(rec.active,false);
    assert.equal(rec.failure,reason);
    assert.ok(flybyFailureText(rec.failure));
    rec.reset();
    assert.equal(rec.failure,'');
  }
});

test('N2 / sliced preview reproduces exact coasts, drops cancelled or stale work, never writes TP',async t=>{
  // Simulate a busy thread to exercise every yield without wall-clock assertions.
  let clock=0,yields=0;
  t.mock.method(performance,'now',()=>clock+=7);
  const {sim,measurements}=flight();
  const start=sim.snapshot(), target=goal.position.slice();
  const result=await sim.flybyOptionsAsync(target,{yieldTask:async()=>{yields++;target.fill(0)}});
  assert.ok(yields>1);
  assert.deepEqual(result,flight().sim.flybyOptions(goal.position));
  let cancelled=false;
  assert.equal(await sim.flybyOptionsAsync(null,{
    cancelled:()=>cancelled,
    yieldTask:async()=>{cancelled=true},
  }),null);
  assert.deepEqual(sim.snapshot(),start);
  assert.equal(await sim.flybyOptionsAsync(null,{yieldTask:async()=>sim.advance(.1)}),null);
  assert.equal(await sim.flybyOptionsAsync(null,{yieldTask:async()=>sim.recover()}),null);
  assert.equal(measurements.length,0);
  assert.equal(sim.snapshot().flybyRecording,false);
  const locked=flight({flybyEnabled:false}).sim;
  assert.deepEqual(await locked.flybyOptionsAsync(),locked.flybyOptions());
});
