import test from 'node:test';
import assert from 'node:assert/strict';
import {createPacer,createQuality,paceMode,loadGovernor} from '../src/quality.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig} from '../src/tuning.mjs';

test('default pace depends on pointer, explicit mode and valid local choice',()=>{
  assert.equal(paceMode(null,null,true),'balanced');
  assert.equal(paceMode(undefined,'constructor',true),'balanced');
  assert.equal(paceMode('xyz','native',true),'native');
  assert.equal(paceMode(undefined,'__proto__',false),'native');
  assert.equal(paceMode('eco','auto',false),'eco');
  assert.equal(paceMode(null,'balanced',false),'balanced');
});
test('paced display clocks on 60, 90, 120 and 144 Hz retain fractional deadlines',()=>{
  for(const rate of [60,90,120,144]) for(const hz of [0,24,30,60]){
    const clock=createPacer(),times=[];
    for(let i=0;i<rate*60;i++){
      const now=Math.round(i*10000/rate)/10;
      if(clock.due(now,hz))times.push(now);
    }
    assert.equal(times.length,(hz||rate)*60,rate+'/'+hz);
    if(hz===30&&rate!==144){
      assert.ok(times.slice(1).every((v,i)=>Math.abs(v-times[i]-1000/30)<.15));
    }
  }
});
test('a delayed callback does not schedule a catch-up burst, resume is immediate',()=>{
  const p=createPacer();
  assert.ok(p.due(0,30));
  assert.ok(!p.due(16,30));
  assert.ok(p.due(566,30));
  assert.ok(!p.due(582,30));
  p.reset();
  assert.ok(p.due(582,24));
  assert.ok(!p.due(590,24));
});
test('auto tolerates an isolated stall, backs off after an unsuccessful recovery',()=>{
  const q=loadGovernor();
  const run=(frames,ms)=>{let limited; for(let i=0;i<frames;i++)limited=q.sample(ms);return limited;};
  assert.equal(run(1,700),false);
  assert.equal(run(240,1000/30),false);
  assert.equal(run(220,50),true);
  assert.equal(run(300,1000/24),true);
  assert.equal(run(180,1000/24),false);
  assert.equal(run(200,50),true);
  assert.equal(run(600,1000/24),true);
  assert.equal(run(340,1000/24),false);
});
test('eco lowers buffer and optical budget, auto adjusts before reverting, independent adaptive toggle',t=>{
  for (const [key,value] of Object.entries({matchMedia:()=>({matches:true}),innerWidth:844,innerHeight:390,devicePixelRatio:2})){
    const descriptor=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key]);
  }
  let ratio;
  const renderer={setDrawingBufferSize(w,h,k){ratio=k;}};
  const q=createQuality({getExtension(){return null;}},renderer,{resize(){}},'high');
  assert.equal(q.cap,30);
  q.resize();
  q.select('eco');
  assert.equal(ratio,2,'no backbuffer clears until next redraw');
  q.resize();
  assert.equal(q.tier,'low');
  assert.equal(q.cap,24);
  assert.equal(ratio,.8*Math.sqrt(760000/(844*390)));
  for(let i=0;i<500;i++)q.sample(i%2?50:1000/30);
  assert.equal(q.scale,.8);
  q.select('auto');
  assert.equal(q.tier,'high');
  for(let i=0;i<80;i++)q.sample(50);
  assert.ok(q.scale<1 && q.cap===30);
  for(let i=0;i<120;i++)q.sample(50);
  assert.ok(q.limited && q.cap===24 && q.scale<1 && q.tier==='low');
  for(let i=0;i<500;i++)q.sample(1000/24);
  assert.equal(q.cap,30);
  assert.equal(q.tier,'high');
  q.toggle();
  for(let i=0;i<200;i++)q.sample(50);
  assert.equal(q.scale,1);
  assert.equal(q.cap,24);
  q.select('smooth');
  assert.equal(q.cap,60);
  assert.equal(q.tier,'high');
});
test('skipping draws does not change flight at 120 Hz, including short input',()=>{
  function fly(rate){
    const p=createPacer(),sim=createFlightSession({...flightConfig,bodies:[]});
    let frames=0;
    for(let i=0;i<600;i++){
      sim.advance(1/120,()=>({mode:'manual',throttle:i%120===1?1:0,yaw:i%5===1 ? .1 : 0}));
      if(p.due(i*1000/120,rate))frames++;
    }
    assert.equal(frames,(rate||120)*5);
    const s=sim.snapshot();
    assert.equal(s.tick,600);
    return [s.position,s.velocity,s.quaternion];
  }
  for(const rate of [24,30,60])assert.deepEqual(fly(rate),fly(0));
});
