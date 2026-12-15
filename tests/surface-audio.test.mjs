import test from 'node:test';
import assert from 'node:assert/strict';
import {flightGalaxy as bodies} from '../src/catalog.mjs';
import {goldPlain,goldCanyon,goldDust} from '../src/satellite-data.mjs';
import {bayNormal,bayReading} from '../src/echo-bay.mjs';
import {canyonNormal} from '../src/rock.mjs';
import {surfaceField,surfaceNormal} from '../src/rover.mjs';
import {createSurfaceAudio} from '../src/surface-audio.mjs';

// Exercise the graph and envelopes without a renderer. Browser checks also
// read the mixed signal; these tests keep vehicle and audio clocks separate.
function rig() {
  const live=new Set(),sources=new Set(),buffer={},destination={};
  function param() {
    const p={value:0,targets:0};
    p.setTargetAtTime=(v,at,tau)=>{
      assert.ok(Number.isFinite(v) && tau>0 && at>=ctx.currentTime);
      p.value=v;
      p.targets++;
    };
    p.linearRampToValueAtTime=p.exponentialRampToValueAtTime=p.setValueAtTime=(v,at)=>{
      assert.ok(Number.isFinite(v) && at>=ctx.currentTime);
      p.value=v;
    };
    p.cancelScheduledValues=()=>{};
    return p;
  }
  function source() {
    return {
      connect:n=>n,
      start(){assert.ok(!sources.has(this));sources.add(this);},
      stop(){assert.ok(sources.delete(this));},
    };
  }
  const ctx={
    currentTime:0,
    createGain:()=>({connect:n=>n,gain:param()}),
    createDelay:()=>({connect:n=>n,delayTime:param()}),
    createStereoPanner:()=>({connect:n=>n,pan:param()}),
    createBiquadFilter:()=>({connect:n=>n,Q:param(),frequency:param()}),
    createOscillator:()=>({...source(),frequency:param()}),
    createBufferSource:()=>({...source(),playbackRate:param()}),
  };
  const sound=createSurfaceAudio(ctx,bodies,destination,n=>{live.add(n);return n;},
    n=>assert.ok(live.delete(n)),buffer);
  function draw(ship,car,dt=.1) {
    ctx.currentTime+=dt;
    sound.update(ship,car);
    for(const s of sources)if(s.loop)assert.equal(s.buffer,buffer);
    return sound.metrics;
  }
  return {draw,sound,sources,live,filters:()=>[...live].filter(n=>n.Q).map(n=>n.frequency.value)};
}

function landed(id,n) {
  const b=bodies.find(x=>x.id===id);
  return Object.freeze({landed:id,tick:42,recoveries:0,
    position:Object.freeze(b.position.map((x,i)=>x+b.radius*n[i]))});
}
function rover(id,n,extra) {
  return Object.freeze({id,normal:Object.freeze(n),speed:0,turn:0,...surfaceField(id,n),...extra});
}

test('rolling over gold gives quiet mirror, resonant facets and damped powder without persistent sources',()=>{
  const {draw,sound,filters,sources,live}=rig();
  const ship=landed('gold',goldPlain.center);
  assert.equal(draw(ship).surfaceGain,0);
  const readings=[goldPlain,goldCanyon,goldDust].map(({center},i)=>{
    const data=draw(ship,rover('gold',center,{speed:.26}));
    assert.equal(data.surfaceId,'gold');
    assert.equal(data.surfaceZone,i+2);
    assert.ok(data.surfaceGain>0&&data.surfaceGain<.1);
    return {...data,treble:filters()[1]};
  });
  const [mirror,crystal,powder]=readings;
  assert.ok(mirror.surfaceGain<crystal.surfaceGain&&crystal.surfaceGain<powder.surfaceGain);
  assert.ok(mirror.treble>crystal.treble&&crystal.treble>powder.treble);
  assert.ok(crystal.surfaceEcho>mirror.surfaceEcho&&mirror.surfaceEcho>powder.surfaceEcho);
  assert.equal(draw(ship).surfaceGain,0);
  sound.dispose();
  assert.equal(live.size+sources.size,0);
});

test('parked rocket, riverbed, corner reflection and ridge use the actual listener position',()=>{
  const {draw,sound,filters,live,sources}=rig();
  const home=canyonNormal(0,0),ship=landed('ochre',home);
  const parked=draw(ship);
  assert.equal(parked.surfaceZone,0);
  assert.ok(parked.surfaceGain>0 && sources.size===2);
  const floor=rover('ochre',canyonNormal(0,.47),{home,speed:.15});
  const straight=draw(ship,floor,0),low=filters();
  assert.equal(straight.surfaceZone,3);
  assert.ok(straight.surfaceEcho>0);
  assert.ok(draw(ship,{...floor,turn:1},0).surfaceEcho>straight.surfaceEcho);
  const gravel=rover('ochre',canyonNormal(0,.61),{home,speed:.15});
  assert.equal(draw(ship,gravel,0).surfaceZone,2);
  const high=draw(ship,rover('ochre',canyonNormal(.5,.72),{home,speed:.15}),0);
  assert.equal(high.surfaceZone,1);
  assert.equal(high.surfaceEcho,0);
  assert.ok(high.surfaceGain>straight.surfaceGain && filters()[1]>low[1]);
  assert.deepEqual(draw(ship,null,0),parked);
  sound.dispose();
  assert.equal(live.size+sources.size,0);
});

test('bay flow, actual depth, arch and surfacing affect the mix without changing the dive',()=>{
  const {draw,sound,filters,sources}=rig();
  const ship=landed('blue',bayNormal(0,.13));
  const current=draw(ship);
  assert.ok(current.surfaceCurrent>.99);
  const shore=draw(ship,rover('blue',bayNormal(0,.44)));
  assert.equal(shore.surfaceCurrent,0);
  const open=filters();
  const n=bayNormal(0,.65);
  const dive=Object.freeze({water:Object.freeze(bayReading(n)),depth:24,target:36,vertical:0,inArch:true});
  const under=draw(ship,rover('blue',n,{dive}));
  assert.equal(under.surfaceDepth,24);
  assert.equal(under.surfaceArch,1);
  assert.equal(sources.size,3);
  assert.ok(filters()[0]<open[0] && filters()[1]<open[1]);
  const outside=draw(ship,rover('blue',bayNormal(0,.86),{dive:{depth:24,inArch:false}}));
  assert.ok(outside.surfaceEcho<under.surfaceEcho);
  const afloat=draw(ship);
  assert.equal(afloat.surfaceDepth,0);
  assert.equal(afloat.surfaceEcho,0);
  sound.reset();
  assert.equal(sources.size,0);
});

test('ice grain and distant creaks vary by field, remain bounded and clear on departure and rescue',()=>{
  const {draw,sound,filters,sources,live}=rig();
  const deck=[];
  for(let lat=-80;lat<80;lat+=5)for(let lon=-180;lon<180;lon+=5) {
    const n=surfaceNormal('drift',lat,lon);
    deck[surfaceField('drift',n).zone]??=rover('drift',n);
  }
  const ship=landed('drift',deck[0].normal);
  draw(ship);
  const ice=filters();
  const crack=draw(ship,deck[1]);
  assert.ok(crack.surfaceEcho>0 && sources.size===3);
  const peak=live.size;
  draw(ship,deck[3]);
  assert.ok(filters()[1]>ice[1]);
  draw(ship,deck[4]);
  assert.ok(filters()[1]<ice[1]);
  for(let i=0;i<1800;i++){
    const m=draw(ship,deck[i%5],1);
    assert.ok(m.surfaceGain>0 && m.surfaceGain<.2 && live.size===peak);
  }
  const space={tick:76,recoveries:0};
  assert.equal(draw(space).surfaceId,'');
  assert.ok(live.size>0,'give the last wash time to fade');
  draw(space,null,.5);
  assert.equal(live.size+sources.size,0);
  draw(ship);
  draw({...space,recoveries:1});
  assert.equal(live.size+sources.size,0);
  draw(ship);
  sound.dispose();
  draw(ship);
  assert.equal(live.size+sources.size,0);
});
