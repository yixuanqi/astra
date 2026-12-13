import {surfaceField,roverConfig} from './rover.mjs';
import {bayReading} from './echo-bay.mjs';
import {ridgeHeight} from './rock.mjs';
import {diveConfig} from './dive.mjs';

const clamp=x=>Math.max(0,Math.min(1,x));
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];

// Two decorrelated bands share the cabin noise buffer. All other sounds
// here originate in the landscape, not the wheels, instruments or engine.
export function createSurfaceAudio(ctx,bodies,destination,track,release,noiseBuffer) {
  const index=new Map(bodies.filter(b=>['blue','ochre','drift'].includes(b.id)).map(b=>[b.id,b]));
  const normal=[0,0,0],field={},sea={};
  const nodes=[],sources=[];
  let low,high,reflection,delay,resonator,level;
  let id='',zone=-1,depth=0,current=0,arch=false,gain=0,echo=0;
  let lastTick,recovery,quietSince,nextTone=0,disposed=false;
  function hold(node) {
    nodes.push(track(node));
    return node;
  }
  function band(type,rate) {
    const source=hold(ctx.createBufferSource()),filter=hold(ctx.createBiquadFilter());
    const amp=hold(ctx.createGain()),pan=hold(ctx.createStereoPanner());
    amp.gain.value=0;
    filter.type=type;
    source.buffer=noiseBuffer;
    source.playbackRate.value=rate;
    source.loop=true;
    source.connect(filter).connect(amp).connect(pan);
    pan.connect(destination);
    pan.connect(delay);
    source.start();
    sources.push(source);
    return {filter,amp,pan};
  }
  function start() {
    delay=hold(ctx.createDelay(.1));
    reflection=hold(ctx.createGain());
    reflection.gain.value=0;
    delay.connect(reflection).connect(destination);
    low=band('lowpass',.87);
    high=band('bandpass',1.13);
  }
  function tune(layer,hz,q,amount,pan,t) {
    layer.filter.frequency.setTargetAtTime(hz,t,.18);
    layer.filter.Q.setTargetAtTime(q,t,.18);
    layer.amp.gain.setTargetAtTime(amount,t,.17);
    layer.pan.pan.setTargetAtTime(pan,t,.23);
  }
  // One resonator per occupied scene. Short rising droplets and the
  // slower, downward creak of an ice sheet never queue up across a pause.
  function ring(t,hz,to,volume,duration,rest) {
    if(t<nextTone)return;
    if(!resonator) {
      resonator=hold(ctx.createOscillator());
      level=hold(ctx.createGain());
      level.gain.value=0;
      resonator.connect(level);
      level.connect(destination);
      level.connect(delay);
      resonator.start();
      sources.push(resonator);
    }
    resonator.frequency.setValueAtTime(hz,t);
    resonator.frequency.exponentialRampToValueAtTime(to,t+duration);
    level.gain.setValueAtTime(0,t);
    level.gain.linearRampToValueAtTime(volume,t+duration*.09);
    level.gain.exponentialRampToValueAtTime(.00001,t+duration*.95);
    level.gain.linearRampToValueAtTime(0,t+duration);
    nextTone=t+duration+rest;
  }
  function clear() {
    id='';
    zone=-1;
    current=depth=echo=gain=0;
    arch=false;
  }
  function reset() {
    for(const source of sources)source.stop();
    for(const node of nodes)release(node);
    sources.length=nodes.length=0;
    low=high=reflection=delay=resonator=level=null;
    nextTone=0;
    quietSince=lastTick=recovery=undefined;
    clear();
  }
  function update(state,rover) {
    if(disposed)return;
    const t=ctx.currentTime;
    const world=rover?.id||state.landed||state.sliding;
    if(lastTick>state.tick || recovery!==state.recoveries || (id && world && world!==id))reset();
    lastTick=state.tick;
    recovery=state.recoveries;
    if(!index.has(world)) {
      if(!low)return;
      if(quietSince===undefined) {
        clear();
        quietSince=t;
        low.amp.gain.setTargetAtTime(0,t,.043);
        high.amp.gain.setTargetAtTime(0,t,.043);
        if(level) {
          level.gain.cancelScheduledValues(t);
          level.gain.setTargetAtTime(0,t,.033);
        }
      } else if(t-quietSince>.38)reset();
      return;
    }
    if(!low)start();
    quietSince=undefined;
    id=world;
    // Use the rover's already sampled field. With the rover stowed, find
    // the corresponding point under the landing struts in body space.
    const n=rover?.normal??normal;
    if(n===normal) {
      const center=index.get(id).position;
      for(let i=0;i<3;i++)normal[i]=state.position[i]-center[i];
      const r=Math.hypot(...normal);
      for(let i=0;i<3;i++)normal[i]/=r||1;
    }
    const terrain=rover?.zone!=null ? rover : surfaceField(id,n,field);
    zone=terrain.zone;
    const speed=clamp(Math.abs(rover?.speed??0)/(rover?.dive ? diveConfig.boost : roverConfig.boost));
    const wind=.5+.5*Math.sin(.61*t+1.36*Math.sin(.27*t));
    const drift=.37*Math.sin(.67*t);
    const flutter=.5+.5*Math.sin(t*4.17+2.33*Math.sin(t*1.38));
    if(id==='blue') {
      const d=rover?.dive,water=d?.water??bayReading(n,sea);
      current=water.current;
      depth=d?.depth??0;
      arch=!!d?.inArch;
      const deep=1-Math.exp(-depth/5),vertical=clamp(Math.abs(d?.vertical??0)/12);
      const shallow=Math.max(zone>=3 ? 1 : 0,clamp((24-water.depth)/14));
      const swell=(.5+.5*Math.sin(1.12*t+.79*Math.sin(.41*t)))**2;
      const flow=rover?.right ? dot(water.flow,rover.right)*current : 0;
      const surf=.017+.026*shallow+.021*current;
      const wash=.033+.041*swell+.023*current;
      gain=wash*(1-deep)+(.096+.037*vertical+.016*speed)*deep;
      tune(low,(286+317*swell+181*current)*(1-deep)+142*deep,.2,gain,drift*.64,t);
      tune(high,(809+1270*shallow+740*current)*(1-deep)+322*deep,1.2+deep,
        surf*(.49+.51*swell+.25*speed)*(1-deep)+(.023+.027*vertical)*deep,flow*.49-drift,t);
      echo=arch ? .48 : .08*deep;
      delay.delayTime.setTargetAtTime(arch ? .016 : .066,t,.07);
      if(deep>.25) {
        const pitch=314+813*flutter;
        ring(t,pitch,pitch*1.46,.008+.012*vertical+.007*speed,.061+.068*wind,
          (.18+.75*flutter)/(1+vertical*3+speed));
      }
    } else if(id==='ochre') {
      const height=clamp(ridgeHeight(n,rover?.home)/.082);
      const exposure=Math.max(height,zone===1 ? .78 : 0);
      const valley=terrain.canyon ? clamp(1-Math.abs(terrain.cross)/.27)*clamp((terrain.along-.15)/.19) : 0;
      const shelter=valley*(1-exposure);
      gain=(.032+.027*wind+.017*exposure)*(1-.33*shelter);
      tune(low,243+179*wind+118*exposure,.54,gain,drift,t);
      tune(high,zone===5?1870:557+588*exposure+161*wind,1.42,
        (.015+.019*exposure+.012*wind+.006*speed)*(1-.38*shelter),-drift*.87,t);
      echo=shelter*(.37+.19*Math.abs(rover?.turn??0));
      delay.delayTime.setTargetAtTime(.036+.022*shelter,t,.13);
    } else {
      const snow=zone===2 || zone===4,crack=zone===1;
      gain=.024+.023*wind;
      tune(low,(snow?335:624)+134*wind,.3,gain,drift,t);
      tune(high,zone===3?2810:snow?907:1520,zone===3?4:1.57,
        (.013+.014*wind+.004*speed)*(snow ? .68 : 1),-drift,t);
      echo=crack ? .29 : 0;
      delay.delayTime.setTargetAtTime(.071,t,.14);
      if(crack)ring(t,223+flutter*62,131+wind*33,.019,1.61,3.8+5.5*wind);
    }
    reflection.gain.setTargetAtTime(echo,t,.18);
  }
  return {
    update,reset,
    get metrics(){return {surfaceId:id,surfaceZone:zone,surfaceDepth:depth,surfaceArch:+arch,
      surfaceCurrent:current,surfaceGain:gain,surfaceEcho:echo};},
    dispose(){disposed=true;reset();},
  };
}
