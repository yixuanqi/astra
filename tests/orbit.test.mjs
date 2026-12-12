import assert from 'node:assert/strict';
import test from 'node:test';
import {createFlightSession} from '../src/flight.mjs';
import {legacyBodies} from './fixtures.mjs';
import {bodies as current} from '../src/catalog.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {createGravity,createOrbitComputer,createPilot,createTracking,orbitLimits} from '../src/orbit.mjs';

for (const [layout,bodies] of [['A',legacyBodies],['B1',current]]) {
const session = () => createFlightSession({...flightConfig,bodies});
const period = (r,mu) => 2*Math.PI*Math.sqrt(r**3/mu);
const close = (a,b,tol=1e-8) => assert.ok(Math.abs(a-b)<tol,a+' vs '+b);
const norm = v => Math.hypot(...v);
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const plan = {kind:'orbit',id:'blue',height:4,direction:1};
const computer = createOrbitComputer(bodies);
const guided = {mode:'guided',maneuver:plan,burn:true};
const auto = {mode:'explore',maneuver:plan};

const budget=id=>layout==='A'?15:({blue:12,drift:40,rings:45})[id];

test(layout+' / instantaneous apsides, escape, collision and landed states use the selected body', () => {
  const planet = {id:'blue',mu:40,radius:6,position:[0,0,0]};
  const cpu = createOrbitComputer([planet]);
  const s = {position:[10,0,0],velocity:[0,0,-2]};
  const read = () => cpu.read(s,plan);
  const circle = read();
  assert.equal(circle.type,'orbit');
  assert.equal(circle.stable,true);
  for (const key of ['periapsis','apoapsis','altitude']) close(circle[key],4);
  for (const key of ['circular','tangential','targetSpeed']) close(circle[key],2);
  close(circle.eccentricity,0);
  close(circle.radial,0);
  close(circle.power,0);
  assert.equal(cpu.read(s,{...plan,direction:-1}).stable,false);
  s.velocity[2] = -Math.sqrt(40*(2/10-1/15));
  const ellipse = read();
  close(ellipse.periapsis,4);
  close(ellipse.apoapsis,14);
  close(ellipse.eccentricity,1/3);
  assert.equal(ellipse.stable,false);
  s.velocity[2] = -Math.sqrt(8);
  assert.equal(read().type,'flyby');
  assert.equal(read().apoapsis,Infinity);
  s.velocity = [-11,0,0];
  const impact = read();
  assert.equal(impact.type,'impact');
  assert.ok(impact.radial<0 && impact.brakingDistance>impact.altitude && impact.warning);
  s.velocity = [11,0,0];
  assert.equal(read().type,'flyby');
  close(read().brakingDistance,0);
  s.velocity.fill(0);
  s.position[0] = 6+orbitLimits.contact;
  s.landed = 'blue';
  assert.equal(read().type,'landed');
  assert.equal(read().nearSurface,true);
  assert.equal(cpu.read(s,null),null);
});

test(layout+' / 3D preview closes in the correct inclined plane and reverses with direction', () => {
  const state = session().snapshot();
  const geometry = new Float64Array(129*3);
  const reverse = new Float64Array(129*3);
  const body = bodies.find(b=>b.id==='drift');
  const path = {...plan,id:body.id};
  const normal = computer.read(state,path);
  close(norm(normal.up),1);
  close(norm(normal.tangent),1);
  close(dot(normal.up,normal.tangent),0);
  assert.equal(computer.preview(state,path,geometry),129);
  assert.equal(computer.preview(state,{...path,direction:-1},reverse),129);
  for (let i=0;i<129;i++) {
    const p = Array.from(geometry.subarray(i*3,i*3+3),(x,j)=>x-body.position[j]);
    close(norm(p),body.radius+path.height);
    for (let j=0;j<3;j++) close(geometry[3*i+j],reverse[3*(128-i)+j]);
    if (i===32) close(dot(normal.tangent,p),body.radius+path.height);
  }
  assert.equal(computer.preview(state,{id:'hole'},geometry),0);
  assert.equal(computer.preview(state,plan,new Float32Array(4)),0);
  assert.equal(computer.read(state,{...plan,height:-1}).height,orbitLimits.minHeight);
  assert.equal(computer.read(state,{...plan,height:100}).height,orbitLimits.maxHeight);
  const pole = {position:[-20,16,-31],velocity:[0,-1,0]};
  close(norm(computer.read(pole,plan).tangent),1);
});

test(layout+' / the gravity shell preserves local circular motion and rejoins the external field continuously', () => {
  const blue = {id:'blue',position:[0,0,0],radius:10,mu:6};
  const sun = {position:[0,100,0],mu:40};
  const g = createGravity([blue,sun]);
  const at = h=>g([blue.radius+h,0,0],[]);
  const lo=orbitLimits.localHeight, hi=orbitLimits.blendHeight;
  const central = (h)=>-blue.mu/(blue.radius+h)**2;
  close(at(4)[0],central(4));
  close(at(4)[1],0);
  const far = createGravity([{...blue,id:'other'},sun]);
  for (const h of [hi,hi+2]) assert.deepEqual(at(h),far([blue.radius+h,0,0],[]));
  const middle = (lo+hi)/2;
  close(at(middle)[1],far([blue.radius+middle,0,0],[])[1]/2);
  for (const h of [lo,hi]) {
    const left = at(h-1e-5), right = at(h+1e-5);
    for (let j=0;j<3;j++) close(left[j],right[j],3e-8);
  }
});

test(layout+' / manual, guided release and cancellation cut the engine on the next tick', () => {
  const pilot = createPilot(bodies);
  const ship = session();
  const state = ship.snapshot();
  const accel = [0,0,0];
  assert.equal(pilot(state,auto,accel),true);
  assert.ok(norm(accel)>0 && norm(accel)<=orbitLimits.accel+1e-10);
  for (const extra of [{brake:true},{slow:true},{throttle:1},{lift:-1},{strafe:1},{cruise:true}]) {
    assert.equal(pilot(state,{...auto,...extra},accel),false);
    close(norm(accel),0);
  }
  for (const command of [
    {...guided,burn:false}, {...guided,mode:'manual'}, {...auto,maneuver:null},
    {...auto,maneuver:{kind:'land',id:'rings'}}, {...auto,maneuver:{kind:'orbit',id:'hole'}},
  ]) {
    ship.advance(.05,()=>guided);
    assert.ok(ship.snapshot().piloting);
    const coast = ship.predict(1/120);
    ship.advance(1/120,()=>command);
    const s = ship.snapshot();
    assert.deepEqual(s.engine,[0,0,0]);
    assert.equal(s.piloting,false);
    assert.deepEqual(s.velocity,coast.velocity);
    assert.deepEqual(s.position,coast.position);
  }
});

test(layout+' / a blocking body is identified and the powered approach brakes short of it', () => {
  const scene = [
    {id:'blue',position:[0,0,-60],mu:6,radius:10},
    {id:'other',name:'遮挡星',position:[0,0,-21],mu:12,radius:4},
  ];
  const sim = createFlightSession({...flightConfig,bodies:scene,velocity:[0,0,-8]});
  const cpu = createOrbitComputer(scene);
  const o = cpu.read(sim.snapshot(),plan);
  assert.equal(o.blocked,'other');
  assert.match(o.warning,/遮挡星/);
  sim.advance(8,()=>auto);
  const end = sim.snapshot();
  assert.equal(end.recoveries,0);
  assert.ok(end.position[2]<0 && end.position[2]>-4);
  assert.ok(norm(end.velocity)<1e-6);
});

test(layout+' / real catalog, 18 approaches with finite thrust and a full unpowered revolution after first capture', () => {
  const frame = 1/flightConfig.stepHz;
  for (const id of ['blue','drift','rings']) for (const direction of [-1,1]) for (const height of [1,4,12]) {
    const b = bodies.find(body=>body.id===id);
    const ship = session(), s = ship.snapshot(), o = {};
    const maneuver = {...plan,id,direction,height};
    const input = {...guided,maneuver};
    const command = ()=>input;
    const context = [id,direction,height].join(' ');
    let previous, lastTangent;
    for (let i=0;i<budget(id)*flightConfig.stepHz;i++) {
      previous = [...s.position];
      ship.advance(frame,command);
      ship.snapshot(s);
      computer.read(s,maneuver,o);
      assert.ok(norm(s.engine)<=orbitLimits.accel+1e-9,context);
      assert.ok(norm(s.position.map((x,j)=>x-previous[j]))<=flightConfig.cruiseSpeed*frame,context);
      assert.ok(!o.blocked && !s.recoveries,context);
      if (lastTangent) assert.ok(dot(lastTangent,o.tangent)>.999,context);
      lastTangent = [...o.tangent];
      if (o.stable) break;
    }
    assert.ok(o.stable,context);
    assert.ok(dot(o.tangent,s.velocity)>0,context);
    input.burn = false;
    const full = period(b.radius+height,b.mu);
    const start = [...o.up];
    const insertion=s.tick;
    let angle = 0, error=0;
    // Verify the swept angle, not just endpoints which could also match at rest.
    for (let i=0;i<Math.ceil(full*10)+3;i++) {
      previous = [...o.up];
      ship.advance(.1,command);
      ship.snapshot(s);
      computer.read(s,maneuver,o);
      assert.deepEqual(s.engine,[0,0,0]);
      assert.ok(!s.piloting && !s.recoveries && !s.landed && o.stable,context);
      close(o.altitude,height,.05);
      error=Math.max(error,Math.abs(o.altitude-height));
      angle += Math.acos(Math.min(1,dot(o.up,previous)));
    }
    assert.ok(angle>=2*Math.PI && dot(start,o.up)>.998,context);
    console.log('S04',layout,context,insertion,error,angle,dot(start,o.up));
  }
});

test(layout+' / continuous orbit, controlled descent, surface hold, launch and reverse-direction insertion', () => {
  for (const id of ['blue','drift']) {
    const sim = session(), s = sim.snapshot();
    const maneuver = {...plan,id};
    const command = ()=>({...auto,maneuver});
    sim.advance(layout==='A'?13:budget(id),command);
    sim.snapshot(s);
    assert.equal(computer.read(s,maneuver).stable,true);
    maneuver.kind = 'land';
    let speed, tangent;
    for (let i=0;i<120*8 && !s.landed;i++) {
      speed = norm(s.velocity);
      sim.advance(1/120,command);
      sim.snapshot(s);
      const o = computer.read(s,maneuver);
      if (tangent) assert.ok(dot(o.tangent,tangent)>.999);
      tangent = o.tangent;
      assert.equal(s.recoveries,0);
    }
    assert.ok(speed<flightConfig.touchdownSpeed);
    assert.equal(s.landed,id);
    assert.deepEqual(s.velocity,[0,0,0]);
    close(computer.read(s,maneuver).altitude,orbitLimits.contact);
    sim.advance(3);
    assert.deepEqual(sim.snapshot().position,s.position);
    maneuver.direction = -1;
    maneuver.kind = 'launch';
    sim.advance(1/120,command);
    const liftoff = sim.snapshot();
    assert.equal(liftoff.landed,null);
    assert.ok(norm(liftoff.velocity)>0 && norm(liftoff.velocity)<.1);
    assert.ok(computer.read(liftoff,maneuver).altitude>orbitLimits.contact);
    sim.advance(6,command);
    const orbit = sim.snapshot();
    assert.equal(orbit.recoveries,0);
    assert.equal(computer.read(orbit,maneuver).stable,true);
  }
});

test(layout+' / guidance and replay stay deterministic at 30, 60 and 120 Hz, including a cut and relight', () => {
  const input = tick => tick<160 ? guided : tick<210 ? {...guided,burn:false} :
    tick<900 ? guided : tick<1650 ? {...auto,maneuver:{...plan,kind:'land'}} :
    {...auto,maneuver:{...plan,kind:'launch',height:6}};
  const play = hz => {
    const ship = session();
    const forecast = ship.predict(20,input);
    assert.equal(ship.snapshot().tick,0);
    for (let n=0;n<20*hz;n++) ship.advance(1/hz,input);
    assert.deepEqual(ship.snapshot(),forecast);
    assert.ok(!forecast.recoveries && !forecast.landed);
    close(computer.read(forecast,{...plan,height:6}).altitude,6,.001);
    return forecast;
  };
  const expected = play(120);
  assert.deepEqual(play(30),expected);
  assert.deepEqual(play(60),expected);
});

test(layout+' / full-speed smart cruise starts braking before the stopping limit and holds above both distant planets',()=>{
  for (const id of ['rings','drift']) {
    const b=bodies.find(body=>body.id===id);
    const sim=session();
    if (layout==='B1') sim.advance(3,()=>({mode:'explore',aim:b.position}));
    const command={mode:'explore',aim:b.position,cruise:true};
    let top=0, nearest=Infinity, margin=null;
    const altitude=s=>norm(s.position.map((v,j)=>v-b.position[j]))-b.radius;
    sim.advance(layout==='A'?22:budget(id)+6,(tick,s)=>{
      const h=altitude(s), speed=norm(s.velocity);
      nearest=Math.min(nearest,h);
      top=Math.max(top,speed);
      if (s.approachId===id && margin===null) {
        margin=h-flightConfig.approachHeight-speed**2/(2*flightConfig.brakeAccel);
      }
      return command;
    });
    const end=sim.snapshot();
    close(top,flightConfig.cruiseSpeed);
    assert.ok(margin>flightConfig.cruiseSpeed,id+' insufficient braking margin '+margin);
    assert.ok(nearest>flightConfig.approachHeight-.01,id);
    assert.equal(end.recoveries,0);
    assert.equal(end.approachId,id);
    close(altitude(end),flightConfig.approachHeight,.01);
    assert.ok(norm(end.velocity)<.01);
    sim.advance(1/120,()=>({mode:'explore'}));
    assert.deepEqual(sim.snapshot().engine,[0,0,0]);
  }
});

test(layout+' / emergency braking from cruise against gravity preserves the computed clearance',()=>{
  const {cruiseSpeed,brakeAccel}=flightConfig;
  for (const b of bodies.filter(b=>b.radius>0)) {
    const reserve=3;
    const worstGravity=b.mu/(b.radius+reserve)**2;
    const stop=cruiseSpeed**2/(2*(brakeAccel-worstGravity));
    const position=[...b.position];
    position[2]+=b.radius+reserve+stop;
    const sim=createFlightSession({...flightConfig,bodies:[b],position,velocity:[0,0,-cruiseSpeed]});
    sim.advance(cruiseSpeed/(brakeAccel-worstGravity)+.1,()=>({mode:'manual',brake:true}));
    const end=sim.snapshot();
    assert.equal(end.recoveries,0,b.id);
    assert.ok(end.position[2]-b.position[2]-b.radius>=reserve-1e-8,b.id);
    assert.ok(position[2]-end.position[2]>=cruiseSpeed**2/(2*brakeAccel)-.01,b.id);
    close(norm(end.velocity),0);
  }
});

test(layout+' / automatic tracking uses the current tick pose and a throttle takeover is identical at 30/60/120 Hz', () => {
  function run(hz) {
    const ship = session(), track = createTracking(bodies);
    const command = {...guided};
    const follow = (tick,state) => {
      assert.equal(state.tick,tick);
      return track(state,command);
    };
    const expected = ship.predict(2,follow);
    for (let i=0;i<2*hz;i++) {
      // The input sampler clears references before each frame. Several
      // physics steps can consume the same command and update the local aim.
      command.aim = command.up = null;
      ship.advance(1/hz,follow);
    }
    const guidedPose = ship.snapshot();
    assert.deepEqual(guidedPose,expected);
    assert.ok(guidedPose.piloting && norm(guidedPose.angularVelocity)>.01);
    const takeover = {mode:'guided',throttle:1};
    for (let i=0;i<hz;i++) ship.advance(1/hz,()=>takeover);
    const finalPose = ship.snapshot();
    assert.ok(!finalPose.piloting && finalPose.throttle>.99);
    assert.notDeepEqual(finalPose.position,guidedPose.position);
    return {guidedPose,finalPose};
  }
  const expected = run(120);
  assert.deepEqual(run(60),expected);
  assert.deepEqual(run(30),expected);
});

test(layout+' / maneuver tracking respects manual control and changes its pitch for launch and descent', () => {
  const s = session().snapshot(), track = createTracking(bodies);
  for (const override of [
    {mode:'manual'},{maneuver:null},{yaw:1},{pitch:-1},{aim:[0,0,-1]},{up:[1,0,0]},
  ]) {
    const command = {...guided,...override};
    const initial = structuredClone(command);
    track(s,command);
    assert.deepEqual(command,initial);
  }
  const near = {...s,position:bodies.find(b=>b.id===plan.id).position.map((v,i)=>i===2?v+10.04:v)};
  const landing = track(near,{...guided,maneuver:{...plan,kind:'land'}});
  const down = dot(landing.aim,landing.up);
  close(norm(landing.aim),1);
  const launch = track(near,{...guided,maneuver:{...plan,kind:'launch'}});
  close(norm(launch.aim),1);
  assert.ok(down<-.20 && dot(launch.aim,launch.up)>-.005);
});

}
