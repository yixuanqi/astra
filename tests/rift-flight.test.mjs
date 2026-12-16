import test from 'node:test';
import assert from 'node:assert/strict';
import {Ray,Vector3,Quaternion} from 'three';
import {flightGalaxy as bodies,flightSystems as systems} from '../src/catalog.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig,recoveryConfig} from '../src/tuning.mjs';
import {firstContact} from '../src/recovery.mjs';
import {createRig} from '../src/camera.mjs';
import {createReentry} from '../src/reentry.mjs';
import {readTransit,transitPlan} from '../src/transit.mjs';
import {readCruise,cruisePlan} from '../src/cruise.mjs';
import {createRiftPlan,readRift,hasRift,riftEntry,riftExit,riftMid,riftOrigin,riftPaths,
  riftPoint,riftLocal,riftRay,riftRocks,riftClearance,riftSkin} from '../src/rift.mjs';

const dt=1/120,zero=[0,0,0],forward=riftEntry.map(x=>x/Math.hypot(...riftEntry));
const vec=p=>new Vector3(...p);
const quaternion=new Quaternion().setFromUnitVectors(vec([0,0,-1]),vec(forward)).toArray();
const dist=(a,b)=>vec(a).distanceTo(vec(b));
const close=(a,b,e=1e-8)=>assert.ok(Math.abs(a-b)<e,a+' vs '+b);
const play=(options={})=>createFlightSession({...flightConfig,bodies,...options});
const at=(position,options={})=>play({position,velocity:zero,quaternion,...options});

test('the same outward faces feed rendering, section cuts, optical rays and swept contact',()=>{
  assert.equal(riftRocks.length,50);
  const triangles=[];
  for(const r of riftRocks){
    assert.ok(Object.isFrozen(r)&&Object.isFrozen(r.vertices)&&Object.isFrozen(r.faces));
    assert.equal(r.faces.length,r.planes.length);
    const points=r.vertices.map(vec),center=vec(r.center);
    for(const [i,face] of r.faces.entries()){
      const {normal,offset}=r.planes[i],n=vec(normal);
      assert.ok(face.length>=3);
      for(const k of face)close(points[k].clone().sub(center).dot(n),offset);
      for(const p of points)assert.ok(p.clone().sub(center).dot(n)<=offset+1e-8);
      for(let k=2;k<face.length;k++){
        const [a,b,c]=[points[face[0]],points[face[k-1]],points[face[k]]];
        assert.ok(b.clone().sub(a).cross(c.clone().sub(a)).dot(n)>0,r.id);
        triangles.push([a,b,c]);
      }
    }
  }
  // Independent ray-triangle intersections on the actual display faces,
  // including distant fragments, oblique approaches and misses.
  for(const eye of [riftOrigin,riftEntry,riftMid.narrow,riftExit]){
    for(const end of [...riftRocks.map(r=>r.center),...Object.values(riftMid),riftEntry,riftExit]){
      const origin=vec(eye),direction=vec(end).sub(origin),length=direction.length();
      if(length===0)continue;
      const ray=new Ray(origin,direction.normalize()),p=new Vector3();
      let nearest=Infinity;
      for(const [a,b,c] of triangles)if(ray.intersectTriangle(a,b,c,true,p))
        nearest=Math.min(nearest,origin.distanceTo(p));
      const hit=riftRay(eye,end);
      if(nearest>length)assert.equal(hit,null);
      else close(hit.t*length,nearest);
    }
  }
  for(const p of [riftOrigin,riftEntry,riftMid.wide,riftMid.narrow,riftExit])
    close(dist(p,riftPoint(...riftLocal(p))),0);
  const eye=riftRay(riftEntry,riftExit),skin=riftRay(riftEntry,riftExit,riftSkin,true);
  assert.equal(eye.id,'rock-0');assert.ok(skin.t<eye.t);
  close(riftClearance(skin.position),riftSkin);
  const tangent=vec(eye.normal).cross(vec([0,1,0])).normalize();
  const offset=(p,k)=>vec(p).addScaledVector(tangent,k).toArray();
  assert.equal(riftRay(offset(eye.position,-.2),offset(eye.position,.2)).id,'rock-0');
  assert.equal(riftRay(offset(skin.position,-.2),offset(skin.position,.2),riftSkin,true),null);
  assert.equal(riftRay(skin.position,riftEntry,riftSkin,true),null);
  close(riftRay(skin.position,riftExit,riftSkin,true).t,0);
  const out={};
  assert.equal(firstContact(riftEntry,riftExit,bodies,null,out,false).id,'rift');close(out.fraction,eye.t);
  assert.equal(firstContact(riftEntry,riftExit,bodies,null,out).id,'rift');close(out.fraction,skin.t);
  const foreground={id:'near',position:riftPoint(0,0,4),radius:1};
  assert.equal(firstContact(riftEntry,riftExit,[...bodies,foreground]),foreground);
});

test('all 240 port lanes remain clear, but direct cruise through the spine must brake',()=>{
  let total=0;
  for(const a of systems)for(const b of systems)if(a!==b){
    assert.equal(riftRay(a.position,b.position,6),null,a.id+' to '+b.id);
    total++;
  }
  assert.equal(total,240);
  for(const a of [systems[0],...bodies.filter(b=>!b.system)])for(const b of bodies)
    assert.equal(riftRay(a.position,b.position,6),null,a.id+' to '+b.id);
  const s=at(riftExit).snapshot();
  assert.equal(readTransit(bodies,s,transitPlan(s,systems[0])).blocked,'rift');
  assert.equal(readCruise(bodies,s,cruisePlan(s,systems[0])).blocked,'rift');
  assert.ok(hasRift(bodies));
  const shifted=bodies.map(b=>({...b,position:b.position.map(x=>x+1)}));
  assert.ok(!hasRift(shifted));
  assert.equal(firstContact(riftEntry,riftExit,shifted),null);
  assert.equal(createRiftPlan(zero,'warp'),null);
  assert.equal(createRiftPlan(zero,'exit','other'),null);
  assert.equal(createRiftPlan([0,NaN,1],'exit'),null);
  assert.equal(readRift(s,createRiftPlan(s.position,'home')).blocked,'');
});

test('a hidden scan cannot accumulate and the near plane stays outside rock at high aspect ratios',()=>{
  const hidden={id:'distant',position:riftExit,scanRange:80,radius:0};
  for(const rift of [true,false]){
    const sim=at(riftEntry,{bodies:[...bodies,hidden],rift});
    sim.advance(1,()=>({scan:true,brake:true}));
    const s=sim.snapshot();
    assert.equal(s.discoveries.includes('distant'),!rift);
    assert.equal(s.scanProgress,rift?0:1);
  }
  const skin=riftRay(riftEntry,riftExit,riftSkin,true);
  const p=vec(skin.position).addScaledVector(vec(skin.normal),.0001).toArray();
  const state=at(p).snapshot(),rig=createRig(bodies);
  for(const [w,h] of [[1920,1080],[844,390],[390,844],[3840,1080]]){
    rig.resize(w,h);rig.magnify(1.3);rig.look(.5,.25);rig.update(state,dt,false);
    const cam=rig.camera;
    for(const x of [-1,1])for(const y of [-1,1]){
      const d=vec(rig.ray(x,y)).normalize();
      const end=vec(p).addScaledVector(d,cam.near/d.dot(cam.getWorldDirection(new Vector3()))).toArray();
      assert.ok(riftClearance(end)>0);assert.equal(riftRay(p,end),null);
    }
  }
});

test('an unbounded lab step crossing the entire fracture still forecasts one contact and a safe withdrawal',()=>{
  const sim=createFlightSession({bodies,position:riftEntry,velocity:forward.map(n=>n*7200),quaternion});
  const start=sim.snapshot(),forecast=sim.forecastContact(),future=sim.predict(dt);
  assert.deepEqual(sim.snapshot(),start);
  assert.equal(sim.trajectory(new Float64Array(120*3),.5),1);
  assert.equal(forecast.kind,'rift');
  close(forecast.time,dt*forecast.fraction);
  close(riftClearance(forecast.position),riftSkin);
  sim.advance(dt);
  const s=sim.snapshot();
  assert.deepEqual(s,future);
  close(s.contact.fraction,forecast.fraction);
  close(s.contact.normalSpeed,forecast.normalSpeed);
  assert.equal(s.contact.rockId,'rock-0');
  assert.equal(s.contact.source,'local');
  assert.equal(s.contact.result,'rescue');
  assert.equal(s.recoveries,1);
  assert.equal(s.landed,null);
  assert.equal(s.sliding,null);
  assert.deepEqual(s.position,riftEntry);
  assert.equal(sim.forecastContact({},recoveryConfig.forecastSeconds),null);
  assert.throws(()=>at(riftRocks[0].center),/Spawn inside contact layer/);
});

function fly(sim,to,route='wide',mode='explore'){
  const s=sim.snapshot(),start=s.tick,plan=createRiftPlan(s.position,to,route);
  const command={mode,maneuver:plan,burn:true},o={};
  let min=Infinity;
  for(let i=0;i<4600;i++){
    readRift(s,plan,o);
    assert.equal(o.blocked,'',route+' '+to);
    if(o.arrived)return {ticks:s.tick-start,min};
    command.aim=o.aim;
    sim.advance(dt,()=>command);
    sim.snapshot(s);
    assert.equal(s.piloting,true);
    assert.equal(s.warning,null);
    assert.equal(s.recoveries,0);
    assert.ok(Math.hypot(...s.engine)<=flightConfig.cruiseAccel+1e-8);
    min=Math.min(min,riftClearance(s.position)-riftSkin);
  }
  assert.fail(route+' '+to+' did not arrive');
}

test('stock ship flies both passages both ways, can stop at either bend, then leaves for B1',t=>{
  for(const route of ['wide','narrow']){
    const sim=play(),threshold=route==='wide'?2:.7;
    for(const to of ['entry','exit','mid','entry','home']){
      const {ticks,min}=fly(sim,to,route,route==='wide'?'explore':'guided');
      t.diagnostic(route+' '+to+' · '+ticks+' ticks · '+min.toFixed(4)+' u');
      assert.ok(min>threshold);
      const state=sim.snapshot();
      const goal={entry:riftEntry,exit:riftExit,mid:riftMid[route],home:riftOrigin}[to];
      assert.ok(dist(state.position,goal)<.04);
      assert.ok(Math.hypot(...state.velocity)<.02);
      assert.deepEqual(state.records,[]);
      if(to==='mid'){
        assert.equal(riftRay(state.position,riftEntry),null);
        assert.equal(riftRay(state.position,riftExit),null);
        assert.equal(riftRay(state.position,riftMid[route==='wide'?'narrow':'wide']).id,'rock-0');
        sim.setPaused(true);
        sim.advance(20,()=>({cruise:true}));
        assert.deepEqual(sim.snapshot(),state);
        sim.setPaused(false);
      }
    }
  }
});

test('a lateral approach rounds the wall, stale directions and a planet in the approach are reported',()=>{
  const sim=play({position:[0,0,-120]});
  assert.ok(riftRay(sim.snapshot().position,riftEntry));
  fly(sim,'entry');
  const blue=bodies.find(b=>b.id==='blue');
  const behind=blue.position.map((x,i)=>x+.3*(x-riftEntry[i]));
  const hidden=at(behind).snapshot();
  assert.equal(readRift(hidden,createRiftPlan(behind,'entry')).blocked,'blue');
  const stale=createRiftPlan(riftMid.wide,'exit','wide');
  assert.equal(readRift(at(riftMid.narrow).snapshot(),stale).blocked,'rift');
});

test('takeover, coasting, replanning from the opposite side and turning back preserve live physics',()=>{
  const sim=at(riftEntry);
  const maneuver=createRiftPlan(riftEntry,'exit','narrow');
  for(const command of [{mode:'manual',burn:true},{mode:'guided'}]){
    sim.advance(dt,()=>({...command,maneuver}));
    assert.equal(sim.snapshot().piloting,false);
  }
  const guide=()=>({mode:'guided',burn:true,maneuver});
  const expected=sim.predict(3,guide);
  sim.advance(3,guide);
  assert.deepEqual(sim.snapshot(),expected);
  const before=sim.snapshot();
  sim.advance(dt,()=>({mode:'guided',maneuver}));
  const coast=sim.snapshot();
  assert.equal(coast.piloting,false);
  assert.ok(dist(before.velocity,coast.velocity)<.001);
  sim.advance(.15,()=>({mode:'explore',maneuver,strafe:.55}));
  assert.equal(sim.snapshot().piloting,false);
  fly(sim,'entry','narrow');
  fly(sim,'mid','wide');
  const cross=fly(sim,'mid','narrow');
  assert.ok(cross.min>.7&&cross.ticks>1200);
  fly(sim,'home','narrow');
});

test('a real fast approach warns before impact, forecasts a coast and permits fresh controls after one rescue',()=>{
  const sim=play();
  fly(sim,'entry');
  sim.advance(.25,()=>({brake:true}));
  const command=()=>({mode:'explore',throttle:1,epoch:0});
  let s=sim.snapshot(),warning=null;
  for(let i=0;i<400&&!s.contact;i++){
    sim.advance(dt,command);
    s=sim.snapshot(s);
    if(s.warning&&!warning){
      warning=s.warning;
      assert.equal(warning.id,'rift');
      assert.equal(warning.urgent,false);
      const forecast=sim.forecastContact();
      assert.equal(forecast.rockId,warning.rockId);
      assert.equal(sim.predict(1,()=>({brake:true})).contact,null);
    }
  }
  assert.ok(warning&&s.contact);
  assert.ok(s.contact.normalSpeed>10);
  close(warning.tick+warning.time/dt,s.contact.tick-1+s.contact.fraction,1e-5);
  assert.equal(s.contact.source,'trail');
  assert.equal(s.contact.result,'rescue');
  assert.equal(s.inputEpoch,1);
  assert.ok(s.contact.trials<=recoveryConfig.trials);
  sim.advance(5,command);
  const safe=sim.snapshot();
  assert.equal(safe.throttle,0);assert.equal(safe.recoveries,1);
  sim.advance(.1,()=>({mode:'explore',strafe:1,epoch:1}));
  assert.ok(sim.snapshot().strafe>0);
});

test('recovery preserves valid anchors but rejects positions, coasts and residual headings inside new hulls',()=>{
  const sim=at(riftEntry);
  sim.advance(1,()=>({brake:true}));
  const [point]=sim.safeAnchors();
  const current=play({anchors:[point]});
  assert.equal(current.recoverRecent(),true);
  assert.ok(dist(current.snapshot().position,riftEntry)<.01);
  for(const [position,speed,reason] of [[riftRocks[0].center,0,'clearance'],[riftEntry,4,'collision'],
      [riftEntry,1,'inbound'],[riftMid.narrow,0,'clearance']]){
    const anchors=[{...point,position,velocity:forward.map(n=>n*speed)}];
    assert.equal(play({anchors,rift:false}).safeAnchors().length,1);
    const checked=play({anchors});
    assert.deepEqual(checked.safeAnchors(),[]);
    assert.deepEqual(checked.snapshot().rejections,[reason]);
    assert.equal(checked.recoverRecent(),false);
  }
});

test('rescue camera withdraws without crossing a shard, fades on a blocked chord and yields to input',t=>{
  const sim=at(riftEntry,{velocity:forward.map(n=>n*12)}),film=createReentry(bodies);
  let state=sim.snapshot(),last;
  while(state.tick<360&&!state.contact){
    last=state;
    film.remember(state);
    sim.advance(.025);
    state=sim.snapshot();
  }
  assert.equal(state.contact.kind,'rift');
  film.begin(state,true);
  const first=film.pose(state);
  assert.equal(film.phase,'retreat');
  assert.deepEqual(first.position,last.position);
  assert.deepEqual(film.pose(state),first);
  const start=state.tick,distance=dist(last.position,state.position);
  let prior=first.position,peak=0;
  while(film.phase&&state.tick-start<=180){
    sim.advance(.025);
    state=sim.snapshot();
    const view=film.pose(state);
    assert.ok(!view.retreatOpacity);
    assert.equal(riftRay(prior,view.position,riftSkin,true),null);
    peak=Math.max(peak,dist(prior,view.position)/distance);
    prior=view.position;
  }
  assert.equal(film.phase,'');
  assert.ok(state.tick-start>=99&&state.tick-start<=174);
  assert.ok(peak<.07);
  t.diagnostic('retreat · '+(state.tick-start)/.12+' ms · '+(100*peak).toFixed(3)+' % peak');
  for(const [motion,position] of [[false,state.position],[true,riftExit]]){
    const pose={...state,position};
    film.remember(last);film.begin(pose,motion);
    assert.equal(film.phase,'fade');
    assert.ok(film.pose(pose).retreatOpacity<.1);
    const done={...pose,tick:pose.tick+45};
    assert.equal(film.pose(done),done);
  }
  film.remember(last);film.begin(state,true);
  assert.equal(film.phase,'retreat');
  assert.equal(film.pose(state,true),state);
  assert.equal(film.phase,'');
});

// No plan, assisted steering or injected poses. Aim like a tap on a point
// in the sky and change only W / X at 10 Hz, stopping at each bend.
test('manual flight can take both branches with aim, throttle and brake alone',t=>{
  for(const line of ['wide','narrow']){
    const sim=play();
    let gap=Infinity;
    const back=line==='wide'?'narrow':'wide';
    const stops=[...riftPaths[line],...riftPaths[back].slice(0,-1).reverse(),riftOrigin];
    for(const target of stops){
      let reached=false;
      for(let frame=0;frame<600;frame++){
        const s=sim.snapshot(),offset=vec(target).sub(vec(s.position));
        const d=offset.length(),speed=vec(s.velocity).length();
        if(d<.19&&speed<.02){reached=true;break}
        const aim=offset.normalize();
        const turn=aim.dot(vec(s.forward))<.999;
        const brake=turn||d<.16+.1*speed+speed*speed/(2*flightConfig.brakeAccel);
        const throttle=Number(!brake&&speed<Math.min(d*.9+1,3));
        sim.advance(.1,()=>({mode:'manual',aim:aim.toArray(),throttle,brake}));
        const next=sim.snapshot();
        assert.equal(next.piloting,false);
        assert.equal(next.recoveries,0);
        gap=Math.min(gap,riftClearance(next.position)-riftSkin);
      }
      assert.ok(reached,'could not reach '+target+' from '+sim.snapshot().position);
    }
    assert.ok(gap>.5);
    t.diagnostic(line+' outbound and '+back+' home, '+sim.snapshot().tick+' ticks, clearance '+gap);
  }
});
