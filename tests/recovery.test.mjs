import test from 'node:test';
import assert from 'node:assert/strict';
import {contactRadius,firstContact} from '../src/recovery.mjs';
import {orbitLimits} from '../src/orbit.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig} from '../src/tuning.mjs';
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
        close(s.velocity[0],.35);
        assert.ok(Math.hypot(...s.velocity)>.35);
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

test('R01 original repeated probe, single event across 12 ticks and impossible spawn rejection',()=>{
  const options={bodies:[{id:'core',position:[0,0,-5],radius:1}],velocity:[0,0,-1200]};
  const bulk=createFlightSession(options), single=createFlightSession(options);
  bulk.advance(.1);
  for(let i=0;i<12;i++) single.advance(dt);
  assert.deepEqual(bulk.snapshot(),single.snapshot());
  const s=bulk.snapshot();
  assert.equal(s.tick,12);
  assert.equal(s.eventSeq,1);
  assert.equal(s.recoveries,1);
  assert.equal(s.lastEvent.inputEpoch,1);
  assert.equal(s.lastEvent.tick,1);
  assert.equal(s.lastEvent.velocityAdjusted,true);
  assert.deepEqual(s.position,[0,0,0]);
  assert.deepEqual(s.velocity,[0,0,0]);
  bulk.advance(5);
  assert.equal(bulk.snapshot().recoveries,1);
  assert.equal(bulk.snapshot().tick,612);
  assert.deepEqual(bulk.snapshot().position,s.position);
  assert.equal(bulk.recover(),true);
  assert.equal(bulk.snapshot().recoveries,2);
  assert.deepEqual(bulk.snapshot().velocity,s.velocity);
  const embedded={...flightConfig,bodies:[ocean],position:[10.02,0,0],velocity:[-.65,0,0]};
  assert.throws(()=>createFlightSession(embedded),/blue/);
});

test('R02 layout and finite whitelisted anchor fields are rechecked before continuation',()=>{
  const opts={...flightConfig,bodies,layoutId:'b1-01'};
  const sim=createFlightSession(opts);
  sim.advance(1.5,()=>({mode:'guided',throttle:1,roll:1}));
  const [a]=sim.safeAnchors();
  assert.equal(a.kind,'recent');
  assert.equal(a.tick,180);
  assert.equal(a.schema,1);
  assert.equal(a.layoutId,opts.layoutId);
  assert.equal(a.worldVersion,'0.4.0');
  const prior={...record,id:'dawn'};
  const next=createFlightSession({...opts,records:[prior],anchors:[{...a,engine:[1,2,3],maneuver:{},scanTicks:999}]});
  const start=next.snapshot();
  assert.deepEqual(start.position,flightConfig.position);
  assert.deepEqual(next.safeAnchors(),[a]);
  const d=next.recentSafe();
  close(d.distance,Math.hypot(...a.position));
  assert.equal(next.recoverRecent(),true);
  const s=next.snapshot();
  assert.deepEqual(s.position,a.position);
  assert.deepEqual(s.velocity,a.velocity);
  assert.deepEqual(s.quaternion,a.quaternion);
  assert.deepEqual(s.forward,sim.snapshot().forward);
  assert.equal(s.piloting,false);
  assert.equal(s.scanProgress,0);
  assert.deepEqual(s.engine,[0,0,0]);
  assert.deepEqual(s.records,[prior]);
  assert.equal(s.lastEvent.source,'saved');
  const blue=bodies.find(b=>b.id==='blue');
  const inside=blue.position.map((v,j)=>v+(j===0?10.02:0));
  for(const patch of [
    {bodyId:'unknown'},{layoutId:'a'},{worldVersion:'0.3.0'},{schema:0},
    {tick:-10},{sequence:NaN},{position:[0,0]},{position:[1e300,0,0]},
    {velocity:[1,Infinity,2]},{velocity:Array(3)},
    {velocity:[-900,0,0]},{quaternion:[1,1,1,1]},{phase:'landed'},
    {kind:'orbit'},{kind:'landed',phase:'landed'},{position:inside},
  ]) {
    const reject=createFlightSession({...opts,anchors:[{...a,...patch}]});
    const msg=JSON.stringify(patch);
    assert.equal(reject.snapshot().rejections.length,1,msg);
    assert.equal(reject.recentSafe(),null,msg);
    assert.equal(reject.recoverRecent(),false,msg);
    assert.deepEqual(reject.snapshot().position,flightConfig.position);
    reject.advance(1);
    assert.equal(reject.snapshot().recoveries,0);
  }
});

test('R02 stable low orbit and grounded anchors wait 240/120 steps, survive reload and take priority',()=>{
  for(const b of [ocean,ice]) {
    const opts={bodies:[b],position:[11,0,0],velocity:[0,0,-Math.sqrt(b.mu/11)]};
    const orbital=createFlightSession(opts);
    orbital.advance(239*dt);
    assert.deepEqual(orbital.safeAnchors(),[]);
    orbital.advance(dt);
    const [orbit]=orbital.safeAnchors();
    assert.equal(orbit.kind,'orbit');
    assert.equal(orbit.tick,240);
    assert.equal(orbit.bodyId,b.id);
    const pad=surface(b,[-.2,0,0]);
    pad.advance(119*dt);
    assert.deepEqual(pad.safeAnchors(),[]);
    pad.advance(dt);
    const [landed]=pad.safeAnchors();
    assert.equal(landed.kind,'landed');
    assert.equal(landed.tick,120);
    assert.deepEqual(landed.normal,[1,0,0]);
    const loaded={...opts,position:[10.041,0,0],velocity:[-4,0,0]};
    for(const [anchors,source] of [[[orbit],'orbit'],[[orbit,landed],'landed']]) {
      const sim=createFlightSession({...loaded,anchors});
      sim.advance(dt);
      const s=sim.snapshot();
      assert.equal(s.contact.kind,'impact');
      assert.equal(s.contact.source,source);
      assert.equal(s.recoveryFailed,false);
      assert.equal(s.landed,source==='landed'?b.id:null);
      assert.equal(s.recoveries,1);
      sim.advance(5);
      assert.equal(sim.snapshot().recoveries,1);
      const newer=sim.safeAnchors().find(a=>a.kind===source);
      assert.ok(newer.sequence>1);
    }
    const recent=createFlightSession({...opts,anchors:[landed]});
    assert.equal(recent.recoverRecent(),true);
    assert.equal(recent.snapshot().landed,b.id);
    recent.advance(dt,()=>({lift:1}));
    assert.equal(recent.snapshot().contactPhase,'free');
    assert.equal(recent.snapshot().recoveries,1);
  }
});

test('R02 direct blue rescue damps inbound radial motion, keeps the arrival attitude and excludes that point',()=>{
  const b=bodies.find(body=>body.id==='blue');
  const sim=createFlightSession({...flightConfig,bodies,records:[record]});
  sim.advance(1.3,()=>({mode:'guided',aim:b.position}));
  const held=()=>({mode:'guided',aim:b.position,cruise:true,throttle:1});
  const poses=new Map();
  for(let i=0;i<720 && !sim.snapshot().recoveries;i++) {
    sim.advance(dt,held);
    const s=sim.snapshot();
    if(s.tick%60===0) poses.set(s.tick,s);
  }
  const s=sim.snapshot(), e=s.contact;
  assert.equal(e?.source,'trail');
  assert.equal(e.velocityAdjusted,true);
  assert.equal(e.inputEpoch,1);
  assert.ok(e.trials<=6);
  assert.deepEqual(s.position,poses.get(e.sourceTick).position);
  assert.deepEqual(s.quaternion,poses.get(e.sourceTick).quaternion);
  assert.deepEqual(s.forward,poses.get(e.sourceTick).forward);
  assert.notEqual(sim.recentSafe()?.sequence,e.sequence);
  assert.ok(Math.hypot(...s.velocity)<2.1);
  sim.advance(45,held);
  assert.equal(sim.snapshot().recoveries,1);
  assert.deepEqual(sim.snapshot().engine,[0,0,0]);
  assert.deepEqual(sim.snapshot().records,[record]);
});

test('R03 stale motion, G and joystick cancel atomically, fresh turns and released actions work on next tick',()=>{
  const opts={bodies:[ocean,{id:'core',position:[0,0,-5],radius:1}],
    position:[0,0,20],velocity:[0,0,-3600]};
  const planet={...ocean,position:[0,0,50]};
  opts.bodies[0]=planet;
  for(const mode of ['guided','explore']) {
    const plan={kind:'orbit',id:'blue',height:4,direction:1};
    const old={mode,burn:true,maneuver:plan,aim:[1,0,0]};
    const sim=createFlightSession(opts);
    sim.advance(.1,()=>old);
    const first=sim.snapshot();
    assert.equal(first.contact.id,'core');
    assert.equal(first.piloting,false);
    assert.equal(first.inputEpoch,1);
    assert.equal(first.recoveries,1);
    assert.deepEqual(first.angularVelocity,[0,0,0]);
    assert.deepEqual(first.engine,[0,0,0]);
    sim.advance(dt,()=>({...old,yaw:1}));
    assert.ok(Math.abs(sim.snapshot().angularVelocity[1])>0);
    sim.advance(dt);
    sim.advance(dt,()=>old);
    assert.equal(sim.snapshot().piloting,false);
    sim.advance(dt,()=>({...old,maneuver:{...plan}}));
    assert.equal(sim.snapshot().piloting,true);
    const epoch=createFlightSession(opts);
    const stale={mode,epoch:0,burn:true,maneuver:{...plan,epoch:0},throttle:1,strafe:1,lift:1,cruise:true,roll:1};
    epoch.advance(.1,()=>stale);
    epoch.advance(dt,()=>({mode,epoch:1,maneuver:stale.maneuver,burn:true}));
    assert.equal(epoch.snapshot().piloting,false);
    assert.deepEqual(epoch.snapshot().engine,[0,0,0]);
    epoch.advance(dt,()=>({mode,epoch:1,throttle:1}));
    assert.ok(epoch.snapshot().throttle>0);
    const manual=createFlightSession(opts);
    const held=()=>({mode,throttle:1,strafe:1,lift:1,cruise:true,roll:1});
    manual.advance(.1,held);
    assert.deepEqual(manual.snapshot().engine,[0,0,0]);
    manual.advance(dt,()=>({...held(),pitch:1}));
    assert.ok(manual.snapshot().angularVelocity[0]>0);
    assert.deepEqual(manual.snapshot().engine,[0,0,0]);
    manual.advance(dt);
    manual.advance(dt,held);
    assert.ok(manual.snapshot().cruise>0 && manual.snapshot().throttle>0);
    manual.recover();
    manual.advance(.1,held);
    assert.deepEqual(manual.snapshot().engine,[0,0,0]);
    manual.advance(dt);
    manual.advance(dt,held);
    assert.ok(manual.snapshot().throttle>0);
  }
});

test('R04 paused display rates, real events, forecast and input epochs match for a history-based rescue',()=>{
  function replay(hz) {
    const scene=[{id:'hole',kind:'lens',radius:5,position:[0,0,-105]}];
    const sim=createFlightSession({bodies:scene,velocity:[0,0,-20],records:[record]});
    const command=k=>({roll:k<120?1:0,epoch:0});
    const before=sim.snapshot();
    const impact=sim.forecastContact();
    close(impact.time,5);
    const expected=sim.predict(6,command);
    assert.deepEqual(sim.snapshot(),before);
    const path=new Float64Array(81*3);
    const count=sim.trajectory(path);
    assert.ok(count===50 || count===51);
    assert.ok(path[(count-1)*3+2]<=-98);
    for(let k=0;k<6*hz;k++) {
      if(k===hz*4) {
        sim.setPaused(true);
        const saved=sim.snapshot(), anchors=sim.safeAnchors();
        sim.predict(3,command);
        sim.trajectory(path);
        sim.advance(90,command);
        assert.deepEqual(sim.snapshot(),saved);
        assert.deepEqual(sim.safeAnchors(),anchors);
        sim.setPaused(false);
      }
      sim.advance(1/hz,command);
    }
    const end=sim.snapshot();
    assert.deepEqual(end,expected);
    assert.equal(end.tick,720);
    assert.equal(end.recoveries,1);
    assert.equal(end.contact.source,'trail');
    assert.equal(end.contact.kind,impact.kind);
    assert.equal(end.contact.tick,impact.tick);
    assert.equal(end.eventSeq,1);
    assert.equal(end.inputEpoch,1);
    return end;
  }
  const expected=replay(120);
  for(const hz of [30,60]) assert.deepEqual(replay(hz),expected);
});

test('R02 local rescue retains outward speed and coasts for 90 s without a second accident',t=>{
  for(const id of ['blue','drift','rings']) {
    const body=bodies.find(b=>b.id===id);
    const r=contactRadius(body), position=body.position.slice();
    position[0]+=r+.001;
    const sim=createFlightSession({...flightConfig,bodies,position,velocity:[-.65,0,0],records:[record]});
    sim.advance(dt);
    const s=sim.snapshot();
    assert.equal(s.contact.kind,id==='rings'?'pressure':'hard');
    assert.equal(s.contact.source,'local');
    close(s.position[0]-body.position[0],r+2.5);
    close(s.velocity[0],.35);
    const release=s.velocity.slice();
    let min=Infinity;
    for(let i=0;i<900;i++) {
      sim.advance(.1);
      sim.snapshot(s);
      assert.equal(s.eventSeq,1);
      assert.equal(s.recoveries,1);
      assert.equal(s.recoveryFailed,false);
      assert.deepEqual(s.engine,[0,0,0]);
      const altitude=Math.hypot(...s.position.map((v,j)=>v-body.position[j]))-body.radius;
      min=Math.min(min,altitude);
      assert.ok(altitude>=.99,id+' altitude '+altitude+' at '+s.tick);
    }
    assert.deepEqual(s.records,[record]);
    t.diagnostic(JSON.stringify({id,release,minAltitude:min,seconds:90}));
  }
});

test('R02 refresh preserves a saved approach through ten seconds of idle drift, pause and manual return',()=>{
  const opts={...flightConfig,bodies,layoutId:'b1-01'};
  const prior=createFlightSession(opts);
  prior.advance(2,()=>({mode:'guided',throttle:1}));
  const anchors=prior.safeAnchors();
  assert.equal(anchors.length,1);
  const saved=anchors[0];
  const sim=createFlightSession({...opts,anchors});
  const initial=sim.snapshot();
  assert.deepEqual(initial.position,flightConfig.position);
  sim.advance(10);
  const idle=sim.snapshot();
  assert.equal(idle.tick,1200);
  assert.equal(idle.safeSamples,20);
  assert.equal(idle.safeRevision,initial.safeRevision);
  sim.setPaused(true);
  sim.advance(30);
  assert.deepEqual(sim.snapshot(),idle);
  const choice=sim.recentSafe();
  assert.equal(choice.sequence,saved.sequence);
  assert.ok(choice.distance>5);
  assert.deepEqual(sim.safeAnchors(),anchors);
  sim.predict(1,()=>({throttle:1}));
  assert.deepEqual(sim.recentSafe(),choice);
  assert.deepEqual(sim.safeAnchors(),anchors);
  assert.equal(sim.recoverRecent(),true);
  const restored=sim.snapshot();
  assert.deepEqual(restored.position,saved.position);
  assert.deepEqual(restored.velocity,saved.velocity);
  assert.equal(restored.tick,1200);
  assert.equal(restored.recoveries,1);
  assert.deepEqual(restored.engine,[0,0,0]);
  assert.equal(sim.recentSafe(),null);
  assert.equal(sim.recoverRecent(),false);
  assert.equal(sim.snapshot().recoveries,1);
  assert.equal(sim.recover(),true);
  const reset=sim.snapshot();
  assert.equal(reset.recoverySource,'spawn');
  assert.equal(reset.recoveries,2);
  assert.deepEqual(reset.position,initial.position);
  assert.deepEqual(reset.velocity,initial.velocity);
  assert.equal(reset.safeSamples,0);
  assert.deepEqual(sim.safeAnchors(),anchors);
});

test('R02 only an active departure or maneuver supersedes imported anchors with fresh samples',()=>{
  const opts={...flightConfig,bodies,layoutId:'b1-01'};
  const prior=createFlightSession(opts);
  prior.advance(2,()=>({throttle:1}));
  const anchors=prior.safeAnchors();
  for (const command of [{throttle:1},{cruise:true},{strafe:1},{lift:1},
    {mode:'explore',maneuver:{kind:'orbit',id:'drift',height:4,direction:1}}]) {
    const sim=createFlightSession({...opts,anchors});
    sim.advance(10,()=>({mode:'guided',yaw:1,scan:true,brake:true}));
    assert.equal(sim.snapshot().safeSamples,20);
    assert.deepEqual(sim.safeAnchors(),anchors);
    assert.equal(sim.recentSafe().sequence,anchors[0].sequence);
    sim.advance(dt,()=>command);
    // No flight sample yet. Even at takeover the 20 idle samples are
    // reserved for automatic rescue, never offered as a continuation.
    assert.deepEqual(sim.safeAnchors(),anchors);
    assert.equal(sim.recentSafe().sequence,anchors[0].sequence);
    sim.advance(59*dt,()=>command);
    const [active]=sim.safeAnchors();
    assert.equal(active.tick,1260,JSON.stringify({command,s:sim.snapshot()}));
    assert.ok(active.sequence>anchors[0].sequence);
    assert.equal(sim.recentSafe().sequence,active.sequence);
    assert.ok(sim.snapshot().safeRevision>0);
    assert.deepEqual(active.position,sim.snapshot().position);
  }
  // The first powered sample of an inbound blue approach is unsafe to
  // coast from. Keep the imported point until a safe new sample exists.
  const inbound=createFlightSession({...opts,anchors});
  inbound.advance(10,()=>({brake:true}));
  inbound.advance(.5,()=>({mode:'explore',maneuver:{kind:'orbit',id:'blue',height:4,direction:1}}));
  assert.equal(inbound.snapshot().safeSamples,21);
  assert.deepEqual(inbound.safeAnchors(),anchors);
  assert.equal(inbound.recentSafe().sequence,anchors[0].sequence);
  inbound.advance(.5,()=>({brake:true}));
  assert.equal(inbound.recentSafe().tick,1320);
  const bad=createFlightSession({...opts,anchors:[{...anchors[0],layoutId:'unknown'}]});
  bad.advance(.5);
  assert.equal(bad.recentSafe().tick,60);
  assert.equal(bad.safeAnchors().length,1);
});
