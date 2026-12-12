import test from 'node:test';
import assert from 'node:assert/strict';
import {createFlightSession} from '../src/flight.mjs';
import {classifyContact,contactRadius,firstContact} from '../src/recovery.mjs';
import {flightConfig} from '../src/tuning.mjs';

const dt=1/120, zero=[0,0,0], norm=v=>Math.hypot(...v);
const dot=(a,b)=>a.reduce((s,x,j)=>s+x*b[j],0);
const close=(a,b,tol=1e-10)=>assert.ok(Math.abs(a-b)<=tol,a+' vs '+b);
const sphere=(id,mu=0)=>({id,position:zero,radius:10,mu});
const incoming=(id,vn,vt=0,mu=0)=>createFlightSession({bodies:[sphere(id,mu)],
  position:[10.041,0,0],velocity:[-vn,0,vt]});

test('C01 earliest entry including unlabelled solids, ties and full transit in one tick',()=>{
  const a={position:[0,0,-4],radius:1}, b={position:[0,0,-6],radius:2};
  const diffuse={position:[0,0,-1],radius:0,visualRadius:10}, end=[0,0,-10], out={};
  for (const order of [[a,b,diffuse],[diffuse,b,a]]) {
    assert.equal(firstContact(zero,end,order,undefined,out),a);
    close(out.fraction,.3);
    assert.equal(firstContact(zero,end,order,a,out),b);
    close(out.fraction,.4);
    const sim=createFlightSession({bodies:order,velocity:[0,0,-1200]});
    const hit=sim.forecastContact();
    close(hit.time,.3*dt);
    sim.advance(.1);
    const s=sim.snapshot();
    assert.equal(s.tick,12);
    assert.equal(s.recoveries,1);
    assert.equal(s.eventSeq,1);
    assert.deepEqual(s.position,zero);
    assert.deepEqual(s.velocity,zero);
    close(s.lastEvent.fraction,.3);
  }
  const tied={position:[0,0,-5],radius:2};
  for(const order of [[tied,a],[a,tied]]) {
    assert.equal(firstContact(zero,end,order),a);
    const named=order.map(body=>({...body,id:body===a?'zz':'aa'}));
    assert.equal(firstContact(zero,end,named).id,'aa');
  }
});

test('C01 inward, strictly tangent, stationary, tiny penetration and outward sweeps',()=>{
  const body={position:zero,radius:1};
  const sweep=(a,b,physical=true)=>firstContact(a,b,[body],null,{},physical);
  assert.equal(sweep([1,0,1],[1,0,-1]),null);
  assert.equal(sweep([1,0,1],[1,0,-1],false),body);
  assert.equal(sweep([1-1e-9,0,1],[1-1e-9,0,-1]),body);
  assert.equal(sweep([1+1e-9,0,1],[1+1e-9,0,-1]),null);
  assert.equal(sweep([1,0,0],[0,0,0]),body);
  assert.equal(sweep([1,0,0],[1,1,0]),null);
  assert.equal(sweep([2,0,0],[2,0,0]),null);
  assert.equal(sweep([1,0,0],[1,0,0]),null);
  assert.equal(sweep([1-1e-8,0,0],[2,0,0]),null);
  const sim=createFlightSession({bodies:[body],position:[1-1e-8,0,0],velocity:[.1,0,0]});
  close(sim.snapshot().position[0],1);
  sim.advance(1);
  assert.equal(sim.snapshot().recoveries,0);
  close(sim.snapshot().position[0],1.1);
});

test('C02 unrounded half-step velocity controls the contact and the forecast',()=>{
  for(const id of ['blue','drift']) {
    for(const [vn,vt,kind,count] of [[.499,0,'land',0],[.5,0,'hard',1],[.65,0,'hard',1],
      [2,0,'impact',1],[.2,3,'skim',0],[.2,9,'impact',1]]) {
      const sim=incoming(id,vn,vt), before=sim.snapshot(), expected=sim.forecastContact();
      assert.deepEqual(sim.snapshot(),before);
      assert.equal(expected.kind,kind,JSON.stringify({id,vn,vt,expected}));
      const path=new Float64Array(9);
      assert.equal(sim.trajectory(path,2*dt),1);
      sim.advance(dt);
      const s=sim.snapshot();
      assert.equal(s.contact.kind,kind);
      assert.equal(s.contact.normalSpeed,expected.normalSpeed);
      assert.equal(s.contact.tangentSpeed,expected.tangentSpeed);
      assert.equal(s.recoveries,count);
      assert.equal(s.recoveryFailed,false);
      if (kind==='land') {
        assert.equal(s.contactPhase,'landed');
        assert.equal(s.supportId,id);
        assert.equal(sim.trajectory(path),1);
        sim.advance(10);
        assert.deepEqual(sim.snapshot().position,s.position);
        assert.deepEqual(sim.snapshot().velocity,zero);
        assert.equal(sim.snapshot().eventSeq,1);
      } else if (kind==='hard') {
        assert.equal(s.contact.source,'local');
        close(norm(s.position),12.54);
        close(norm(s.velocity),.35);
      } else if (kind==='impact') {
        assert.equal(s.contact.source,'spawn');
        assert.equal(s.contact.velocityAdjusted,true);
        assert.deepEqual(s.velocity,zero);
      }
    }
  }
  const body={...sphere('blue'),velocity:[-1,0,0]};
  const kind=(vn,vt)=>classifyContact({velocity:[-1-vn,0,vt]},body,[1,0,0],flightConfig.touchdownSpeed).kind;
  assert.equal(kind(.499,0),'land');
  assert.equal(kind(.5,3),'hard');
  assert.equal(kind(.2,6),'skim');
  assert.equal(kind(.2,6.001),'hard');
  assert.equal(kind(0,8),'impact');
});

test('C02 arc length, retention, friction, 24-tick settling and bounded 1.4 u/s² adhesion',t=>{
  const distances=[];
  for(const [id,retention,drag] of [['blue',.72,1.6],['drift',.94,.36]]) {
    const sim=incoming(id,.2,3);
    sim.advance(dt);
    let s=sim.snapshot(), speed=norm(s.velocity), distance=0, slow=0;
    close(speed,retention*s.contact.tangentSpeed);
    while(s.sliding && s.tick<=1800) {
      const before=s;
      sim.advance(dt);
      s=sim.snapshot();
      const next=norm(s.velocity);
      assert.ok(next<=speed);
      close(norm(s.position),contactRadius(sphere(id)));
      close(dot(s.position,s.velocity),0);
      assert.equal(s.eventSeq,1);
      if(next<.15) slow++;
      if(s.sliding) {
        close(next,speed*Math.exp(-drag*dt));
        const chord=norm(s.position.map((x,i)=>x-before.position[i]));
        const arc=20.08*Math.asin(chord/20.08);
        close(arc,next*dt);
        distance+=arc;
      }
      speed=next;
    }
    assert.equal(s.landed,id);
    assert.equal(slow,24);
    assert.equal(s.recoveries,0);
    distances.push(distance);
    const fast=incoming(id,.2,5.95);
    fast.advance(dt);
    assert.equal(fast.snapshot().sliding,id);
    fast.advance(dt);
    assert.equal(fast.snapshot().contactPhase,'free');
    fast.advance(.2);
    assert.ok(norm(fast.snapshot().position)>10.04);
    assert.equal(fast.snapshot().recoveries,0);
  }
  assert.ok(distances[1]>1.5*distances[0]);
  t.diagnostic(JSON.stringify({water:distances[0],ice:distances[1]}));
});

test('C03 braking, release, lift and fall preserve control and spare only the departing surface',()=>{
  for (const id of ['drift','blue']) {
    const sim=incoming(id,.2,3,6);
    sim.advance(dt);
    sim.advance(.05,()=>({brake:true}));
    const braking=sim.snapshot();
    assert.ok(braking.braking && braking.sliding);
    sim.advance(dt);
    const released=sim.snapshot();
    assert.equal(released.braking,false);
    assert.ok(norm(released.velocity)>0);
    sim.advance(dt,()=>({lift:1}));
    const lifted=sim.snapshot();
    assert.equal(lifted.contactPhase,'free');
    close(dot(lifted.engine,released.position)/norm(released.position),flightConfig.strafeAccel);
    assert.ok(norm(lifted.velocity)>=norm(released.velocity));
    sim.advance(dt);
    assert.deepEqual(sim.snapshot().engine,zero);
    const stop=incoming(id,.2,3,6);
    stop.advance(dt);
    stop.advance(.5,()=>({brake:true}));
    assert.equal(stop.snapshot().landed,id);
    stop.advance(.05,()=>({lift:1}));
    assert.equal(stop.snapshot().landed,null);
    stop.advance(8);
    assert.equal(stop.snapshot().landed,id);
    assert.equal(stop.snapshot().eventSeq,2);
    assert.equal(stop.snapshot().recoveries,0);
  }
  const pad=sphere('blue'), other={id:'obstacle',position:[10.05008,0,0],radius:.01};
  const sim=createFlightSession({bodies:[pad,other],position:[10.04,0,0],velocity:[-.2,0,0]});
  sim.advance(dt);
  assert.equal(sim.snapshot().landed,'blue');
  sim.advance(dt,()=>({lift:1}));
  const s=sim.snapshot();
  assert.equal(s.contact.bodyId,'obstacle');
  assert.equal(s.recoveries,1);
});

test('C03 a surface without a public ID remains supported and launches only once',()=>{
  const body={kind:'ocean',position:zero,radius:10,mu:0};
  const sim=createFlightSession({bodies:[body],position:[10.041,0,0],velocity:[-.2,0,0]});
  sim.advance(2);
  assert.equal(sim.snapshot().contactPhase,'landed');
  assert.equal(sim.snapshot().eventSeq,1);
  assert.equal(sim.safeAnchors()[0].kind,'landed');
  sim.advance(.1,()=>({lift:1}));
  assert.equal(sim.snapshot().contactPhase,'free');
  assert.equal(sim.snapshot().eventSeq,1);
  assert.equal(body.id,undefined);
});
