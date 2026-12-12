// Ship sounds and instrument sonification. No audio context until a user gesture.
import {flightConfig} from './tuning.mjs';
import {Vector3} from 'three';
export function createAudio(bodies) {
  let ctx, master, engine, motor, air, source, pan, enabled = false, paused = false;
  // Count the graph owned by the game, excluding the device's destination.
  const live = new Set();
  function track(node) { live.add(node); return node; }
  function release(node) { node.disconnect(); live.delete(node); }
  const relative = new Vector3(), right = new Vector3();
  function tone(hz, level, type = 'sine', destination = master) {
    const oscillator = track(ctx.createOscillator()), volume = track(ctx.createGain());
    oscillator.frequency.value = hz;
    oscillator.type = type;
    volume.gain.value = level;
    oscillator.connect(volume).connect(destination);
    oscillator.start();
    return {hz:oscillator.frequency, level:volume.gain};
  }
  function initialize() {
    ctx = new AudioContext();
    master = track(ctx.createGain());
    master.gain.value = 0;
    master.connect(ctx.destination);
    // Slow beating creates a quiet cabin bed.
    tone(110,.018); tone(110.16,.014); tone(164.81,.009);
    pan = track(ctx.createStereoPanner());
    pan.connect(master);
    source = tone(220,0,'sine',pan);
    engine = tone(42,0,'triangle');
    motor = tone(130,0,'triangle');
    const buffer = ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);
    const noise = buffer.getChannelData(0);
    for (let i=0;i<noise.length;i++) noise[i] = Math.random()*2-1;
    const loop = track(ctx.createBufferSource()), filter = track(ctx.createBiquadFilter());
    loop.buffer = buffer;
    loop.loop = true;
    filter.frequency.value = 650;
    air = track(ctx.createGain());
    air.gain.value = 0;
    loop.connect(filter).connect(air).connect(master);
    loop.start();
  }
  function mute() {
    if (!ctx) return;
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(enabled && !paused ? .66 : 0, ctx.currentTime, .022);
  }
  async function toggle() {
    if (!ctx) initialize();
    if (ctx.state === 'suspended') await ctx.resume();
    enabled = !enabled;
    mute();
    return enabled;
  }
  function update(state, camera, rover) {
    if (!enabled || paused) return;
    const t = ctx.currentTime, push = Math.min(1,Math.max(Math.abs(state.throttle), Math.hypot(...state.engine)/8)), speed = Math.hypot(...state.velocity);
    const e=state.environment;
    const friction=state.sliding ? Math.min(1,speed/2) : 0;
    const contact=state.contact;
    const age=contact ? state.time-contact.tick/flightConfig.stepHz : Infinity;
    const splash=contact && contact.kind!=='manual' ? Math.exp(-age*5) : 0;
    const noise=.1*e.atmosphere+.2*e.cloud+.21*state.peaks.ring+.12*state.peaks.pressure+.09*e.belt+.14*e.stream+.12*friction;
    engine.hz.setTargetAtTime(39+28*push+speed*1.6,t,.09);
    engine.level.setTargetAtTime(.015+.095*push,t,.06);
    // The reversible actuator whir follows the same fixed-tick stroke as
    // the hatch. No timed audio callbacks can outlive a pause or a skip.
    const u=rover?.transfer??0;
    const bell=(x,r)=>Math.max(0,1-((u-x)/r)**2);
    const lid=bell(.128,.08)+bell(.906,.073), rail=bell(.215,.053)+bell(.807,.054);
    const latch=bell(.046,.016)+bell(.978,.015);
    const wheels=rover?Math.min(1,Math.abs(rover.speed)*9):0;
    motor.hz.setTargetAtTime(118+61*lid+106*rail+95*wheels-52*latch,t,.027);
    motor.level.setTargetAtTime(.033*lid+.029*rail+.013*wheels+.08*latch,t,.018);
    const servo=.035*lid+.06*rail+.134*latch+(rover?.water ? .07 : .018)*wheels;
    air.gain.setTargetAtTime(.12*push+.002*speed+noise+.35*splash+servo+(state.braking ? .15 : 0),t,.05);
    let best = 0, target;
    for (const b of bodies) {
      if (!(b.audioRange || b.scanRange)) continue;
      const distance = relative.fromArray(b.position).distanceTo(camera.position);
      const strength = Math.min(1,((b.audioRange ?? b.scanRange) / distance)**2);
      if (strength > best) { best = strength; target = b; }
    }
    if (!target) return;
    right.set(1,0,0).applyQuaternion(camera.quaternion);
    const direction = relative.fromArray(target.position).sub(camera.position).normalize();
    pan.pan.setTargetAtTime(direction.dot(right),t,.07);
    const pulse = target.period ? .15+e.pulse+1.4*e.beam : 1;
    source.hz.setTargetAtTime(target.period ? 440 : target.kind === 'lens' ? 55-18*e.tide : target.kind==='nebula' ? 311+120*e.dust : 220+110*e.aurora,t,.3);
    source.level.setTargetAtTime(.042*best*pulse*e.signal,t,.075);
  }
  function chime() {
    if (!enabled) return;
    for (const [i,hz] of [523.25,784,1046.5].entries()) {
      const time = ctx.currentTime+i*.12;
      const osc = track(ctx.createOscillator()), gain = track(ctx.createGain());
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0,time);
      gain.gain.linearRampToValueAtTime(.045,time+.025);
      gain.gain.exponentialRampToValueAtTime(.0001,time+.8);
      osc.connect(gain).connect(master);
      osc.onended = () => { release(osc); release(gain); };
      osc.start(time); osc.stop(time+.82);
    }
  }
  return {toggle,update,chime,get nodes(){return live.size;},pause(value){ paused = value; mute(); },
    dispose(){ for (const node of live) release(node); ctx?.close(); }};
}
