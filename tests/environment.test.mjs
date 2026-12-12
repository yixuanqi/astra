import assert from 'node:assert/strict';
import test from 'node:test';
import {Vector3,Quaternion} from 'three';
import {bodies} from '../src/catalog.mjs';
import {applyMedium,createEnvironment} from '../src/environment.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig} from '../src/tuning.mjs';

const field=createEnvironment(bodies);
const at=id=>bodies.find(b=>b.id===id);
const V=(a)=>new Vector3().fromArray(a);
const offset=(b,p)=>V(b.position).add(p).toArray();
const level=(id,h)=>offset(at(id),new Vector3(0,0,at(id).radius+h));
const y=new Vector3(0,1,0);
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);

test('weather lies below low orbit, attenuates speed through clouds, and shares its forecast',()=>{
  const air=h=>field.sample(level('blue',h),0);
  assert.equal(air(1).drag,0);
  assert.ok(air(.33).cloud>.99 && air(.12).cloud===0 && air(.53).cloud===0);
  const replay=hz=>{
    const sim=createFlightSession({...flightConfig,bodies,position:level('blue',.6),velocity:[0,0,-.4]});
    const path=new Float64Array(31*3);
    assert.equal(sim.trajectory(path,.8),31);
    const expected=sim.predict(.8);
    for(let i=0;i<hz*.8;i++) sim.advance(1/hz);
    const s=sim.snapshot();
    assert.deepEqual(s,expected);
    assert.deepEqual(s.position,[...path.slice(-3)]);
    assert.ok(s.environment.cloud>0 && s.environment.atmosphere>.5);
    const vacuum=createFlightSession({...flightConfig,bodies:bodies.map(b=>b.id==='blue'?{...b,kind:undefined}:b),
      position:level('blue',.6),velocity:[0,0,-.4]});
    vacuum.advance(.8);
    assert.ok(-s.velocity[2]<-vacuum.snapshot().velocity[2]);
    return s;
  };
  const expected=replay(120);
  assert.deepEqual(replay(30),expected);
  assert.deepEqual(replay(60),expected);
});

test('a ring crossing has lanes and gaps, is transparent at speed, and leads to a deeper pressure layer',()=>{
  const b=at('rings'), up=V(b.axis).normalize(), radial=up.clone().cross(y).normalize();
  const p=(f,h)=>offset(b,radial.clone().multiplyScalar(b.radius*(b.rings[0]+f*(b.rings[1]-b.rings[0]))).addScaledVector(up,h));
  const speed=up.clone().multiplyScalar(-10).toArray();
  const lane=field.sample(p(.3,0),0,{},speed);
  assert.ok(lane.ring>.5 && lane.drag===0);
  assert.ok(field.sample(p(.61,0),0,{},speed).ring<.01);
  assert.equal(field.sample(p(.3,.5),0).ring,0);
  const s=createFlightSession({...flightConfig,bodies,position:p(.3,1),velocity:speed});
  s.advance(.2);
  const vacuum=createFlightSession({...flightConfig,bodies:bodies.map(v=>v.id==='rings'?{...v,kind:undefined}:v),
    position:p(.3,1),velocity:speed});
  vacuum.advance(.2);
  assert.deepEqual(s.snapshot().velocity,vacuum.snapshot().velocity);
  assert.deepEqual(s.snapshot().position,vacuum.snapshot().position);
  assert.ok(field.sample(level('rings',.1),0).pressure>.9);
  assert.ok(field.sample(level('rings',.6),0).pressure<.2);
});

test('sub-frame pressure and ring peaks survive display batching without altering local conditions',()=>{
  const b=at('rings'), up=V(b.axis).normalize(), radial=up.clone().cross(y).normalize();
  const lane=radial.multiplyScalar(b.radius*(b.rings[0]+.3*(b.rings[1]-b.rings[0])));
  for(const h of [1.01,1.24,1.5,2,2.37,2.51,3,3.9,4.6,6.3,8,9.1]) {
    for(const hz of [10,30,60,120]) {
      const gas=createFlightSession({...flightConfig,bodies,position:level('rings',h),velocity:[0,0,-32]});
      const ring=createFlightSession({...flightConfig,bodies,position:offset(b,lane.clone().addScaledVector(up,h)),
        velocity:up.clone().multiplyScalar(-32).toArray()});
      const duration=Math.ceil((h+1)/32*10)/10;
      const original=gas.snapshot(), expected=gas.predict(duration);
      gas.trajectory(new Float64Array(48),duration);
      assert.deepEqual(gas.snapshot(),original);
      let peak=0;
      for(let i=0;i<Math.round(duration*hz);i++) {
        gas.advance(1/hz);
        ring.advance(1/hz);
        peak=Math.max(peak,ring.snapshot().peaks.ring);
      }
      const s=gas.snapshot(), r=ring.snapshot();
      assert.deepEqual(s,expected);
      assert.equal(s.contact.kind,'pressure');
      assert.equal(s.environment.pressure,0);
      assert.ok(s.peaks.pressure>.5);
      assert.equal(r.environment.ring,0);
      assert.ok(peak>.015, 'missed ring at '+h+' u / '+hz+' Hz');
      gas.advance(.5);
      assert.equal(gas.snapshot().peaks.pressure,0);
      ring.recover();
      assert.equal(ring.snapshot().peaks.ring,0);
    }
  }
});

test('pulse period, obliquity and force follow the rotating magnetic pole in 3D',()=>{
  const b=at('pulse');
  const align=new Quaternion().setFromUnitVectors(y,V(b.axis).normalize());
  const pole=y.clone().applyAxisAngle(new Vector3(0,0,1),b.obliquity).applyQuaternion(align);
  const p=offset(b,pole.clone().multiplyScalar(12));
  const first=field.sample(p,0), opposite=field.sample(p,b.period/2);
  assert.ok(first.pulse>.98 && first.beam>.97);
  close(field.sample(p,b.period).beam,first.beam);
  assert.ok(opposite.pulse<.1 && opposite.beam===0);
  const s=createFlightSession({position:p,bodies:[b]});
  s.advance(.02);
  assert.ok(pole.dot(V(s.snapshot().velocity))>0);
});

test('binary bridge imparts momentum along the arc and the two discs eclipse each other',()=>{
  const a=at('dawn'), b=at('dusk'), span=V(b.position).sub(V(a.position));
  const bend=y.clone().cross(span).normalize().addScaledVector(y,1.3).multiplyScalar(.21*span.length());
  const gas=field.sample(offset(a,span.clone().multiplyScalar(.665).addScaledVector(bend,.315)),0);
  assert.ok(gas.stream>.99);
  assert.ok(new Vector3(gas.ax,gas.ay,gas.az).dot(span)>5);
  assert.ok(field.sample(offset(a,span.clone().negate()),0).eclipse>.999);
  assert.equal(field.sample(offset(a,new Vector3(0,30,0)),0).eclipse,0);
  const p=offset(a,span.clone().multiplyScalar(.5).addScaledVector(y,8));
  const v=centres=>{
    const sim=createFlightSession({bodies:centres,position:p});
    sim.advance(1/120);
    return V(sim.snapshot().velocity);
  };
  assert.ok(v([a]).add(v([b])).distanceTo(v([a,b]))<1e-8);
});

test('varying dust, grain density, auroral latitude and tidal redshift are spatial, not global switches',()=>{
  const cloud=field.sample(at('veil').position,0);
  assert.ok(cloud.dust>.99 && cloud.signal<.25);
  assert.ok(field.sample(level('veil',60),0).dust===0);
  const core=field.sample(at('belt').position,0,{},[0,0,-10]);
  assert.ok(core.belt>.99 && core.drag===0 && field.sample(level('blue',1),0).belt===0);
  const b=at('drift'), n=V(b.axis).normalize(), tangent=n.clone().cross(y).normalize();
  const peak=n.clone().multiplyScalar(.78).addScaledVector(tangent,Math.sqrt(1-.78**2));
  assert.ok(field.sample(offset(b,peak.multiplyScalar(b.radius+.35)),0).aurora>.99);
  assert.ok(field.sample(offset(b,tangent.multiplyScalar(b.radius+.35)),0).aurora<.01);
  const near=field.sample(level('hole',.2),0), far=field.sample(level('hole',16),0);
  close(near.tide,(5/5.2)**3);
  assert.ok(near.signal<.21 && far.signal>.95);
  const s=createFlightSession({bodies,position:level('hole',9),velocity:[1,0,0]});
  s.advance(1);
  assert.ok(s.snapshot().velocity[2]<-.06);
});

test('E01 drag opposes relative velocity, respects both caps and cannot reverse the craft',()=>{
  for (const [id,H,k,cap] of [['blue',.8,.045,3],['rings',.7,.060,4]]) {
    for (const h of [0,.125*H,.5*H,H,1]) {
      const t=Math.min(h/H,1), density=1-t*t*(3-2*t);
      for(const magnitude of [0,1e-6,.2,1,3,13,32,1200]) {
        const v=[-.6*magnitude,0,.8*magnitude];
        const env=field.sample(level(id,h),0,{},v);
        close(env.drag*magnitude,Math.min(cap,k*density*magnitude**2));
        for(let n=0;n<100;n++) {
          const old=v.slice();
          applyMedium(v,field.sample(level(id,h),0,{},v),n<99?1/240:1000);
          const work=V(v).sub(V(old)).dot(V(old));
          assert.ok(work<=0 && V(v).dot(V(old))>=0);
          assert.ok(V(v).length()<=V(old).length());
        }
      }
    }
  }
});

test('E01 airless control, cloud grazing pass, exit and one-unit orbit',()=>{
  const b=at('blue'), vacuum={...b,kind:undefined};
  const setup=(body,position,velocity)=>createFlightSession({...flightConfig,bodies:[body],position,velocity});
  const position=offset(b,new Vector3(-5,b.radius+.31,0)), velocity=[10,0,0];
  const air=setup(b,position,velocity), clear=setup(vacuum,position,velocity);
  const predicted=air.predict(1), path=new Float64Array(121*3);
  assert.equal(air.trajectory(path,1),121);
  air.advance(1);
  clear.advance(1);
  const s=air.snapshot();
  assert.deepEqual(s,predicted);
  assert.deepEqual(s.position,[...path.slice(-3)]);
  assert.equal(s.recoveries,0);
  for(const key of ['atmosphere','cloud']) {
    assert.equal(s.fields[key].entries,1);
    assert.equal(s.fields[key].exits,1);
    assert.equal(s.fields[key].active,false);
  }
  assert.ok(s.velocity[0]<clear.snapshot().velocity[0]);
  const r=b.radius+1, start=level('blue',1), circular=[Math.sqrt(b.mu/r),0,0];
  const orbit=setup(b,start,circular), reference=setup(vacuum,start,circular);
  const period=2*Math.PI*Math.sqrt(r*r*r/b.mu);
  orbit.advance(period);
  reference.advance(period);
  assert.equal(orbit.snapshot().fields.atmosphere.entries,0);
  assert.deepEqual(orbit.snapshot().position,reference.snapshot().position);
  assert.deepEqual(orbit.snapshot().velocity,reference.snapshot().velocity);
});

test('E02 both directions cross the ring, belt and nebula once without interrupting forecasts',()=>{
  const b=at('rings'), up=V(b.axis).normalize(), radial=up.clone().cross(y).normalize();
  const ring=offset(b,radial.multiplyScalar(b.radius*(b.rings[0]+.3*(b.rings[1]-b.rings[0]))));
  const belt=at('belt'), plane=V(belt.position).sub(V(at(belt.parent).position));
  const normal=plane.clone().cross(new Vector3(.15,1,.35).cross(plane)).normalize();
  for (const [key,centre,axis,half,speed] of [
    ['ring',ring,up,1,32],['belt',belt.position,normal,3,12],['dust',at('veil').position,y,64,24],
  ]) for(const sign of [-1,1]) {
    const position=V(centre).addScaledVector(axis,half*sign).toArray();
    const velocity=axis.clone().multiplyScalar(-sign*speed).toArray();
    const sim=createFlightSession({...flightConfig,bodies,position,velocity});
    const duration=2*half/speed, path=new Float64Array(8*3);
    const count=sim.trajectory(path,duration);
    assert.equal(count,8,key);
    assert.equal(sim.forecastContact({},duration),null);
    assert.equal(sim.snapshot().fields[key].entries,0);
    sim.advance(duration);
    const s=sim.snapshot(), counter=s.fields[key];
    assert.deepEqual(s.position,[...path.slice(-3)]);
    assert.equal(counter.entries,1,key+' '+JSON.stringify(s));
    assert.equal(counter.exits,1,key);
    assert.equal(counter.active,false,key);
    assert.equal(s.recoveries,0);
    assert.equal(s.contactPhase,'free');
  }
});

test('E02 gas giant permits a cloud exit before the pressure floor, and rescues only once below it',()=>{
  const b=at('rings');
  const position=offset(b,new Vector3(-5,b.radius+.35,0));
  const skim=createFlightSession({...flightConfig,bodies:[b],position,velocity:[10,0,0]});
  skim.advance(1);
  const s=skim.snapshot();
  assert.equal(s.fields.pressure.entries,1);
  assert.equal(s.fields.pressure.exits,1);
  assert.equal(s.recoveries,0);
  assert.equal(s.landed,null);
  const down=createFlightSession({...flightConfig,bodies,position:level('rings',1),velocity:[0,0,-10]});
  const first=down.forecastContact();
  assert.equal(first.kind,'pressure');
  down.advance(.2);
  const after=down.snapshot();
  assert.equal(after.fields.pressure.entries,1);
  assert.equal(after.fields.pressure.exits,1);
  assert.equal(after.contact.kind,'pressure');
  assert.equal(after.contact.tick,first.tick);
  assert.equal(after.recoverySource,'local');
  assert.equal(after.landed,null);
  assert.equal(after.environment.pressure,0);
  down.advance(5);
  assert.equal(down.snapshot().recoveries,1);
  assert.equal(down.snapshot().contactPhase,'free');
});

test('E03 signal depends on pole and eclipse geometry, not HUD, sound or quality',()=>{
  const pulse=at('pulse'), align=new Quaternion().setFromUnitVectors(y,V(pulse.axis).normalize());
  const axis=y.clone().applyAxisAngle(new Vector3(0,0,1),pulse.obliquity).applyQuaternion(align);
  assert.equal(pulse.period,4.8);
  for(const direction of [-1,1]) {
    const p=offset(pulse,axis.clone().multiplyScalar(12*direction));
    const across=offset(pulse,axis.clone().cross(y).normalize().multiplyScalar(12*direction));
    const inside=field.sample(p,0), outside=field.sample(across,0);
    close(inside.beam,field.sample(p,4.8).beam);
    close(inside.pulse,field.sample(p,4.8).pulse);
    assert.ok(inside.beam>.95 && outside.beam===0 && inside.pulse>outside.pulse);
  }
  const a=at('dawn'), b=at('dusk'), span=V(b.position).sub(V(a.position));
  const behind=offset(b,span), side=offset(b,span.clone().cross(y));
  assert.ok(field.sample(behind,0).eclipse>.999);
  assert.equal(field.sample(side,0).eclipse,0);
  assert.ok(field.sample(behind,0).eclipse>.999);
  const reverse=createEnvironment([...bodies].reverse());
  assert.deepEqual(field.sample(behind,0),reverse.sample(behind,0));
  const play=options=>{
    const sim=createFlightSession({...flightConfig,bodies,...options});
    sim.advance(.8,()=>({scan:true}));
    assert.deepEqual(sim.snapshot().discoveries,['belt']);
    return sim.snapshot();
  };
  assert.deepEqual(play({sound:true,hud:true,quality:'high'}),play({sound:false,hud:false,quality:'low'}));
});
