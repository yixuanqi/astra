import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies,layoutId} from '../src/catalog.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig as cfg} from '../src/tuning.mjs';
import {createRover} from '../src/rover.mjs';
import {createMechanicalMotion} from '../src/mechanical-motion.mjs';
import {renderFoley,sampleRate,textures,cues} from '../src/foley.mjs';
import {createMechanics} from '../src/mechanics.mjs';

const silent=()=>({tick:0,gear:0,engine:[0,0,0],forward:[0,0,-1],strafe:0,recoveries:0,
  records:[],scanProgress:0});
function readout() {
  const events=[];
  const motion=createMechanicalMotion((name,level=1,pan=0)=>{
    assert.ok(cues.includes(name) && level>0 && level<=1 && Math.abs(pan)<=1);
    events.push(name);
  });
  return {motion,events};
}

test('a real 120 Hz approach, landing, surface survey and takeoff at 10/30/60/120 fps',()=>{
  for(const id of ['blue','drift','ochre']) for(const fps of [10,30,60,120]) {
    const {motion,events}=readout(),body=bodies.find(x=>x.id===id);
    const position=body.position.map((p,i)=>i?p:p+body.radius+2.1);
    const sim=createFlightSession({...cfg,bodies,layoutId,position,velocity:[0,0,0]});
    const rover=createRover(bodies,()=>({getItem(){return null;},setItem(){}}));
    const land={mode:'guided',burn:true,maneuver:{kind:'land',id,height:1,direction:1}};
    const s=sim.snapshot();
    function draw(command) {
      sim.advance(1/fps,()=>rover.state?{}:command);
      sim.snapshot(s);
      for(let i=0;i<cfg.stepHz/fps && rover.state;i++) rover.step(command);
      const alt=Math.hypot(...s.position.map((v,i)=>v-body.position[i]))-body.radius;
      s.gear=Math.max(0,Math.min(1,(1.6-alt)/1.35));
      motion.update(s,rover.state);
      return motion.update(s,rover.state);
    }
    for(let i=0;i<fps*15 && !s.landed;i++) draw(land);
    assert.equal(s.landed,id);
    assert.deepEqual(events.filter(n=>n.startsWith('gear') || n.endsWith('Land')),
      ['gearOpen','gearLock',id==='blue'?'waterLand':id==='ochre'?'rockLand':'iceLand']);
    assert.ok(rover.deploy(s));
    for(let i=0;i<fps*5;i++) draw({});
    events.length=0;
    for(let i=0;i<fps*.5;i++) draw({scan:true});
    assert.ok(draw({scan:true}).sample>0);
    assert.equal(draw({}).sample,0);
    for(let i=0;i<fps*3;i++) draw({scan:true});
    draw({});
    for(let i=0;i<fps*3;i++) assert.equal(draw({scan:true}).sample,0);
    assert.deepEqual(events,['probe','retract','probe',id==='blue'?'waterSample':id==='ochre'?'rockSample':'iceSample']);
    assert.equal(rover.samples.length,1);
    assert.ok(rover.recall());
    for(let i=0;i<fps*6;i++) draw({});
    assert.equal(rover.state,null);
    for(let i=0;i<fps*2;i++) draw({lift:1});
    assert.deepEqual(events.filter(n=>n.startsWith('gear') || n==='launch'),['launch','gearUp','gearStow']);
  }
});

test('scan responds to losing focus, releasing early and one genuine discovery',()=>{
  const {events,motion}=readout(),s=silent();
  const sim=createFlightSession({...cfg,bodies,layoutId});
  const sample=scan=>{
    sim.advance(1/30,()=>({scan}));
    sim.snapshot(s);s.scan=scan;
    return motion.update(s);
  };
  sample(false);
  for(let i=0;i<9;i++) assert.ok(sample(true).scan>0);
  assert.equal(sample(false).scan,0);
  for(let i=0;i<90;i++) sample(true);
  assert.equal(s.records.length,1);
  sample(false);
  assert.equal(sample(true).scan,0);
  assert.deepEqual(events,['scan','scan','discovery']);
  s.scanProgress=0;s.focusId=null;
  motion.update(s);
  assert.deepEqual(events,['scan','scan','discovery']);
  s.scanProgress=.42;s.focusId='blue';
  assert.equal(motion.update(s).scan,.42);
  s.focusId=null;
  assert.equal(motion.update(s).scan,0);
  assert.deepEqual(events,['scan','scan','discovery','scan']);
});

test('silent high-speed coasting, thrust, side jets, dead bands and recovery without stale cues',()=>{
  const s=silent(),{events,motion}=readout();
  function draw(changes={}) {
    s.tick+=12;
    return motion.update(Object.assign(s,changes));
  }
  assert.equal(draw({velocity:[0,0,-32]}).burn,0);
  assert.equal(draw({gear:.004}).jet,0);
  draw({gear:0});
  assert.ok(draw({engine:[0,0,-8]}).burn>0);
  draw();draw();draw({engine:[0,0,0]});
  draw();draw();
  assert.ok(draw({engine:[3,0,0],strafe:.7}).jet>0);
  draw({recoveries:1,gear:1,landed:'drift',engine:[0,0,0]});
  draw({gear:.998});
  draw({gear:1});
  assert.deepEqual(events,['ignite','cutoff','jet']);
  draw({recoveries:2,landed:null,gear:0});
  draw({gear:.5});
  draw({gear:1,sliding:'blue'});
  draw({sliding:null,landed:'blue'});
  draw();
  assert.deepEqual(events.slice(3),['gearOpen','gearLock','waterLand','settle']);
});

test('braking out of reverse never relights the chamber, combined manual inputs keep both paths',()=>{
  const {events,motion}=readout(),sim=createFlightSession({...cfg,bodies,layoutId});
  const s=silent();
  function fly(command,n) {
    for(let i=0;i<n;i++) {
      sim.advance(1/60,()=>({mode:'manual',...command}));
      sim.snapshot(s);
      motion.update(s);
    }
    return motion.update(s);
  }
  fly({},5);
  fly({throttle:-1},80);
  fly({},50);
  const slow=fly({slow:true},5);
  assert.ok(s.slowing && slow.jet>0 && slow.burn===0);
  assert.ok(!events.includes('ignite'));
  fly({},50);
  const mixed=fly({throttle:1,strafe:1,lift:1},15);
  assert.ok(mixed.burn>0 && mixed.jet>0);
  assert.equal(events.at(-1),'ignite');
  const side=fly({strafe:1},1);
  assert.ok(side.jet>0 && side.burn===0);
});

test('every stereo sample is finite, bounded, reproducible and ends without a discontinuity',()=>{
  let bytes=0;
  const names=[...Object.keys(textures),...cues];
  assert.equal(new Set(names).size,names.length);
  for(const name of names) {
    const pair=renderFoley(name);
    assert.deepEqual(renderFoley(name),pair,name+' depends on visit order');
    assert.equal(pair.length,2);
    assert.notDeepEqual(pair[0],pair[1]);
    for(const ch of pair) {
      assert.ok(ch.length>sampleRate*.1 && ch.length<=3*sampleRate,name);
      bytes+=ch.byteLength;
      let maxStep=0,peak=0;
      for(let i=1;i<ch.length;i++) {
        maxStep=Math.max(maxStep,Math.abs(ch[i]-ch[i-1]));
        peak=Math.max(peak,Math.abs(ch[i]));
      }
      assert.ok(peak>.005 && peak<.4,name+' peak '+peak);
      if(textures[name]) {
        assert.equal(ch.length,Math.round(sampleRate*textures[name]));
        assert.ok(Math.abs(ch.at(-1)-ch[0])<maxStep,name+' loop seam');
      } else {
        assert.ok(ch[0]===0 && ch.at(-1)===0,name+' missing fade');
      }
    }
  }
  assert.ok(bytes<8*1024*1024);
});

test('a burst of scan requests reuses buffers, caps voices and releases active sources on reset and dispose',()=>{
  const live=new Set(),running=new Set(),s=silent();
  const node=()=>({
    gain:{setTargetAtTime(){}},playbackRate:{setTargetAtTime(){}},
    start(){running.add(this);},stop(){running.delete(this);},connect(){},
  });
  let buffers=0;
  const ctx={createGain:node,createBufferSource:node,createStereoPanner:node,currentTime:0,
    createBuffer(){buffers++;return {copyToChannel(){}};}};
  const sound=createMechanics(ctx,node(),n=>{live.add(n);return n;},n=>live.delete(n));
  sound.warm(); // no Worker in this environment
  sound.update(s);
  for(let i=0;i<400;i++) {
    s.scan=i%2===0;
    s.tick++;
    s.focusId='belt';
    s.scanProgress=.03;
    sound.update(s);
    assert.ok(sound.metrics.mechVoices<=8);
    assert.ok(live.size<=18);
  }
  assert.equal(buffers,2);
  assert.equal(sound.metrics.mechCount,200);
  assert.equal(sound.metrics.mechVoices,8);
  s.recoveries++;
  sound.update(s);
  assert.equal(live.size,0);
  assert.equal(running.size,0);
  s.scan=true;
  sound.update(s);
  assert.ok(running.size>0);
  sound.dispose();
  assert.equal(live.size,0);
  assert.equal(running.size,0);
  assert.equal(sound.metrics.mechBuffers,0);
});

test('pressed and released wheels follow local gravel, sand, frozen snow and water at equal speed',()=>{
  const live=new Set(),running=new Set(),fired=[];
  const param=()=>({value:0,setTargetAtTime(v,at,tau){
    assert.ok(Number.isFinite(v) && tau>0);
    this.value=v;
  }});
  const node=()=>({
    gain:param(),playbackRate:param(),pan:param(),connect(n){this.out=n;return n;},
    start(){running.add(this);},stop(){running.delete(this);},
  });
  const ctx={createGain:node,createBufferSource:node,createStereoPanner:node,currentTime:0,
    createBuffer(channels,frames){return {frames,copyToChannel(){}};}};
  const sound=createMechanics(ctx,node(),n=>{live.add(n);return n;},n=>live.delete(n),cue=>fired.push(cue));
  const shape=name=>[...running].find(src=>src.loop && src.buffer.frames===Math.round(textures[name]*sampleRate));
  for(const [id,tags] of [
    ['ochre',['basalt','ridge','gravel','river','rock','sand']],
    ['drift',['ice','crack','snow','crystal','snow']],
    ['blue',['sea','sea','sea','foam','foam']],
    ['gold',['plate','plate','mirror','crystal','powder']],
  ]) {
    const s={...silent(),landed:id};
    const car={id,phase:'drive',speed:.21,turn:0,tick:0,water:id==='blue',departureTick:0,sampleSeq:0};
    function draw(zone,dt=.1){
      car.zone=zone;
      car.tick+=12;
      s.tick+=12;
      ctx.currentTime+=dt;
      sound.update(s,car);
      return sound.metrics.mechGround;
    }
    for(let i=0;i<tags.length;i++)assert.equal(draw(i),tags[i]);
    assert.ok(shape(car.water?'propeller':'wheel'));
    if(id==='ochre'){
      draw(3);
      assert.ok(shape('sediment').out.gain.value>0 && shape('gravel').out.gain.value===0);
      car.speed=-.21;
      assert.equal(draw(2),'gravel');
      assert.ok(shape('gravel').out.gain.value>0 && shape('sediment').out.gain.value===0);
      draw(2,.4);
      assert.equal(shape('sediment'),undefined);
    } else if(id==='gold'){
      draw(4);
      assert.ok(shape('sediment').out.gain.value>0);
      assert.equal(draw(2),'mirror');
      assert.ok(shape('ice').out.gain.value>0&&shape('sediment').out.gain.value===0);
      assert.equal(draw(3),'crystal');
      assert.ok(shape('gravel').out.gain.value>0&&shape('ice').out.gain.value===0);
    } else if(id==='blue'){
      const spray=shape('water').playbackRate.value;
      car.dive={depth:24,vertical:0};
      assert.equal(draw(4),'sub');
      assert.ok(shape('water').playbackRate.value<spray*.6 && !shape('wheel'));
    }
    car.speed=0;
    assert.equal(draw(1),'');
    draw(1,.5);
    assert.equal(sound.metrics.mechLoops,0);
    assert.deepEqual(fired,['roverStop']);
    fired.length=0;
    sound.reset();
    assert.equal(live.size+running.size,0);
  }
  sound.dispose();
});
