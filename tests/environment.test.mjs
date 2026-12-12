import assert from 'node:assert/strict';
import test from 'node:test';
import {Vector3,Quaternion} from 'three';
import {bodies} from '../src/catalog.mjs';
import {createEnvironment} from '../src/environment.mjs';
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
    assert.ok(-s.velocity[2]<.4);
    return s;
  };
  const expected=replay(120);
  assert.deepEqual(replay(30),expected);
  assert.deepEqual(replay(60),expected);
});

test('a ring crossing has lanes and gaps, dissipates at speed, and leads to a deeper pressure layer',()=>{
  const b=at('rings'), up=V(b.axis).normalize(), radial=up.clone().cross(y).normalize();
  const p=(f,h)=>offset(b,radial.clone().multiplyScalar(b.radius*(b.rings[0]+f*(b.rings[1]-b.rings[0]))).addScaledVector(up,h));
  const speed=up.clone().multiplyScalar(-10).toArray();
  const lane=field.sample(p(.3,0),0,{},speed);
  assert.ok(lane.ring>.5 && lane.drag>.1);
  assert.ok(field.sample(p(.61,0),0,{},speed).ring<.01);
  assert.equal(field.sample(p(.3,.5),0).ring,0);
  const s=createFlightSession({...flightConfig,bodies,position:p(.3,1),velocity:speed});
  s.advance(.2);
  assert.ok(Math.hypot(...s.snapshot().velocity)<9.95);
  assert.ok(field.sample(level('rings',.1),0).pressure>.9);
  assert.ok(field.sample(level('rings',.6),0).pressure<.2);
});

test('sub-frame pressure and ring peaks survive display batching without altering local conditions',()=>{
  const b=at('rings'), up=V(b.axis).normalize(), radial=up.clone().cross(y).normalize();
  const lane=radial.multiplyScalar(b.radius*(b.rings[0]+.3*(b.rings[1]-b.rings[0])));
  for(const h of [1.01,1.24,1.5,2,2.37,2.51,3,3.9,4.6,6.3,8,9.1]) {
    for(const hz of [10,30,60,120]) {
      const gas=createFlightSession({...flightConfig,bodies,position:level('rings',h),velocity:[0,0,-76]});
      const ring=createFlightSession({...flightConfig,bodies,position:offset(b,lane.clone().addScaledVector(up,h)),
        velocity:up.clone().multiplyScalar(-76).toArray()});
      const original=gas.snapshot(), expected=gas.predict(.2);
      gas.trajectory(new Float64Array(48),.2);
      assert.deepEqual(gas.snapshot(),original);
      let peak=0;
      for(let i=0;i<hz/5;i++) {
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
  assert.ok(core.belt>.99 && core.drag>0 && field.sample(level('blue',1),0).belt===0);
  const b=at('drift'), n=V(b.axis).normalize(), tangent=n.clone().cross(y).normalize();
  const peak=n.clone().multiplyScalar(.78).addScaledVector(tangent,Math.sqrt(1-.78**2));
  assert.ok(field.sample(offset(b,peak.multiplyScalar(b.radius+.35)),0).aurora>.99);
  assert.ok(field.sample(offset(b,tangent.multiplyScalar(b.radius+.35)),0).aurora<.01);
  const near=field.sample(level('hole',.2),0), far=field.sample(level('hole',16),0);
  assert.ok(near.tide>.9 && near.signal<.2 && far.signal>.95);
  const s=createFlightSession({bodies,position:level('hole',9),velocity:[1,0,0]});
  s.advance(1);
  assert.ok(s.snapshot().velocity[2]<-.06);
});
