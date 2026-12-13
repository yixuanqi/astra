import {MathUtils,Vector3} from 'three';
import {createLaneFrames} from './starlanes.mjs';

// A local sonification of the cloud the ship occupies. Each fold below is
// a spatial envelope, so a coast, detour or reversed pass plays its own shape.
function fold(z,center,width) {
  return 1-MathUtils.smoothstep(Math.abs(z-center),0,width);
}

function createVoice(ctx,key,destination,track,release,noiseBuffer) {
  const nodes=[],sources=[];
  function node(n) { nodes.push(track(n)); return n; }
  const amp=node(ctx.createGain()),pan=node(ctx.createStereoPanner());
  amp.gain.value=0;
  amp.connect(pan).connect(destination);
  // The cabin already owns a white noise loop. Share its PCM but filter
  // only this branch, so dark dust never muffles a scan or a science ping.
  const noise=node(ctx.createBufferSource());
  noise.buffer=noiseBuffer;
  noise.loop=true;
  sources.push(noise);
  function layer(source,level) {
    const gain=node(ctx.createGain());
    gain.gain.value=level;
    source.connect(gain).connect(amp);
    return gain.gain;
  }
  function band(hz,q,level) {
    const filter=node(ctx.createBiquadFilter());
    filter.type='bandpass';
    filter.frequency.value=hz;
    filter.Q.value=q;
    noise.connect(filter);
    return {frequency:filter.frequency,gain:layer(filter,level)};
  }
  function tone(hz,level) {
    const osc=node(ctx.createOscillator());
    osc.frequency.value=hz;
    sources.push(osc);
    return {frequency:osc.frequency,gain:layer(osc,level)};
  }

  let shape;
  if(key==='ion') {
    // A close pair of partials converges towards the dense core.
    band(1140,4,.16);
    tone(587,.030);
    const upper=tone(592,.024);
    shape=(now,lane)=>upper.frequency.setTargetAtTime(588+4.8*lane.radius2,now,.07);
  } else if(key==='ice') {
    band(2040,3.5,.13);
    const left=tone(1175,0),middle=tone(1663,0),right=tone(993,0);
    shape=(now,{depth},flow)=>{
      left.gain.setTargetAtTime(.045*flow*fold(depth,.43,.23),now,.03);
      middle.gain.setTargetAtTime(.035*flow*fold(depth,.04,.16),now,.03);
      right.gain.setTargetAtTime(.048*flow*fold(depth,-.37,.24),now,.03);
    };
  } else if(key==='shadow') {
    const dust=band(235,1.3,.52);
    tone(133,.024);
    const beat=tone(134,.018);
    shape=(now,lane,flow)=>{
      dust.frequency.setTargetAtTime(144+158*lane.radius2,now,.12);
      beat.frequency.setTargetAtTime(133.37+flow*.84,now,.09);
    };
  } else {
    const low=band(285,.85,0),high=band(793,1.1,0);
    shape=(now,{depth},flow)=>{
      low.gain.setTargetAtTime(.12+.36*flow*fold(depth,.22,.42),now,.08);
      high.gain.setTargetAtTime(.05+.23*flow*fold(depth,-.21,.39),now,.08);
    };
  }
  for(const source of sources) source.start();
  return {
    amp:amp.gain,
    update(now,lane,flow,level) {
      this.until=0;
      amp.gain.setTargetAtTime(level,now,.045);
      pan.pan.setTargetAtTime(lane.pan,now,.06);
      noise.playbackRate.setTargetAtTime(.78+.36*flow,now,.11);
      shape(now,lane,flow);
    },
    stop() {
      for(const source of sources) source.stop();
      for(const n of nodes) release(n);
    },
  };
}

export function createLaneAudio(ctx,bodies,destination,track,release,noiseBuffer) {
  const lanes=createLaneFrames(bodies).map(({key,center,frame})=>({
    key,center,axis:new Vector3().setFromMatrixColumn(frame,0).normalize(),
    inverse:frame.invert(),
  }));
  const position=new Vector3(),local=new Vector3(),right=new Vector3();
  const voices=new Map();
  let primary,secondary,level=0,tick,recoveries,disposed=false;
  function reset() {
    for(const voice of voices.values()) voice.stop();
    voices.clear();
    primary=secondary=null;
    level=0;
  }
  function play(lane,flow,gain,now) {
    const direction=local.subVectors(lane.center,position);
    const spread=lane.key==='wind' ? .65*lane.depth*right.dot(lane.axis) : 0;
    lane.pan=MathUtils.clamp(.74*direction.dot(right)/Math.max(20,direction.length())+spread,-.85,.85);
    let voice=voices.get(lane);
    if(!voice) {
      // Reclaim an outgoing tail on a rapid jump to a third cloud.
      if(voices.size===2) for(const [other,tail] of voices) {
        if(other===primary || other===secondary) continue;
        tail.stop();
        voices.delete(other);
        break;
      }
      voice=createVoice(ctx,lane.key,destination,track,release,noiseBuffer);
      voices.set(lane,voice);
    }
    voice.update(now,lane,flow,gain*lane.weight);
  }
  function update(state,camera) {
    if(disposed) return;
    if(state.tick<tick || state.recoveries!==recoveries) reset();
    tick=state.tick;
    recoveries=state.recoveries;
    position.fromArray(state.position);
    primary=secondary=null;
    if(!state.landed) for(const lane of lanes) {
      local.copy(position).applyMatrix4(lane.inverse);
      lane.radius2=local.lengthSq();
      if(lane.radius2>=1) continue;
      lane.depth=local.z+.10*Math.sin(7*local.x+2.1*local.y);
      // The guided Ochre route grazes the last two clouds at 0.72 and
      // 0.77 radii. Leave enough weight there to hear the thinner folds.
      lane.weight=MathUtils.smoothstep(1-lane.radius2,0,.60);
      if(!primary || lane.radius2<primary.radius2) {
        secondary=primary;
        primary=lane;
      } else if(!secondary || lane.radius2<secondary.radius2) secondary=lane;
    }
    const now=ctx.currentTime;
    for(const [lane,voice] of voices) {
      if(lane===primary || lane===secondary) continue;
      if(!voice.until) {
        voice.amp.setTargetAtTime(0,now,.028);
        voice.until=now+.24;
      }
      if(now>=voice.until) {
        voice.stop();
        voices.delete(lane);
      }
    }
    level=0;
    if(!primary) return;
    right.set(1,0,0).applyQuaternion(camera.quaternion);
    const flow=MathUtils.smoothstep(Math.hypot(...state.velocity),0,22);
    const gain=(.07+.93*Math.sqrt(flow))/Math.max(1,primary.weight+(secondary?.weight??0));
    level=gain*primary.weight;
    play(primary,flow,gain,now);
    if(secondary) play(secondary,flow,gain,now);
  }
  return {
    update,reset,
    get metrics() {
      return {laneId:primary?.key??'',laneGain:level,lanePan:primary?.pan??0,
        laneVoices:secondary ? 2 : primary ? 1 : 0};
    },
    dispose() { disposed=true;reset(); },
  };
}
