import test from 'node:test';
import assert from 'node:assert/strict';
import {createRig} from '../src/camera.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createInput} from '../src/input.mjs';
import {createRocket} from '../src/rocket.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {orbitLimits} from '../src/orbit.mjs';
import {legacyBodies} from './fixtures.mjs';
import {bodies} from '../src/catalog.mjs';

const ship = (options={}) => createFlightSession({...flightConfig,velocity:[0,0,0],...options});
const play = (sim, seconds, cmd) => {
  sim.advance(seconds,()=>cmd);
  return sim.snapshot();
};
const close = (x,y,epsilon=1e-8) => assert.ok(Math.abs(x-y)<epsilon, x+' vs '+y);
const sameVector = (actual, expected, epsilon) => expected.forEach((n,i)=>close(actual[i],n,epsilon));
const surface = {id:'blue',position:[0,0,0],radius:10,mu:6,scanRange:32};

test('cross thrust follows ship axes, including roll, without changing the nose', () => {
  const sim = ship();
  const diagonal = play(sim,1,{mode:'manual',strafe:-1,lift:.5});
  const a = flightConfig.strafeAccel;
  sameVector(diagonal.velocity,[-a,.5*a,0]);
  sameVector(diagonal.position,[-.5*a,.25*a,0]);
  sameVector(diagonal.forward,[0,0,-1]);
  const banked = ship({quaternion:[0,0,Math.SQRT1_2,Math.SQRT1_2]});
  const up = play(banked,1,{mode:'manual',strafe:1});
  sameVector(up.velocity,[0,a,0]);
  sameVector(up.forward,[0,0,-1]);
});

test('assistance damps only uncommanded lateral motion during forward thrust', () => {
  const drift = {velocity:[2,1,-.5]};
  const guided = ship(drift), manual = ship(drift), explore = ship(drift);
  for (const [mode,sim] of [['guided',guided],['manual',manual],['explore',explore]]) {
    sameVector(play(sim,1,{mode}).velocity,drift.velocity);
    const v = play(sim,1,{mode,throttle:1}).velocity;
    sameVector(play(sim,1,{mode,yaw:.7}).velocity,v);
  }
  const a = explore.snapshot().velocity[0], b = guided.snapshot().velocity[0];
  assert.ok(a > 0 && a < b && b < 2);
  close(manual.snapshot().velocity[0],2);
  const mixed = play(ship(drift),1,{mode:'guided',throttle:1,strafe:1});
  close(mixed.velocity[0],2+flightConfig.strafeAccel);
});

test('smart cruise slows on a direct approach, leaves open space clear and releases into free fall', () => {
  const blue = bodies.find(b=>b.id==='blue');
  const sim = createFlightSession({...flightConfig,bodies});
  const hold = play(sim,12,{mode:'explore',cruise:true,aim:blue.position});
  assert.equal(hold.approachId,'blue');
  assert.equal(hold.recoveries,0);
  assert.equal(hold.landed,null);
  const at = p=>Math.hypot(...p.map((value,i)=>value-blue.position[i]))-blue.radius;
  close(at(hold.position),flightConfig.approachHeight,.01);
  const coast = play(sim,1,{mode:'explore'});
  assert.equal(coast.approachId,null);
  assert.ok(at(coast.position) < at(hold.position));
  sameVector(coast.engine,[0,0,0]);
  const depart = play(createFlightSession({...flightConfig,bodies}),6,{mode:'explore',cruise:true});
  assert.equal(depart.approachId,null);
  assert.equal(depart.recoveries,0);
  assert.ok(depart.position[2] < -120);
});

test('A / smart approach protects off-centre intercepts and lets a clear flyby cruise through', () => {
  const bodies=legacyBodies;
  const blue = bodies.find(b=>b.id==='blue');
  for (const offset of [4,6,-6,12]) {
    const sim = createFlightSession({...flightConfig,bodies});
    const command = {mode:'explore',cruise:true,aim:[-20+offset,2,-31]};
    let lowest = Infinity, assisted = 0, offAxis = 0;
    sim.advance(15,(tick,s)=>{
      const delta = blue.position.map((x,j)=>x-s.position[j]), d = Math.hypot(...delta);
      lowest = Math.min(lowest,d-blue.radius);
      if (s.approachId==='blue') {
        assisted++;
        if (delta.reduce((sum,x,j)=>sum+x*s.forward[j],0)<.94*d) offAxis++;
      }
      return command;
    });
    assert.equal(sim.snapshot().recoveries,0);
    assert.ok(lowest>flightConfig.approachHeight-.01);
    if (offset===12) {
      assert.equal(assisted,0);
      assert.ok(sim.snapshot().position[2]<-300);
    } else {
      assert.ok(assisted>300);
      assert.ok(offAxis>0);
    }
  }
});

test('progressive slowdown allows low speed trimming and never becomes reverse thrust', () => {
  const pilot = ship({velocity:[.7,0,0]});
  const trim = play(pilot,.05,{mode:'guided',slow:true});
  assert.ok(trim.slowing && !trim.braking);
  assert.ok(trim.velocity[0] > .59 && trim.velocity[0] < .7);
  const stop = play(pilot,2,{mode:'guided',slow:true,throttle:1,cruise:true});
  sameVector(stop.velocity,[0,0,0]);
  close(stop.throttle,0);
  const urgent = play(ship({velocity:[.7,0,0]}),.05,{mode:'guided',brake:true});
  assert.ok(urgent.velocity[0] < .1);
  assert.ok(play(pilot,.1,{mode:'manual',throttle:-1}).velocity[2] > 0);
  const held = ship({bodies:[{position:[0,0,-2.5],mu:22,radius:2.1}]});
  sameVector(play(held,1,{mode:'guided',slow:true}).position,[0,0,0]);
  assert.ok(play(held,.1,{mode:'guided'}).velocity[2]<0);
});

test('aim slews smoothly to a display ray, including during a burn and from the opposite hemisphere', () => {
  const rig = createRig(), sim = ship();
  rig.resize(1366,768);
  rig.update(sim.snapshot(),0,true);
  const aim = rig.ray(.6,.55);
  assert.ok(aim[0]>0 && aim[1]>0 && aim[2]<0);
  const first = play(sim,1/120,{mode:'guided',aim});
  assert.ok(first.forward[0]>0 && first.forward[0]<aim[0]*.01);
  const facing = play(sim,3,{mode:'guided',aim});
  sameVector(facing.forward,aim,2e-6);
  sameVector(facing.velocity,[0,0,0]);
  play(sim,.3,{mode:'guided',throttle:1});
  const behind = facing.forward.map(n=>-n);
  const redirected = play(sim,5,{mode:'guided',aim:behind,throttle:1});
  sameVector(redirected.forward,behind,2e-6);
  assert.ok(redirected.velocity[2]>0);
});

test('planet-relative roll leveling yields to manual input even during a maneuver', () => {
  const sim = ship({quaternion:[0,0,Math.SQRT1_2,Math.SQRT1_2]});
  const auto = {mode:'guided',aim:[0,0,-1],up:[0,1,0]};
  const level = play(sim,5,auto);
  sameVector(level.quaternion,[0,0,0,1],1e-5);
  const manual = play(sim,.5,{...auto,roll:1});
  assert.ok(manual.angularVelocity[2]<-1);
  sameVector(manual.forward,level.forward);
});

test('real-time controls replay identically at all three frame rates, including the forecast', () => {
  const controls = tick => ({
    mode:tick<480?'guided':'manual',aim:tick<180?[.4,.2,-1]:[-.3,.8,-1],
    throttle:tick<330?1:0,strafe:tick>120 && tick<230?.7:0,lift:tick<125?-.6:0,
    slow:tick>400 && tick<460, brake:tick>560,roll:tick>360?.1:0,
  });
  const run = hz => {
    const sim = ship({bodies});
    const projected = sim.predict(5,controls);
    for (let i=0;i<5*hz;i++) sim.advance(1/hz,controls);
    assert.deepEqual(sim.snapshot(),projected);
    return projected;
  };
  const result = run(120);
  assert.equal(result.recoveries,0);
  assert.deepEqual(run(60),result);
  assert.deepEqual(run(30),result);
});

test('soft contact, stationary steering, vertical lift, ballistic return and high-speed recovery', () => {
  const setup = {bodies:[surface],position:[10.12,0,0],velocity:[-.12,0,0]};
  const sim = ship(setup);
  const contact = play(sim,1,{mode:'manual'});
  assert.equal(contact.landed,'blue');
  sameVector(contact.position,[10+orbitLimits.contact,0,0]);
  sameVector(contact.velocity,[0,0,0]);
  const turned = play(sim,1,{mode:'manual',yaw:-1,roll:1});
  assert.ok(turned.forward[0]<0);
  sameVector(turned.position,contact.position);
  assert.equal(play(sim,.5,{mode:'manual',throttle:1}).landed,'blue');
  assert.equal(sim.trajectory(new Float32Array(48)),1);
  const up = play(sim,.04,{mode:'manual',lift:1});
  assert.equal(up.landed,null);
  assert.ok(up.velocity[0]>.1 && up.position[0]>contact.position[0]);
  close(up.velocity[1],0);
  close(up.velocity[2],0);
  const returnTrip = play(sim,8,{mode:'manual'});
  assert.equal(returnTrip.landed,'blue');
  assert.equal(returnTrip.recoveries,0);
  const hard = ship({...setup,velocity:[-.65,0,0]});
  assert.equal(play(hard,.2,{mode:'guided'}).recoveries,1);
  const gas = ship({...setup,bodies:[{...surface,id:'rings'}]});
  const onGiant = play(gas,1,{mode:'manual'});
  assert.equal(onGiant.recoveries,1);
  assert.equal(onGiant.landed,null);
});

test('side jets share a material and geometry, respond to lateral thrust and go dark on release', () => {
  const rocket = createRocket(), jets = [];
  rocket.root.traverse(o=>{if (o.name.startsWith('jet-')) jets.push(o);});
  assert.ok(jets.length>=4);
  assert.ok(jets.every(j=>!j.visible && j.geometry===jets[0].geometry && j.material===jets[0].material));
  rocket.update(.5,{strafe:1});
  const live = jets.filter(j=>j.visible);
  assert.equal(live.length,1);
  assert.ok(live[0].position.x<0);
  rocket.update(.6,{lift:1});
  assert.equal(jets.filter(j=>j.visible).length,2);
  rocket.update(.7,{});
  assert.ok(jets.every(j=>!j.visible));
  rocket.dispose();
});

test('the three landing struts absorb touchdown, hold the pad plane and retract without reallocating', () => {
  const rocket = createRocket();
  const gear = rocket.root.getObjectByName('landing-gear'), feet = gear.getObjectByName('footpads');
  const shadow = gear.getObjectByName('contact-shadow');
  const footprint = feet.instanceMatrix.array;
  const height = i=>footprint[16*i+13]+gear.parent.position.y;
  assert.equal(gear.visible,false);
  rocket.update(1,{gear:.5});
  assert.ok(gear.visible);
  assert.equal(feet.count,3);
  close(height(0),-.765,1e-6);
  rocket.update(2,{gear:1});
  assert.ok(footprint[12]<-1 && footprint[44]>1 && footprint[30]>1);
  const airborne = shadow.material.opacity;
  const touch = {gear:1,landed:'blue',angularVelocity:[1,2,3]};
  rocket.update(2.01,touch);
  rocket.update(2.2,touch);
  assert.ok(gear.parent.position.y<-.1);
  close(gear.parent.rotation.z,0);
  assert.ok(shadow.material.opacity>airborne);
  for (let i=0;i<3;i++) close(height(i),-1.25,1e-6);
  rocket.update(3.2,touch);
  const version = feet.instanceMatrix.version;
  rocket.update(4,touch);
  assert.equal(feet.instanceMatrix.version,version);
  rocket.update(4.1,{gear:.5});
  close(height(1),-.765,1e-6);
  rocket.update(4.5,{gear:0});
  assert.equal(gear.visible,false);
  close(gear.parent.position.y,0);
  rocket.update(5,{gear:1});
  assert.equal(gear.getObjectByName('footpads').instanceMatrix.array,footprint);
  const disposed = [];
  for (const object of [feet,feet.geometry,feet.material,shadow.material]) {
    object.addEventListener('dispose',()=>disposed.push(object));
  }
  rocket.dispose();
  assert.equal(disposed.length,4);
  assert.equal(new Set(disposed).size,4);
});

function prepareInput(t,extra={}) {
  const events = {};
  const old = {window:globalThis.window, document:globalThis.document, HTMLButtonElement:globalThis.HTMLButtonElement};
  t.after(()=>{
    for (const [name,value] of Object.entries(old)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  });
  globalThis.window = {addEventListener(type,handler) { events[type]=handler; }};
  globalThis.document = {querySelectorAll:()=>[],activeElement:null};
  globalThis.HTMLButtonElement = class {};
  const canvas = {setPointerCapture(){},addEventListener(){},
    getBoundingClientRect:()=>({width:800,height:600,left:0,top:0})};
  const rig = createRig(), initial = ship().snapshot();
  rig.resize(800,600);
  rig.update(initial,0,true);
  let mode = 'fly', takeover = 0;
  const input = createInput(canvas,{firstElementChild:{style:{}}},{
    rig, look:rig.look, override:()=>takeover++, ...extra,
  },()=>mode);
  const pointer = {pointerType:'mouse',pointerId:1,clientX:400,clientY:300,button:0};
  const move = {...pointer,clientX:530,clientY:215};
  return {rig,initial,canvas,events,input,pointer,move,setMode(value){mode=value;},takeovers:()=>takeover};
}

test('double-click restores the HUD and double-tap recenters without aiming or changing plans', async t => {
  let clean = true, taps = 0, aims = 0;
  const {input,canvas,move,rig} = prepareInput(t,{
    clean:()=>clean, doubleTap:()=>taps++, aimed:()=>aims++,
  });
  function click(point) {
    canvas.onpointerdown(point);
    canvas.onpointerup(point);
    assert.equal(input.read().aim,null);
  }
  click(move);
  click(move);
  clean = false;
  const touch = {...move,pointerType:'touch'};
  click({...touch,timeStamp:500});
  click({...touch,timeStamp:670});
  assert.equal(taps,1);
  assert.equal(aims,0);
  await new Promise(resolve=>setTimeout(resolve,350));
  assert.equal(aims,0);
  click({...touch,timeStamp:1200});
  await new Promise(resolve=>setTimeout(resolve,350));
  assert.equal(aims,1);
  sameVector(input.read().aim,rig.ray(.325,85/300));
});

test('pointer capture and keyboard ownership keep hover, photo and temporary look independent', t => {
  const {rig,initial,canvas,events,input,pointer,move,setMode,takeovers} = prepareInput(t);
  canvas.onpointermove(move);
  assert.equal(input.read().aim,null);
  canvas.onpointerdown(pointer);
  canvas.onpointermove(move);
  canvas.onpointerup(move);
  const aim = input.read().aim;
  assert.ok(aim[0]>0 && aim[1]>0);
  input.clearAim();
  canvas.onpointerdown(move);
  canvas.onpointerup(move);
  sameVector(input.read().aim,rig.ray(.325,85/300));
  input.clearAim();
  canvas.onpointerdown({...pointer,button:2});
  canvas.onpointermove(move);
  assert.ok(rig.looking);
  canvas.onpointerup(move);
  rig.update(initial,.02,true);
  assert.ok(rig.looking);
  rig.update(initial,1,true);
  assert.ok(!rig.looking);
  assert.equal(input.read().aim,null);
  assert.equal(takeovers(),0);
  setMode('photo');
  canvas.onpointerdown(pointer);
  canvas.onpointermove(move);
  canvas.onpointerup(move);
  assert.ok(rig.looking);
  assert.equal(input.read().aim,null);
  setMode('fly');
  function down(code) { events.keydown({code,preventDefault(){}}); }
  down('KeyD');down('Space');down('KeyG');
  assert.equal(input.read().strafe,1);
  assert.equal(input.read().lift,1);
  assert.equal(input.read().yaw,0);
  assert.ok(input.read().burn);
  assert.equal(takeovers(),2);
  input.release();
  down('ControlLeft');
  assert.equal(input.read().lift,-1);
  down('KeyS');
  assert.ok(input.read().slow && !input.read().brake);
  down('KeyX');
  assert.ok(input.read().brake && !input.read().slow);
  input.release();
  const previous = takeovers();
  down('KeyZ');
  assert.equal(takeovers(),previous);
  assert.equal(input.read('guided').throttle,0);
  assert.equal(input.read('manual').throttle,-1);
});
