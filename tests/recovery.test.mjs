import test from 'node:test';
import assert from 'node:assert/strict';
import {contactRadius,firstContact} from '../src/recovery.mjs';
import {orbitLimits} from '../src/orbit.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig,recoveryConfig} from '../src/tuning.mjs';
import {bodies} from '../src/catalog.mjs';

const close = (a,b,tolerance=1e-9) => assert.ok(Math.abs(a-b)<=tolerance,a+' vs '+b);

test('the earliest swept boundary wins independent of centre order and array order',()=>{
  const small={id:'small',position:[0,0,-3],radius:.2};
  const large={id:'large',position:[0,0,-6],radius:4};
  const fog={id:'cloud',position:[0,0,-1],radius:0,visualRadius:4};
  const hit={};
  for (const order of [[small,large,fog],[fog,large,small]]) {
    assert.equal(firstContact([0,0,0],[0,0,-10],order,null,hit),large);
    close(hit.fraction,.2);
    assert.equal(firstContact([0,0,0],[0,0,-10],order,large,hit),small);
    close(hit.fraction,.28);
  }
});

test('a moving hull, optical ray, stationary point, tangency and one-tick transit keep their distinct radii',()=>{
  const planet={id:'blue',kind:'ocean',position:[0,0,-5],radius:1};
  const sweep=(x,a,b,physical=true)=>firstContact([x,0,a],[x,0,b],[planet],null,hit,physical);
  const hit={}, r=contactRadius(planet);
  close(r,planet.radius+orbitLimits.contact);
  assert.equal(sweep(0,0,-10),planet);
  close(hit.fraction,(5-r)/10);
  assert.equal(sweep(0,0,-4,false),planet);
  close(hit.fraction,1);
  assert.equal(sweep(0,0,-3),null);
  assert.equal(sweep(r,0,-10),null);
  assert.equal(sweep(1,0,-10,false),planet);
  close(hit.fraction,.5);
  assert.equal(sweep(r,0,-10,false),null);
  assert.equal(sweep(r+1e-8,0,-10),null);
  assert.equal(sweep(0,-5,-5),planet);
  close(hit.fraction,0);
  assert.equal(sweep(0,0,0),null);
  assert.equal(sweep(0,0,-1000000),planet);
  close(hit.fraction*1e6,5-r);
});

const record={id:'belt',tick:15,position:[1,2,3]};
const ocean={id:'blue',kind:'ocean',position:[0,0,0],radius:10,mu:6};
const ice={...ocean,id:'drift',kind:'rogue',axis:[0,1,0]};
const dt=1/flightConfig.stepHz;
const surface=(body,velocity)=>createFlightSession({
  bodies:[body],position:[10.041,0,0],velocity,records:[record],
});

test('one .1 s frame, two crossed bodies, one recovery, no automatic re-ignition or dropped ticks',()=>{
  const options={records:[record],velocity:[0,0,-1200],bodies:[
    {id:'far',position:[0,0,-6],radius:1},{id:'near',position:[0,0,-3],radius:1},
  ]};
  const command=()=>({mode:'guided',throttle:1,roll:1,cruise:true,scan:true});
  const sim=createFlightSession(options), start=sim.snapshot();
  const forecast=sim.predict(.1,command);
  assert.deepEqual(sim.snapshot(),start);
  sim.advance(.1,command);
  const s=sim.snapshot();
  assert.deepEqual(s,forecast);
  assert.equal(s.tick,12);
  assert.equal(s.contact.id,'near');
  assert.equal(s.contact.tick,1);
  assert.equal(s.contact.kind,'impact');
  assert.equal(s.contact.source,'spawn');
  assert.equal(s.contact.velocityAdjusted,true);
  assert.deepEqual(s.position,start.position);
  assert.deepEqual(s.velocity,[0,0,0]);
  assert.ok(s.contact.normalSpeed>=1200);
  assert.equal(s.recoveries,1);
  s.contact.kind='corrupted';
  assert.equal(sim.snapshot().contact.kind,'impact');
  sim.advance(10,command);
  for (const cmd of [command,()=>({mode:'explore',maneuver:{id:'blue',kind:'land'}})]) {
    sim.advance(.1,cmd);
    const next=sim.snapshot();
    assert.equal(next.recoveries,1);
    assert.equal(next.piloting,false);
    assert.equal(next.throttle,0);
    assert.equal(next.cruise,0);
    assert.deepEqual(next.engine,[0,0,0]);
    assert.deepEqual(next.angularVelocity,[0,0,0]);
    assert.deepEqual(next.records,[record]);
    assert.equal(next.scanProgress,0);
  }
  sim.advance(dt);
  sim.advance(dt,command);
  assert.ok(sim.snapshot().throttle>0);
  sim.recover();
  const reset=sim.snapshot();
  assert.equal(reset.contact.kind,'manual');
  assert.equal(reset.recoveries,2);
  assert.deepEqual(reset.records,[record]);
  assert.deepEqual(reset.velocity,[0,0,0]);
  assert.equal(reset.contact.velocityAdjusted,true);
  for (const key of ['position','quaternion','engine']) assert.deepEqual(reset[key],start[key]);
});

test('R03 stale input epoch cannot re-ignite even across a neutral tick',()=>{
  const play=hz=>{
    const sim=createFlightSession({
      bodies:[{id:'core',position:[0,0,-5],radius:1}],velocity:[0,0,-1200],thrustAccel:1e6,
    });
    const input=k=>k===1 ? {} : {epoch:0,throttle:1,roll:1};
    for (let i=0;i<hz/10;i++) sim.advance(1/hz,input);
    const s=sim.snapshot();
    assert.equal(s.tick,12);
    assert.equal(s.recoveries,1);
    assert.deepEqual(s.engine,[0,0,0]);
    assert.deepEqual(s.angularVelocity,[0,0,0]);
    return s;
  };
  const s=play(120);
  for (const hz of [10,30,60]) assert.deepEqual(play(hz),s);
});

test('soft landing, hard contact on the struts and high-speed rescue remain distinct',()=>{
  for (const body of [ice,ocean]) {
    // At exactly 2 u/s the air slows the ocean approach below 2 before
    // the sweep. The airless zero-mu reference is in contact.test.mjs.
    for (const [speed,kind] of [[.2,'land'],[.65,'hard'],[2,body===ocean?'hard':'impact'],[4,'impact'],[75,'impact']]) {
      const sim=surface(body,[-speed,0,0]);
      sim.advance(dt);
      const s=sim.snapshot();
      assert.equal(s.contact.kind,kind);
      assert.equal(s.recoveries,kind==='land'?0:1);
      assert.equal(s.contact.id,body.id);
      close(s.contact.tangentSpeed,0,1e-7);
      assert.deepEqual(s.records,[record]);
      if (kind==='impact') {
        // This synthetic spawn itself falls into the surface within 1 s,
        // even at zero speed. There is deliberately no valid history yet.
        assert.equal(s.landed,null);
        assert.equal(s.recoveryFailed,true);
        assert.equal(s.contact.result,'paused');
        assert.deepEqual(s.rejections,['spawn:collision','spawn:collision']);
      } else if(kind==='hard') {
        assert.equal(s.landed,null);
        assert.equal(s.contact.source,'local');
        close(Math.hypot(...s.position),contactRadius(body)+2.5);
        close(Math.hypot(...s.velocity),.35);
      } else {
        assert.equal(s.landed,body.id);
        close(Math.hypot(...s.position),contactRadius(body));
        assert.deepEqual(s.velocity,[0,0,0]);
      }
      sim.advance(10);
      assert.equal(sim.snapshot().recoveries,s.recoveries);
    }
  }
});

test('tangential contact follows the sphere, water dissipates faster than ice, lift and brakes still work',()=>{
  const speeds=[];
  for (const body of [ocean,ice]) {
    const sim=surface(body,[-.3,0,-3]);
    sim.advance(dt);
    const initial=sim.snapshot();
    assert.equal(initial.contact.kind,'skim');
    assert.equal(initial.sliding,body.id);
    assert.ok(initial.contact.tangentSpeed>2.9);
    assert.equal(initial.landed,null);
    const path=new Float64Array(21*3);
    assert.equal(sim.trajectory(path,1),21);
    const forecast=sim.predict(1);
    assert.deepEqual(initial,sim.snapshot());
    sim.advance(1);
    const s=sim.snapshot();
    assert.deepEqual(s,forecast);
    assert.deepEqual([...path.slice(-3)],s.position);
    close(Math.hypot(...s.position),contactRadius(body));
    close(s.position.reduce((sum,x,i)=>sum+x*s.velocity[i],0),0);
    assert.ok(s.position[2]<-1);
    speeds.push(Math.hypot(...s.velocity));
    sim.advance(.1,()=>({lift:1}));
    assert.equal(sim.snapshot().sliding,null);
    assert.ok(Math.hypot(...sim.snapshot().position)>contactRadius(body));
    sim.advance(dt);
    assert.deepEqual(sim.snapshot().engine,[0,0,0]);
    const stop=surface(body,[-.3,0,-3]);
    stop.advance(dt);
    stop.advance(.4,()=>({brake:true}));
    assert.equal(stop.snapshot().landed,body.id);
    assert.equal(stop.snapshot().recoveries,0);
    assert.deepEqual(stop.snapshot().velocity,[0,0,0]);
    const fast=surface(body,[-.4,0,-14]);
    fast.advance(dt);
    assert.equal(fast.snapshot().contact.kind,'impact');
  }
  assert.ok(speeds[1]>3*speeds[0]);
});

test('repeated unpowered returns after short lift burns settle on the same body without rescue',()=>{
  for (const b of [ocean,ice]) {
    const sim=surface(b,[-.2,0,0]);
    sim.advance(dt);
    for (let i=0;i<4;i++) {
      const previous=sim.snapshot();
      assert.equal(previous.landed,b.id);
      sim.advance(.05,()=>({lift:1,mode:'manual'}));
      assert.equal(sim.snapshot().landed,null);
      sim.advance(dt);
      assert.deepEqual(sim.snapshot().engine,[0,0,0]);
      sim.advance(8);
      const end=sim.snapshot();
      assert.equal(end.landed,b.id);
      assert.equal(end.contact.kind,'land');
      assert.ok(end.contact.tick>previous.contact.tick);
      assert.equal(end.recoveries,0);
      assert.deepEqual(end.records,[record]);
    }
  }
});

test('120-second trail wraps exactly, predictions and paused time never mutate it',()=>{
  const sim=createFlightSession({velocity:[0,0,-1]});
  sim.advance(180);
  const s=sim.snapshot();
  assert.equal(s.safeSamples,240);
  assert.equal(s.oldestSafeTick,60*120+60);
  const forecast=sim.predict(5);
  assert.equal(forecast.oldestSafeTick,65*120+60);
  sim.setPaused(true);
  sim.advance(5);
  assert.deepEqual(sim.snapshot(),s);
  sim.setPaused(false);
  sim.advance(5);
  assert.deepEqual(sim.snapshot(),forecast);
});

test('all real hazards restore a recent local sample with an eight-second coast that remains clear',()=>{
  for (const [id,kind] of [['hole','capture'],['pulse','thermal'],['dawn','thermal'],['dusk','thermal'],
    ['rings','pressure'],['blue','impact'],['drift','impact']]) {
    const b=bodies.find(body=>body.id===id);
    const position=[...b.position];
    position[1]+=b.radius+100;
    const sim=createFlightSession({...flightConfig,position,velocity:[0,-20,0],bodies,records:[record]});
    const start=sim.snapshot();
    const forecast=sim.predict(5.25);
    assert.deepEqual(start,sim.snapshot(),id);
    sim.advance(5.25);
    const s=sim.snapshot();
    assert.deepEqual(s,forecast,id);
    assert.equal(s.recoveries,1,id);
    assert.equal(s.contact.kind,kind,id);
    assert.equal(s.contact.id,id);
    assert.equal(s.contact.source,id==='rings'?'local':'trail',id);
    if(id!=='rings') {
      assert.ok(s.contact.sampleTick>0);
      assert.ok(s.contact.tick-s.contact.sampleTick>=3*120 && s.contact.tick-s.contact.sampleTick<3.5*120);
      assert.ok(s.rejections.includes('trail:collision'));
    }
    assert.equal(s.contact.velocityAdjusted,true);
    assert.ok(s.contact.trials<=6 && !s.recoveryFailed);
    for (let i=0;i<80;i++) {
      sim.advance(.1);
      const next=sim.snapshot();
      const clearance=Math.hypot(...next.position.map((x,j)=>x-b.position[j]))-contactRadius(b);
      assert.ok(clearance>0 && clearance<80,id+' clearance '+clearance);
      assert.equal(next.recoveries,1,id);
      assert.deepEqual(next.engine,[0,0,0]);
      assert.deepEqual(next.records,[record]);
    }
  }
});

test('a clear sample that falls into the companion during prediction is rejected',()=>{
  const scene=[
    {id:'near',position:[0,0,-5],radius:1},
    {id:'companion',position:[6,0,0],radius:1,mu:100},
  ];
  const stationary=createFlightSession({bodies:scene});
  assert.equal(stationary.snapshot().safeSamples,0);
  const path=new Float64Array(81*3);
  assert.ok(stationary.trajectory(path,8)<81);
  const sim=createFlightSession({bodies:scene,velocity:[0,0,-1200]});
  sim.advance(dt);
  assert.equal(sim.snapshot().contact.id,'near');
  const unsafe=sim.snapshot();
  assert.equal(unsafe.recoveryFailed,true);
  assert.equal(unsafe.contact.result,'paused');
  assert.deepEqual(unsafe.rejections,['spawn:collision','spawn:collision']);
  sim.advance(8);
  assert.deepEqual(sim.snapshot(),unsafe);
});

test('several accidents in one continuous expedition are deterministic at 30/60/120 Hz',()=>{
  function replay(hz) {
    const sim=createFlightSession({
      bodies:[{id:'hole',kind:'lens',position:[0,0,-15],radius:5}],records:[record],
    });
    const input=tick=>({throttle:tick%(120*6)<120*4 ? 1 : 0});
    const forecast=sim.predict(24,input);
    for (let i=0;i<hz*24;i++) sim.advance(1/hz,input);
    const end=sim.snapshot();
    assert.deepEqual(end,forecast);
    assert.equal(end.recoveries,4);
    assert.equal(end.contact.kind,'capture');
    assert.deepEqual(end.records,[record]);
    assert.deepEqual(end.engine,[0,0,0]);
    return end;
  }
  const s=replay(120);
  assert.deepEqual(replay(60),s);
  assert.deepEqual(replay(30),s);
});
