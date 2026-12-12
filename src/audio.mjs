import {flightConfig} from './tuning.mjs';
import {Vector3} from 'three';
import {createMechanics} from './mechanics.mjs';
import {createMusic} from './music.mjs';

const levels=Object.freeze({music:.84,environment:.5,mechanical:.54});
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

// The switch is session-only. Browser audio and music downloads are never
// initialized by the presence of a settings record.
export function createAudio(bodies) {
  const mix=createVolumes(),buses={},live=new Set();
  let ctx,master,music,cabin,mechanics,air,source,pan;
  let focus=1,enabled=false,paused=false,disposed=false,timer;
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
    ctx=new AudioContext();
    master=track(ctx.createGain());
    master.gain.value=0;
    master.connect(ctx.destination);
    for (const [name,value] of Object.entries(mix.values)) {
      const bus=buses[name]=track(ctx.createGain());
      bus.gain.value=value;
      bus.connect(master);
    }
    cabin=track(ctx.createGain());
    cabin.connect(buses.music);
    music=createMusic(ctx,bodies,cabin,track,release);
    pan=track(ctx.createStereoPanner());
    pan.connect(buses.environment);
    source=tone(220,'sine',pan);
    mechanics=createMechanics(ctx,buses.mechanical,track,release);
    if (mix.values.mechanical>0) mechanics.warm();
    const buffer=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);
    const noise=buffer.getChannelData(0);
    for (let i=0;i<noise.length;i++) noise[i]=Math.random()*2-1;
    const loop=track(ctx.createBufferSource()),filter=track(ctx.createBiquadFilter());
    loop.buffer=buffer;
    loop.loop=true;
    filter.frequency.value=650;
    loop.connect(filter);
    air=track(ctx.createGain());
    air.gain.value=0;
    filter.connect(air).connect(buses.environment);
    loop.start();
  }
  function setVolume(name,value) {
    if (!Object.hasOwn(levels,name) || !Number.isFinite(value)) return;
    mix.save(name,value);
    if (!ctx || disposed) return;
    buses[name].gain.setTargetAtTime(mix.values[name],ctx.currentTime,.028);
    if (name==='music' && value<=0) music.reset();
    if (name==='mechanical') {
      if (value>0) mechanics.warm();
      else mechanics.reset();
    }
  }
  // Fade first, then freeze the *audio* clock. Returning from a menu does
  // not consume the rest of a phrase or unpause on a late decode.
  function gate() {
    clearTimeout(timer);
    if (!ctx || disposed) return;
    const on=enabled && !paused;
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(on ? .83 : 0,ctx.currentTime,.018);
    if (on) ctx.resume().catch(()=>{});
    else timer=setTimeout(()=>{
      if (!disposed && (!enabled || paused)) ctx.suspend().catch(()=>{});
    },160);
  }
  async function toggle() {
    if (disposed) return false;
    if (!ctx) initialize();
    clearTimeout(timer);
    if (!enabled && ctx.state!=='running') await ctx.resume();
    enabled=!enabled;
    if (!enabled) {music.reset();mechanics.reset();}
    gate();
    return enabled;
  }
  function update(state,camera,rover) {
    if (!enabled || paused || disposed) return;
    if (mix.values.music>0) music.update(state,camera,rover);
    const foreground=mix.values.mechanical>0 ? mechanics.update(state,rover) : 0;
    // Give the struts room under the crescendo without changing the score
    // or the player's volume. A music-only mix bypasses this entirely.
    const targetLevel=1-foreground*Math.min(1,mix.values.mechanical/.54);
    if (targetLevel!==focus) {
      cabin.gain.setTargetAtTime(targetLevel,ctx.currentTime,targetLevel<focus ? .27 : .68);
      focus=targetLevel;
    }
    const t=ctx.currentTime;
    const speed=Math.hypot(...state.velocity),e=state.environment;
    const friction=state.sliding ? Math.min(1,speed/2) : 0;
    const contact=state.contact;
    const age=contact ? state.time-contact.tick/flightConfig.stepHz : Infinity;
    const splash=contact && !['manual','land','skim'].includes(contact.kind) ? Math.exp(-age*5) : 0;
    const noise=.065*e.atmosphere*Math.min(1,speed)+.15*e.cloud+.19*state.peaks.ring+
      .1*state.peaks.pressure+.07*e.belt+.11*e.stream+.12*friction;
    air.gain.setTargetAtTime(noise+.28*splash,t,.05);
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
    toggle,update,setVolume,get volumes(){return {...mix.values};},
    get nodes(){return live.size;},
    get metrics(){return {...music?.metrics,...mechanics?.metrics};},
    pause(value){paused=value;gate();},
    dispose(){
      disposed=true;
      clearTimeout(timer);
      music?.dispose();
      mechanics?.dispose();
      for (const node of live) release(node);
      ctx?.close();
    },
  };
}
