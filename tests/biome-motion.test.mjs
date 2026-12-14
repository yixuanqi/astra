import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies} from '../src/catalog.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {createRover,roverConfig as cfg,surfaceHeading} from '../src/rover.mjs';
import {terrainKind,terrainSites,reliefHeight} from '../src/relief.mjs';
import {bayNormal,bayRight} from '../src/echo-bay.mjs';
import {createSurfaceAudio} from '../src/surface-audio.mjs';

const hz=flightConfig.stepHz;
const site=(id,kind)=>terrainSites.find(s=>s.id===id && s.kind===kind).normal;
function drive(rover,ticks,command={}) {
  for(let i=0;i<ticks;i++)rover.step(command);
  return rover.state;
}
// Reverse the rollout arc to park the wheels exactly on the surveyed point.
// The vehicle itself must still traverse the full ramp and the return route.
function onSite(id,n,direction=[0,1,0]) {
  const b=bodies.find(b=>b.id===id);
  const a=cfg.rolloutRange/b.radius;
  const f=surfaceHeading(n,direction);
  const home=n.map((v,j)=>v*Math.cos(a)-f[j]*Math.sin(a));
  const forward=f.map((v,j)=>v*Math.cos(a)+n[j]*Math.sin(a));
  const position=b.position.map((v,j)=>v+home[j]*(b.radius+reliefHeight(id,home)+.04));
  const rover=createRover(bodies,()=>null);
  assert.ok(rover.deploy({landed:id,position,forward}));
  const s=drive(rover,hz*cfg.transferSeconds);
  assert.equal(s.phase,'drive');
  assert.equal(s.terrainKind,terrainKind(id,n));
  return rover;
}
function recover(rover) {
  assert.ok(rover.recall());
  for(let t=0;t<30*hz && rover.state;t++){
    assert.notEqual(rover.state.phase,'recall');
    rover.step();
  }
  assert.equal(rover.state,null);
}

test('coasting loss follows wheel contact with sand, reef, ice, cinders and ejecta',()=>{
  function deceleration(id,kind,n=site(id,kind)) {
    const rover=onSite(id,n),s=drive(rover,12,{drive:1});
    assert.equal(s.terrainKind,kind);
    const before=s.speed;
    rover.step();
    const drag=(before-s.speed)*hz;
    assert.ok(s.speed>0 && drag>0 && s.tractionHint);
    drive(rover,180,{drive:1,boost:true});
    drive(rover,hz,{brake:true});
    assert.equal(s.speed,0);
    recover(rover);
    return drag;
  }
  const sand=deceleration('blue',1,bayNormal(1.56,.5));
  const reef=deceleration('blue',3);
  assert.ok(sand>reef && reef>cfg.waterDrag);
  const crest=deceleration('drift',2),rift=deceleration('drift',3),sheet=deceleration('drift',4);
  assert.ok(rift<sheet && sheet<cfg.iceDrag && cfg.iceDrag<crest);
  assert.ok(deceleration('ochre',3)>deceleration('ochre',4));
});

test('a mild cross-slope on the rift lip can slip below the ordinary threshold, then hold on the brake',()=>{
  const n=site('drift',3),axis=surfaceHeading(n,[1,0,0]);
  const angle=.144/bodies.find(b=>b.id==='drift').radius;
  const lip=n.map((v,i)=>v*Math.cos(angle)+axis[i]*Math.sin(angle));
  const rover=onSite('drift',lip);
  const s=drive(rover,6,{drive:1});
  assert.equal(s.terrainKind,3);
  assert.ok(Math.abs(s.bank)>7 && Math.abs(s.bank)<cfg.slipGrade);
  assert.ok(s.slip*s.bank<0);
  rover.step({brake:true});
  assert.equal(s.slip,0);
  drive(rover,20,{brake:true});
  assert.equal(s.speed,0);
  recover(rover);
});

test('shore transition swaps floats for soft sand, then clears its hint inland and on return',()=>{
  const rover=onSite('blue',bayNormal(1.25,.5),bayRight);
  const s=rover.state;
  assert.ok(s.water && !s.terrainKind && !s.tractionHint);
  const kinds=new Set([0]);
  for(let i=0;i<hz*4 && s.terrainKind!==2;i++) {
    rover.step({drive:1});
    kinds.add(s.terrainKind);
    assert.equal(s.terrainKind,terrainKind(s.id,s.normal));
    assert.equal(s.water,s.terrainKind===0);
    assert.equal(!!s.tractionHint,s.terrainKind===1);
  }
  assert.deepEqual([...kinds],[0,1,2]);
  recover(rover);
  assert.ok(s.water && !s.terrainKind && !s.tractionHint);
});

test('parked ship and deployed rover hear the same outcrop, rift and shore using a bounded graph',()=>{
  const live=new Set();
  function node(){
    const param=()=>({setTargetAtTime(){},setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}});
    return {connect:v=>v,start(){},stop(){},frequency:param(),Q:param(),gain:param(),pan:param(),delayTime:param(),playbackRate:param()};
  }
  const ctx={currentTime:0,createBufferSource:node,createOscillator:node,createBiquadFilter:node,
    createDelay:node,createGain:node,createStereoPanner:node};
  const sound=createSurfaceAudio(ctx,bodies,{},n=>{live.add(n);return n;},n=>live.delete(n),{});
  const echoes={};
  for(const {id,kind,normal:n} of terrainSites){
    const b=bodies.find(b=>b.id===id);
    const position=b.position.map((x,j)=>x+n[j]*(b.radius+reliefHeight(id,n)+.04));
    const state={tick:600,landed:id,position,recoveries:0};
    sound.update(state);
    const parked=sound.metrics;
    const rover=onSite(id,n);
    sound.update(state,rover.state);
    const deployed=sound.metrics;
    assert.ok(Math.abs(deployed.surfaceGain-parked.surfaceGain)<1e-9);
    assert.ok(Math.abs(deployed.surfaceEcho-parked.surfaceEcho)<1e-9);
    assert.ok(deployed.surfaceGain>0 && deployed.surfaceGain<.2);
    echoes[id+kind]=deployed.surfaceEcho;
    assert.ok(live.size<=12);
  }
  assert.ok(echoes.blue4>echoes.blue3 && echoes.blue3>echoes.blue2);
  assert.ok(echoes.drift3>echoes.drift2 && echoes.drift3>echoes.drift4);
  assert.ok(echoes.ochre4>echoes.ochre3);
  sound.dispose();
  assert.equal(live.size,0);
});
