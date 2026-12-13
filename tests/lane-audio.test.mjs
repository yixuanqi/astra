import test from 'node:test';
import assert from 'node:assert/strict';
import {Quaternion,Vector3} from 'three';
import {bodies} from '../src/catalog.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createLaneFrames} from '../src/starlanes.mjs';
import {createLaneAudio} from '../src/lane-audio.mjs';

const frames=createLaneFrames(bodies);
const at=(lane,z=0,x=0)=>new Vector3(x,0,z).applyMatrix4(lane.frame).toArray();
const camera={quaternion:new Quaternion()};

function receiver(layout=bodies) {
  const live=new Set(),running=new Set(),pcm={};
  const param=()=>({value:0,setTargetAtTime(value,now,tau){
    assert.ok(Number.isFinite(value) && tau>0 && now===ctx.currentTime);
    this.value=value;
  }});
  const node=()=>({connect(destination){this.out=destination;return destination;}});
  const source=()=>({
    ...node(),start(){running.add(this);},stop(){assert.ok(running.delete(this));},
  });
  const ctx={currentTime:0,
    createGain:()=>({...node(),gain:param()}),
    createBufferSource:()=>({...source(),playbackRate:param()}),
    createStereoPanner:()=>({...node(),pan:param()}),
    createBiquadFilter:()=>({...node(),frequency:param(),Q:param()}),
    createOscillator:()=>({...source(),frequency:param()}),
  };
  const audio=createLaneAudio(ctx,layout,node(),n=>{live.add(n);return n;},n=>assert.ok(live.delete(n)),pcm);
  function read(position,overrides={},eye=camera) {
    const state=Object.freeze({position,velocity:[0,0,-24],tick:1,recoveries:0,...overrides});
    audio.update(state,eye);
    return audio.metrics;
  }
  return {audio,read,live,running,ctx,pcm};
}

test('guided Ochre approach crosses four audible folds at 10 and 60 Hz with no changed flight state',()=>{
  const cmd=()=>({mode:'guided',burn:true,maneuver:{id:'ochre',kind:'land',height:4,direction:1}});
  const baseline=createFlightSession({...flightConfig,bodies});
  baseline.advance(97,cmd);
  for(const hz of [10,60]) {
    const {audio,ctx,live}=receiver();
    const sim=createFlightSession({...flightConfig,bodies}),passes=[];
    let active;
    for(let i=1;i<=97*hz;i++) {
      sim.advance(1/hz,cmd);
      const state=sim.snapshot();
      ctx.currentTime=i/hz;
      audio.update(state,camera);
      const {laneId:id,laneGain}=audio.metrics;
      if(!id) { active=null;continue; }
      if(!active || active.id!==id) {
        active={id,start:i/hz,peak:0};
        passes.push(active);
      }
      active.end=i/hz;
      active.peak=Math.max(active.peak,laneGain);
    }
    assert.deepEqual(passes.map(p=>p.id),['ion','ice','shadow','wind']);
    for(const [i,[start,end]] of [[16.06,20.06],[35.52,37.53],[54.38,58.61],[71.57,74.18]].entries()){
      const p=passes[i];
      assert.ok(Math.abs(p.start-start)<1/hz+.01 && Math.abs(p.end-end)<1/hz+.01,p.id);
      assert.ok(p.peak>.7 && p.peak<=1,p.id);
    }
    assert.deepEqual(sim.snapshot(),baseline.snapshot());
    assert.equal(live.size,0);
  }
});

test('all nine visual ellipsoids have a receiver, with a quiet core at rest and no camera retrigger',()=>{
  assert.equal(frames.length,9);
  for(const lane of frames) {
    const {audio,read,live,running,ctx,pcm}=receiver();
    const position=Object.freeze(at(lane,.25,.2));
    assert.equal(read(at(lane,1.01)).laneId,'');
    assert.equal(live.size,0);
    const m=read(position);
    assert.equal(m.laneId,lane.key);
    assert.equal(m.laneVoices,1);
    assert.ok(m.laneGain>.9);
    const playing=[...running];
    assert.equal(playing.filter(s=>s.loop && s.buffer===pcm).length,1);
    const turn=read(position,{velocity:[0,0,24]},{quaternion:new Quaternion(0,1,0,0),zoom:4});
    assert.equal(turn.laneGain,m.laneGain);
    assert.ok(Math.abs(turn.lanePan+m.lanePan)<1e-9);
    const rest=read(position,{velocity:[0,0,0]});
    assert.ok(rest.laneGain>0 && rest.laneGain<.1*m.laneGain);
    assert.equal(running.size,playing.length);
    assert.ok(playing.every(source=>running.has(source)));
    assert.equal(read(at(lane,1.04)).laneGain,0);
    ctx.currentTime+=.35;
    read([0,0,0]);
    assert.equal(live.size,0);
    assert.equal(running.size,0);
    assert.deepEqual(read(position),m);
    audio.dispose();
    assert.equal(live.size,0);
  }
});

test('ice flecks are spatially separated, reverse in place and drop out when the ship stops',()=>{
  const {audio,read,running}=receiver();
  const tones=()=>[...running].filter(n=>n.frequency && n.out.gain.value>.02).map(n=>n.frequency.value);
  const z=[.43,.04,-.37];
  function pass(points) {
    return points.map(t=>{
      read(at(frames[1],t));
      const notes=tones();
      assert.equal(notes.length,1);
      return notes[0];
    });
  }
  const pitches=pass(z);
  assert.equal(new Set(pitches).size,3);
  assert.deepEqual(pass(z.reverse()),pitches.reverse());
  read(at(frames[1],.04),{velocity:[0,0,0]});
  assert.equal(tones().length,0);
  audio.dispose();
});

test('ion tones converge, dust narrows and wind swells in two spatial bands',()=>{
  for(const [index,param] of [[0,'frequency'],[2,'Q'],[3,'Q']]) {
    const lane=frames[index],{read,live,audio}=receiver();
    function shape(z) {
      read(at(lane,z));
      return [...live].filter(n=>n[param]).map(n=>index===3 ? n.out.gain.value : n.frequency.value);
    }
    if(index===3) {
      const [nearLow,nearHigh]=shape(.22),[farLow,farHigh]=shape(-.21);
      assert.ok(nearLow>farLow && nearHigh<farHigh);
    } else if(index===2) {
      assert.ok(shape(0)[0]<shape(.85)[0]);
    } else {
      const spread=notes=>notes.at(-1)-notes.at(-2);
      assert.ok(spread(shape(0))<spread(shape(.85)));
    }
    audio.dispose();
  }
});

test('only two strongest fields mix, even on rapid transitions, and recovery / disposal free the graph',()=>{
  const layout=[{id:'ochre',position:[-53,-37,-430]},{id:'rings',position:[58,26,-430]},
    {id:'dawn',position:[48,48,-507]}];
  const {audio,read,live,running,ctx}=receiver(layout);
  // Three fields overlap at this point in the fixture. The real map has
  // long quiet gaps, so a priority handoff is hard to exercise there.
  for(let i=0;i<90;i++) {
    ctx.currentTime=i*.02;
    const s=read([0,0,i%2?-465:-472]);
    assert.equal(s.laneVoices,2);
    assert.equal([...running].filter(n=>n.loop).length,2);
    assert.ok(live.size<=22 && s.laneGain>0 && s.laneGain<=1);
  }
  read([0,0,0],{recoveries:1});
  assert.equal(running.size,0);
  assert.equal(live.size,0);
  read([0,0,-465]);
  audio.reset();
  assert.equal(live.size,0);
  read([0,0,-465]);
  assert.ok(live.size>0);
  audio.dispose();
  read([0,0,-465]);
  assert.equal(live.size,0);
  assert.equal(running.size,0);
});
