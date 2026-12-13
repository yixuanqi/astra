import {sampleRate,renderFoley,foleyURL} from './foley.mjs';
import {createMechanicalMotion} from './mechanical-motion.mjs';

const voiceLimit=8;

export function createMechanics(ctx,destination,track,release) {
  const bank=new Map(),loops=new Map(),voices=new Set();
  const motion=createMechanicalMotion(play);
  let lastStroke=-Infinity,disposed=false,count=0,last='',recovery,worker;
  function cache(name,channels) {
    if(!bank.has(name)) {
      const sample=ctx.createBuffer(2,channels[0].length,sampleRate);
      channels.forEach((data,i)=>sample.copyToChannel(data,i));
      bank.set(name,sample);
    }
    return bank.get(name);
  }
  function warm() {
    if(worker || bank.size || disposed) return;
    // Optional pre-render. A blocked worker or an immediate gesture uses
    // the identical local renderer rather than playing a late event.
    try {
      worker=new Worker(foleyURL,{type:'module'});
      worker.onmessage=({data})=>{if(!disposed) cache(data.name,data.channels);};
      worker.onerror=event=>{event.preventDefault();worker.terminate();};
    } catch { /* lazy fallback */ }
  }
  function make(name,level,rate,pan=0,loop=false) {
    const buffer=bank.get(name)??cache(name,renderFoley(name));
    const src=track(ctx.createBufferSource()),amp=track(ctx.createGain());
    src.buffer=buffer;
    src.loop=loop;
    src.playbackRate.value=rate;
    amp.gain.value=level;
    src.connect(amp);
    const panner=pan?track(ctx.createStereoPanner()):null;
    if(panner) {
      panner.pan.value=Math.max(-1,Math.min(1,pan));
      amp.connect(panner).connect(destination);
    } else amp.connect(destination);
    const voice={src,amp,panner,level,rate};
    src.onended=()=>remove(voice);
    src.start();
    return voice;
  }
  function remove(v) {
    v.src.onended=null;
    release(v.src);
    release(v.amp);
    if(v.panner) release(v.panner);
    voices.delete(v);
  }
  function play(name,level=1,pan=0,rate=1) {
    if(voices.size>=voiceLimit) {
      const oldest=voices.values().next().value;
      oldest.src.stop();
      remove(oldest);
    }
    if(name==='gearOpen' || name==='gearLock') level*=1.57;
    if(name==='iceLand' || name==='waterLand' || name==='rockLand') level*=1.7;
    voices.add(make(name,level,rate,pan));
    last=name;
    count++;
  }
  function texture(name,level,rate) {
    let v=loops.get(name);
    const now=ctx.currentTime;
    if(level<.005) {
      if(!v) return;
      if(v.level) {
        v.amp.gain.setTargetAtTime(0,now,.033);
        v.level=0;
        v.silent=now;
      } else if(now-v.silent>.32) {
        v.src.stop();
        remove(v);
        loops.delete(name);
      }
      return;
    }
    if(!v) {
      v=make(name,0,rate,0,true);
      loops.set(name,v);
    }
    if(Math.abs(v.level-level)>.001) {
      v.amp.gain.setTargetAtTime(level,now,.026);
      v.level=level;
    }
    if(Math.abs(v.rate-rate)>.002) {
      v.src.playbackRate.setTargetAtTime(rate,now,.05);
      v.rate=rate;
    }
  }
  function update(state,rover) {
    if(recovery!==state.recoveries) reset();
    recovery=state.recoveries;
    const {burn,jet,gear,vehicle,scan,sample}=motion.update(state,rover);
    const {lid,rail,roll,turn,transfer,water}=vehicle;
    texture('exhaust',1.32*burn,.79+.32*burn);
    texture('jets',.98*jet,.92+.31*jet);
    texture('sleeve',1.8*gear,.82+.31*gear);
    texture('carriage',1.13*lid+1.37*rail,.84+.27*lid+.62*rail);
    const drive=Math.max(roll,.25*Math.abs(turn));
    texture('wheel',drive*(transfer?2.35:.89),.54+.73*drive);
    const ground=transfer?0:roll*(.94+.19*Math.abs(turn));
    const rock=rover?.id==='ochre';
    texture('ice',water||rock?0:ground,.64+.65*roll);
    texture('gravel',rock?ground:0,.59+.82*roll);
    texture('water',water?ground:0,.76+.36*roll);
    texture('receiver',scan>0?1.05+.28*Math.sin(scan*Math.PI*4):0,1+.5*scan);
    // The sampling head reaches the surface at 1/9 of its stroke.
    const contact=Math.max(0,Math.min(1,(sample*9-1)*2));
    const pressure=contact*(.94-.18*Math.cos(sample*6*Math.PI));
    texture('pump',water?1.24*pressure:0,.78+.34*sample);
    texture('drill',water?0:pressure,.87+.32*sample);
    if(gear>.05 && !state.supportId) lastStroke=ctx.currentTime;
    return ctx.currentTime-lastStroke<1.95 ? .46 : 0;
  }
  function reset() {
    lastStroke=-Infinity;
    motion.reset();
    for(const v of [...voices,...loops.values()]) {
      v.src.stop();
      remove(v);
    }
    loops.clear();
  }
  return {
    update,warm,reset,
    get metrics(){return {mechCue:last,mechCount:count,mechVoices:voices.size,mechLoops:loops.size,mechBuffers:bank.size};},
    dispose(){
      disposed=true;
      worker?.terminate();
      reset();
      bank.clear();
    },
  };
}
