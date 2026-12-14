import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies,galaxy,systems,systemAt} from '../src/catalog.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createGravity} from '../src/orbit.mjs';
import {flightConfig as config} from '../src/tuning.mjs';
import {readTransit,transitPlan,transitLimits as cfg} from '../src/transit.mjs';

const [home,red,white,dust]=systems;
const flight=(options={})=>createFlightSession({...config,bodies:galaxy,...options});
const distance=(p,q)=>Math.hypot(...p.map((x,i)=>x-q[i]));
const speed=s=>Math.hypot(...s.velocity);
const input=(sim,target)=>({mode:'guided',burn:true,maneuver:transitPlan(sim.snapshot(),target)});
const dt=1/config.stepHz;
function fly(sim,target,auto=false){
  const command=input(sim,target),plan=command.maneuver;
  if(auto){command.mode='explore';command.burn=false;}
  const start=sim.snapshot(),phases=new Set(),o=readTransit(galaxy,start,plan);
  assert.equal(o.blocked,'','route needs to be selectable even from a low departure orbit');
  const estimate=o.eta;
  let previous=start.position;
  for(let frame=0;frame<500;frame++){
    sim.advance(.1,(_,s)=>{
      assert.ok(distance(previous,s.position)<=cfg.speed*dt+1e-7,'continuous position');
      assert.ok(Math.hypot(...s.engine)<=cfg.accel+.00001);
      assert.ok(speed(s)<=cfg.speed+.000001);
      previous=s.position.slice();
      return command;
    });
    const state=sim.snapshot();
    readTransit(galaxy,state,plan,o);
    assert.equal(o.blocked,'');
    assert.equal(state.recoveries,start.recoveries);
    assert.equal(state.warning,null);
    phases.add(o.phase);
    if(!o.arrived)continue;
    const time=(state.tick-start.tick)/config.stepHz;
    assert.ok(distance(state.position,target.position)<=cfg.radius);
    assert.ok(speed(state)<=cfg.settle);
    assert.ok(time>plan.range/cfg.speed&&Math.abs(time-estimate)<2);
    assert.deepEqual([...phases],['accelerate','coast','brake','arrived']);
    assert.equal(systemAt(state.position).id,target.id);
    assert.equal(state.landed,null);
    return;
  }
  assert.fail('Could not reach '+target.id);
}

test('all twelve transit directions use a continuous trajectory without a rescue or a station snap',()=>{
  const sim=flight();
  for(const target of [red,white,home,white,red,home,dust,red,dust,white,dust,home])fly(sim,target);
});

test('both new ports support landing, a ground checkpoint, liftoff and a return to B1',()=>{
  const sim=flight();
  for(const port of [red,white]){
    fly(sim,port,true);
    const plan={id:port.planet,kind:'land',height:4,direction:1};
    sim.advance(26,()=>({mode:'explore',maneuver:plan}));
    assert.equal(sim.snapshot().landed,port.planet);
    assert.equal(transitPlan(sim.snapshot(),home),null);
    const anchors=sim.safeAnchors();
    assert.ok(anchors.some(a=>a.kind==='landed'&&a.bodyId===port.planet));
    const replay=flight({anchors});
    assert.equal(replay.recoverRecent(),true);
    assert.equal(replay.snapshot().landed,port.planet);
    const launch={mode:'explore',maneuver:{...plan,kind:'launch'}};
    sim.advance(5,()=>launch);
    assert.equal(sim.snapshot().landed,null);
    fly(sim,home,true);
    assert.equal(sim.snapshot().recoveries,0);
  }
});

test('guided and automatic prediction agree at different display rates, even with drift',()=>{
  const run=(rate,mode)=>{
    const sim=flight({velocity:[8,2,-4]}),cmd={...input(sim,white),mode,burn:mode==='guided'};
    const predicted=sim.predict(8,()=>cmd);
    assert.equal(sim.snapshot().tick,0);
    for(let i=0;i<rate*8;i++)sim.advance(1/rate,()=>cmd);
    const actual=sim.snapshot();
    assert.deepEqual(actual.position,predicted.position);
    assert.deepEqual(actual.velocity,predicted.velocity);
    assert.equal(actual.transit,true);
    return actual.position;
  };
  assert.deepEqual(run(30,'explore'),run(120,'guided'));
});

test('releasing the drive or taking manual control smoothly sheds excess speed, X brakes to rest',()=>{
  const sim=flight(),cmd=input(sim,red);
  sim.advance(6,()=>cmd);
  const fast=sim.snapshot();
  assert.ok(speed(fast)>239);
  for(const override of [{mode:'manual'},{brake:true},{slow:true},{burn:false},{lift:1},{strafe:1},{throttle:1},{cruise:true}]){
    const next=sim.predict(dt,()=>({...cmd,...override}));
    assert.equal(next.transit,false);
    assert.equal(next.piloting,false);
    assert.equal(next.transitRelease,true);
    assert.ok(speed(next)<speed(fast)&&speed(next)>speed(fast)-1);
  }
  sim.setPaused(true);sim.advance(2);sim.setPaused(false);
  assert.deepEqual(sim.snapshot().position,fast.position);
  const forecast=new Float64Array(51);
  assert.equal(sim.trajectory(forecast,3),17);
  assert.equal(sim.forecastContact({},3),null);
  assert.equal(speed(sim.predict(5,()=>({brake:true}))),0);
  sim.advance(3);
  const released=sim.snapshot();
  assert.ok(distance(forecast.slice(-3),released.position)<1e-7);
  assert.ok(speed(released)<=config.cruiseSpeed+.000001&&speed(released)>31);
  assert.equal(released.transitRelease,false);
  sim.advance(5,()=>cmd);
  assert.ok(speed(sim.snapshot())>239);
});

test('unpowered inputs and invalid or stale plans cannot engage high speed after recovery',()=>{
  const sim=flight(),state=sim.snapshot(),cmd=input(sim,red);
  for(const bad of [null,{id:'bad',position:[1,2,NaN]},{position:[0,0,0]}])
    assert.equal(transitPlan(state,bad),null);
  for(const block of [{sliding:'amber'},{recoveryFailed:true}])
    assert.equal(transitPlan({...state,...block},red),null);
  sim.advance(1,()=>({...cmd,burn:false}));
  assert.equal(sim.snapshot().transit,false);
  sim.advance(8,()=>cmd);
  assert.ok(speed(sim.snapshot())>239);
  const anchors=sim.safeAnchors();
  assert.ok(anchors.length>0);
  assert.ok(anchors.every(point=>speed(point)<=config.cruiseSpeed+.000001));
  assert.ok(flight({anchors}).recoverRecent());
  sim.recover();
  sim.advance(.25,()=>cmd);
  assert.equal(sim.snapshot().transit,false);
  assert.ok(speed(sim.snapshot())<1);
});

test('a blocked sight line and a crossing velocity are checked independently',()=>{
  const wall={id:'wall',position:[0,0,-200],mu:5,radius:9,kind:'star'};
  const obstacles=[wall];
  const sim=flight({bodies:obstacles,velocity:[0,0,-30]});
  const cmd=input(sim,{id:'far',position:[0,0,-3500]});
  const initial=readTransit(obstacles,sim.snapshot(),cmd.maneuver);
  assert.equal(initial.phase,'blocked');
  assert.equal(initial.blocked,'wall');
  sim.advance(3,()=>cmd);
  const stopped=sim.snapshot();
  assert.ok(stopped.position[2]>-10&&speed(stopped)<.001);
  assert.equal(stopped.recoveries,0);
  const crossing={...stopped,velocity:[200,0,0]};
  const side={...wall,position:[175,0,0]};
  assert.equal(readTransit([side],crossing,cmd.maneuver).blocked,'wall');
  assert.equal(readTransit([side],{...crossing,velocity:[-200,0,0]},cmd.maneuver).blocked,'');
});

test('a high-speed course reversal slows smoothly and returns to the original system',()=>{
  const sim=flight(),outbound=input(sim,red);
  sim.advance(7,()=>outbound);
  const start=sim.snapshot(),back=input(sim,home);
  assert.ok(speed(start)>239);
  sim.advance(dt,()=>back);
  assert.ok(distance(start.velocity,sim.snapshot().velocity)<=cfg.accel*dt+.001);
  sim.advance(18,()=>back);
  const arrived=sim.snapshot();
  assert.ok(readTransit(galaxy,arrived,back.maneuver).arrived);
  assert.equal(arrived.recoveries,0);
});

test('the remote systems retain local gravity and introduce no force on existing B1 routes',()=>{
  const old=createGravity(bodies),now=createGravity(galaxy);
  for(const p of [home.position,[-80,23,48],[1950,-360,-2200],...bodies.map(b=>b.position)])
    assert.deepEqual(now(p,[]),old(p,[]));
  for(const body of galaxy.filter(b=>b.system&&b.kind!=='star')){
    const r=body.radius+3,p=body.position.slice();
    p[0]+=r;
    const v=now(p,[]);
    assert.ok(Math.abs(v[0]+body.mu/r**2)<1e-12);
    assert.equal(v[1],0);
    assert.equal(v[2],0);
  }
});
