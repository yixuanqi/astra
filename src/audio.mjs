import {flightConfig} from './tuning.mjs';
import {Vector3} from 'three';
import {createMechanics} from './mechanics.mjs';
import {createMusic} from './music.mjs';
import {createLaneAudio} from './lane-audio.mjs';
import {createSurfaceAudio} from './surface-audio.mjs';
import {createSoundFocus} from './audio-focus.mjs';
import {retarget} from './envelope.mjs';

export const levels=Object.freeze({music:.84,environment:.5,mechanical:.54});
const volumeKey='astra:mix:1';

export function createVolumes(storage=()=>localStorage) {
  const values={...levels};
  function set(channel,value) {
    if (Object.hasOwn(levels,channel) && Number.isFinite(value))
      values[channel]=Math.max(0,Math.min(1,value));
  }
  try {
    const saved=JSON.parse(storage().getItem(volumeKey));
    for (const channel of Object.keys(levels)) set(channel,saved?.[channel]);
  } catch { /* Storage is optional, including for file://. */ }
  return {
    values,
    save(channel,value) {
      set(channel,value);
      try { storage().setItem(volumeKey,JSON.stringify(values)); } catch { /* Session only. */ }
    },
  };
}

// Loading a preference must never start a context or download a score.
export function createAudio(bodies,mobile=false) {
  const Context=globalThis.AudioContext??globalThis.webkitAudioContext;
  const available=typeof Context?.prototype?.createStereoPanner==='function';
  const mix=createVolumes(),buses={},live=new Set();
  let ctx,master,music,cabin,mechanics,air,source,pan,lanes,surface,focus;
  let wind,windBand,hull,hullBand;
  let gearLevel=1,enabled=false,paused=false,disposed=false,freezeAtEnd;
  let lastTick=-1,recoveries,lastPing,nextPing=0,listening=false;
  const pulses=new Map();
  let notify=()=>{};
  const relative=new Vector3(),right=new Vector3();
  function track(node) { live.add(node); return node; }
  function release(node) { node.disconnect(); live.delete(node); }
  function tone(hz,type,destination) {
    const oscillator=track(ctx.createOscillator()),volume=track(ctx.createGain());
    oscillator.frequency.value=hz;
    oscillator.type=type;
    volume.gain.value=0;
    oscillator.connect(volume).connect(destination);
    oscillator.start();
    return {hz:oscillator.frequency,level:volume.gain};
  }
  function initialize() {
    ctx=new Context();
    ctx.onstatechange=()=>{if(!disposed) notify();};
    master=track(ctx.createGain());
    master.gain.value=0;
    if(mobile && ctx.createDynamicsCompressor){
      const peaks=track(ctx.createDynamicsCompressor());
      peaks.threshold.value=-19;
      peaks.knee.value=12;
      peaks.ratio.value=6;
      peaks.attack.value=.004;
      peaks.release.value=.32;
      master.connect(peaks).connect(ctx.destination);
    }else master.connect(ctx.destination);
    for (const [name,value] of Object.entries(mix.values)) {
      const bus=buses[name]=track(ctx.createGain());
      bus.gain.value=value;
      bus.connect(master);
    }
    const bed=track(ctx.createGain()),score=track(ctx.createGain());
    bed.connect(buses.environment);
    score.connect(buses.music);
    focus=createSoundFocus(ctx,score,bed,mix.values);
    cabin=track(ctx.createGain());
    cabin.connect(score);
    music=createMusic(ctx,bodies,cabin,track,release);
    pan=track(ctx.createStereoPanner());
    pan.connect(bed);
    source=tone(220,'sine',pan);
    mechanics=createMechanics(ctx,buses.mechanical,track,release,foregroundCue);
    if (mix.values.mechanical>0) mechanics.warm();
    const buffer=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);
    const noise=buffer.getChannelData(0);
    for (let i=0;i<noise.length;i++) noise[i]=Math.random()*2-1;
    const loop=track(ctx.createBufferSource());
    lanes=createLaneAudio(ctx,bodies,bed,track,release,buffer);
    surface=createSurfaceAudio(ctx,bodies,bed,track,release,buffer);
    const filter=track(ctx.createBiquadFilter());
    loop.buffer=buffer;
    loop.loop=true;
    filter.frequency.value=650;
    loop.connect(filter);
    air=track(ctx.createGain());
    air.gain.value=0;
    filter.connect(air).connect(bed);
    if(mobile){
      // Two filtered bands of cabin noise, fed from the existing noise loop.
      // Both follow environment volume, listening ducking and pause fades.
      function band(hz){
        const filter=track(ctx.createBiquadFilter()),gain=track(ctx.createGain());
        filter.type='bandpass';
        filter.frequency.value=hz;
        filter.Q.value=.9;
        gain.gain.value=0;
        loop.connect(filter).connect(gain).connect(bed);
        return [filter,gain];
      }
      [hullBand,hull]=band(165);
      [windBand,wind]=band(600);
    }
    loop.start();
  }
  function setVolume(name,value) {
    if (!Object.hasOwn(levels,name) || !Number.isFinite(value)) return;
    mix.save(name,value);
    if (!ctx || disposed) return;
    buses[name].gain.setTargetAtTime(mix.values[name],ctx.currentTime,.028);
    if (name==='music' && value<=0) music.reset();
    if (value<=0 && name!=='music') {
      clearPulses(name);
      if(name==='environment') resetEnvironment();
    }
    if (name==='mechanical') {
      if (value>0) mechanics.warm();
      else mechanics.reset();
    }
  }
  function cancelFreeze() {
    if (!freezeAtEnd) return;
    freezeAtEnd.onended=null;
    freezeAtEnd.stop();
    release(freezeAtEnd);
    freezeAtEnd=null;
  }
  // Schedule the freeze on the audio clock, so a delayed or throttled UI
  // timer cannot truncate a fade or suspend a newly resumed phrase.
  function gate(unlock=false) {
    if (!ctx || disposed) return;
    cancelFreeze();
    const now=ctx.currentTime,on=enabled && !paused;
    if (on) {
      // Keep the first ignition crisp. Returning from a menu opens slowly.
      retarget(master.gain,.83,now,unlock ? .055 : .56);
    }
    if (on || unlock) ctx.resume().catch(()=>{if(!disposed) notify();});
    if (on || (!unlock && ctx.state==='suspended')) return;
    const length=enabled ? .38 : .16;
    retarget(master.gain,0,now,length);
    const clock=freezeAtEnd=track(ctx.createConstantSource());
    clock.offset.value=0;
    clock.connect(master);
    clock.onended=()=>{
      release(clock);
      freezeAtEnd=null;
      if (!disposed && (!enabled || paused)) ctx.suspend().catch(()=>{});
    };
    clock.start(now);
    clock.stop(now+length+.01);
  }
  function setEnabled(on,state,rover) {
    if (!available || disposed || (!on && !enabled)) return;
    if (!ctx) {
      try { initialize(); }
      catch(error) {
        // Never reuse an incomplete graph after a WebView audio API fails.
        if(ctx){
          ctx.onstatechange=null;
          try { ctx.close()?.catch(()=>{}); } catch {}
          ctx=null;
          live.clear();
        }
        throw error;
      }
    }
    // Sample before the first input reaches physics. Otherwise the detector
    // sees a running engine on its first frame and misses the ignition.
    if (on && !enabled && mix.values.mechanical>0 && Number.isFinite(state.gear)) mechanics.update(state,rover);
    enabled=on;
    if (!enabled) {
      music.reset();mechanics.reset();
      clearPulses();resetEnvironment();
    }
    gate(on);
  }
  function resetEnvironment() {
    lanes.reset();
    surface.reset();
    air.gain.setTargetAtTime(0,ctx.currentTime,.025);
    hull?.gain.setTargetAtTime(0,ctx.currentTime,.025);
    wind?.gain.setTargetAtTime(0,ctx.currentTime,.025);
    source.level.setTargetAtTime(0,ctx.currentTime,.025);
  }
  function foregroundCue(name) {
    switch(name) {
      case 'discovery': case 'waterSample': case 'iceSample': case 'rockSample':
        focus.hold('mechanical',.76);
        break;
      case 'rockLand': case 'waterLand': case 'iceLand': case 'bump':
      case 'scan': case 'probe':
        focus.hold('mechanical',.36);
    }
  }
  function clearPulses(bus) {
    if(!ctx)return;
    for(const [osc,voice] of pulses){
      if(bus && voice.bus!==bus)continue;
      osc.stop();
      voice.close();
    }
    if(bus!=='environment')nextPing=0;
    focus.clear(bus);
  }
  // Both instrument families use the same lifecycle. A return still in
  // flight must not sound on the next world, or after a mute/pause.
  function pulse(bus,hz,at,peak,attack,decay) {
    const osc=track(ctx.createOscillator()),env=track(ctx.createGain());
    osc.frequency.value=hz;
    env.gain.setValueAtTime(0,at);
    env.gain.linearRampToValueAtTime(peak,at+attack);
    env.gain.exponentialRampToValueAtTime(.0001,at+decay);
    osc.connect(env).connect(buses[bus]);
    function close() {
      osc.onended=null;
      pulses.delete(osc);
      release(osc);release(env);
    }
    pulses.set(osc,{bus,close});
    osc.onended=close;
    osc.start(at);osc.stop(at+.25);
  }
  function sciencePulse(hz) {
    if(!enabled || paused || disposed || !mix.values.environment || ctx.state!=='running')return;
    focus.hold('environment',.36);
    pulse('environment',hz,ctx.currentTime,.085,.009,.24);
  }
  function echoPulse(ping) {
    const now=ctx.currentTime;
    if(now<nextPing || !mix.values.mechanical)return;
    nextPing=now+.45;
    // Sonify the round trip with a stretched delay. The displayed depths
    // are read from the terrain, independent of audio timing or mute state.
    const delay=.085+Math.min(.32,ping.depth*(ping.water ? .004 : .006));
    focus.hold('mechanical',delay+.23);
    const hz=ping.water?880:658;
    pulse('mechanical',hz,now,.072,.006,.105);
    pulse('mechanical',hz*.75,now+delay,.052,.006,.23);
  }
  function update(state,camera,rover,receiving=false,load=1) {
    listening=!!(enabled && !paused && receiving && mix.values.environment);
    const ping=rover?.echoPing, fresh=ping && ping!==lastPing;
    lastPing=ping;
    if (!enabled || paused || disposed || ctx.state!=='running') return;
    if(lastTick>=0 && (state.tick<lastTick || recoveries!==state.recoveries)){
      clearPulses();
      resetEnvironment();
    }
    lastTick=state.tick;
    recoveries=state.recoveries;
    if(fresh)echoPulse(ping);
    const foreground=mix.values.mechanical>0 ? mechanics.update(state,rover,load) : 0;
    const scanning=state.scan && state.focusId && state.scanProgress<1;
    const sampling=rover?.phase==='drive' && rover.progress>0 && rover.progress<1 && !rover.sampled;
    if((scanning || sampling) && !focus.active) focus.hold('mechanical',.26);
    // Do not start a new ambient phrase in the gap between two P1/P2
    // pulses. Only the audible peaks themselves duck an existing theme.
    if(mix.values.music>0) music.update(state,camera,rover,focus.active || listening);
    const targetLevel=1-foreground*Math.min(1,mix.values.mechanical/.54);
    if (targetLevel!==gearLevel) {
      cabin.gain.setTargetAtTime(targetLevel,ctx.currentTime,targetLevel<gearLevel ? .48 : .82);
      gearLevel=targetLevel;
    }
    if(!mix.values.environment)return;
    lanes.update(state,camera);
    surface.update(state,rover);
    const t=ctx.currentTime;
    const speed=Math.hypot(...state.velocity),e=state.environment;
    const friction=state.sliding ? Math.min(1,speed/2) : 0;
    const contact=state.contact;
    const age=contact ? state.time-contact.tick/flightConfig.stepHz : Infinity;
    const splash=contact && !['manual','land','skim'].includes(contact.kind) ? Math.exp(-age*5) : 0;
    const noise=.065*e.atmosphere*Math.min(1,speed)+.15*e.cloud+.19*state.peaks.ring+
      .1*state.peaks.pressure+.07*e.belt+.11*e.stream+.12*friction;
    air.gain.setTargetAtTime(noise+(mobile?.18:.28)*splash,t,mobile?.12:.05);
    if(mobile){
      const travel=state.landed||rover||listening?0:Math.min(1,speed/flightConfig.cruiseSpeed);
      const flow=Math.sqrt(travel);
      const drive=Math.max(0,state.throttle)*load;
      hullBand.frequency.setTargetAtTime(155+85*flow+44*drive,t,.22);
      hull.gain.setTargetAtTime(.18*flow,t,.42);
      windBand.frequency.setTargetAtTime(440+610*travel+65*Math.sin(t*.51),t,.48);
      wind.gain.setTargetAtTime((.052+.008*Math.sin(t*.83))*travel,t,.6);
    }
    let best=0,target;
    for (const b of bodies) {
      if (!(b.audioRange || b.scanRange)) continue;
      const distance=relative.fromArray(b.position).distanceTo(camera.position);
      const strength=Math.min(1,((b.audioRange??b.scanRange)/distance)**2);
      if (strength>best) { best=strength;target=b; }
    }
    if (!target) return;
    right.set(1,0,0).applyQuaternion(camera.quaternion);
    const direction=relative.fromArray(target.position).sub(camera.position).normalize();
    pan.pan.setTargetAtTime(direction.dot(right),t,.07);
    const pulse=target.period ? .15+e.pulse+1.4*e.beam : 1;
    const signal=state.scan && state.focusId && state.scanProgress<1 ? .012 : target.period ? .017 : .011*(e.tide+e.aurora+e.dust+e.ring);
    source.hz.setTargetAtTime(target.period ? 440 : target.kind==='lens' ? 55-18*e.tide :
      target.kind==='nebula' ? 311+120*e.dust : 220+110*e.aurora,t,.3);
    source.level.setTargetAtTime(signal*best*pulse*e.signal,t,.075);
  }
  return {
    check(){
      if(!enabled || paused || disposed) return;
      for(const [i,hz] of [493.88,659.25].entries()) {
        const at=ctx.currentTime+.045+i*.115;
        const oscillator=track(ctx.createOscillator()),gain=track(ctx.createGain());
        oscillator.frequency.value=hz;
        gain.gain.setValueAtTime(0,at);
        gain.gain.linearRampToValueAtTime(.066,at+.016);
        gain.gain.exponentialRampToValueAtTime(.0001,at+.81);
        oscillator.connect(gain).connect(buses.mechanical);
        oscillator.onended=()=>{ release(oscillator); release(gain); };
        oscillator.start(at);oscillator.stop(at+.83);
      }
    },
    // The title never observes a planet or fires any vehicle cues.
    preview(introId) {
      if (enabled && !paused && !disposed && ctx.state==='running' && mix.values.music>0)
        music.preview(introId);
    },
    available,setEnabled,update,setVolume,get volumes(){return {...mix.values};},
    set onChange(listener){notify=listener;},
    get paused(){return paused;},
    get enabled(){return enabled;},
    sciencePulse,
    // Explicit playback after returning to flight. Use the same environment
    // bus, focus and pause/volume cancellation as the pulse instrument.
    replayEcho(amplitudes,spacing){
      if(!enabled||paused||disposed||!mix.values.environment)return;
      const start=ctx.currentTime+.55;
      focus.hold('environment',.55+amplitudes.length*spacing);
      amplitudes.forEach((level,i)=>pulse('environment',660,start+i*spacing,.1*level,.009,.18));
    },
    get running(){return enabled && ctx.state==='running';},
    get nodes(){return live.size;},
    get metrics(){return {...music?.metrics,...mechanics?.metrics,...lanes?.metrics,...surface?.metrics,
      backgroundGain:focus?.gain??1,instrumentVoices:pulses.size,listening};},
    pause(value){
      if(value && !paused)clearPulses();
      paused=value;gate();notify();
    },
    dispose(){
      disposed=true;
      cancelFreeze();
      clearPulses();
      lanes?.dispose();
      surface?.dispose();
      music?.dispose();
      mechanics?.dispose();
      for (const node of live) release(node);
      ctx?.close();
    },
  };
}
