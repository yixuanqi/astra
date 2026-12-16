import {workshop} from './catalog.mjs';
import {surfaceField,roverConfig} from './rover.mjs';
import {bayReading} from './echo-bay.mjs';
import {reliefHeight,terrainKind} from './relief.mjs';
import {ridgeHeight} from './rock.mjs';
import {diveConfig} from './dive.mjs';

const clamp=x=>Math.max(0,Math.min(1,x));
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];

// Two decorrelated bands share the cabin noise buffer. All other sounds
// here originate in the landscape, not the wheels, instruments or engine.
export function createSurfaceAudio(ctx,bodies,destination,track,release,noiseBuffer) {
  const index=new Map(bodies.filter(b=>b.satellite||['blue','ochre','drift','amber','prism','dune','caldera','brine'].includes(b.id)).map(b=>[b.id,b]));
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
    const elevation=rover?.elevation??reliefHeight(id,n);
    const kind=rover?.terrainKind??terrainKind(id,n,elevation);
    if(id==='blue' && elevation>0) {
      current=depth=echo=0;arch=false;
      const coast=1-clamp(elevation/.09);
      // A low rushing swell breaks into sharper spray over a reef. Raised
      // headlands exchange that close wash for an exposed wind and a short echo.
      const reef=kind===3,headland=kind===4;
      const swell=(.5+.5*Math.sin(1.12*t+.79*Math.sin(.41*t)))**2;
      const surf=(reef?.80:coast)*(.46+.54*swell);
      gain=.023+.024*wind+.038*surf+(headland?.018*wind:0);
      tune(low,231+120*wind+108*surf,.45,gain,drift,t);
      tune(high,830+576*wind+(reef?860:headland?490:0),1.4,
        .007+.036*surf+.012*speed+(headland?.014:0),-drift,t);
      if(headland||reef){
        echo=headland?.19:.11;
        delay.delayTime.setTargetAtTime(headland?.054:.023,t,.11);
      }
    } else if(id==='blue') {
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
    } else if(id==='dune'){
      const gust=wind*(kind===3?.49:1);
      gain=.026+.058*gust+.009*speed;
      tune(low,155+207*gust,.47,gain,drift,t);
      tune(high,911+1182*gust,.97,.011+.029*gust+.017*speed,-drift,t);
      echo=kind===4?.26:.04;
      delay.delayTime.setTargetAtTime(.057,t,.12);
    } else if(id==='caldera'){
      const pulse=.5+.5*Math.sin(1.4*t+2*wind);
      gain=.039+.022*pulse+(kind===3?.023:0);
      tune(low,91+66*pulse,1.18,gain,.29*drift,t);
      tune(high,481+832*flutter,.57,.018+.009*speed+.014*pulse,drift,t);
      echo=kind===3?.32:.09;
      delay.delayTime.setTargetAtTime(.086,t,.12);
    } else if(id==='brine'){
      gain=.017+.018*wind;
      tune(low,319+128*wind,.67,gain,drift,t);
      tune(high,1310+561*wind,2.3,.012+.008*speed,-drift,t);
      echo=kind===4?.29:.11;
      delay.delayTime.setTargetAtTime(.078,t,.12);
      ring(t,730+139*flutter,464+99*wind,.012,.76,3+4*wind);
    } else if(id==='amber'||id==='prism') {
      const ice=id==='prism',ridge=kind===3,pit=kind===4;
      gain=.022+.028*wind+.009*speed;
      tune(low,(ice?318:154)+111*wind,.55,gain,drift,t);
      tune(high,(ice?1720:840)+365*wind,ice?2.5:.84,.014+.01*speed+.011*wind,-drift,t);
      echo=pit?.37:ridge?.22:.06;
      delay.delayTime.setTargetAtTime(pit?.085:.036,t,.14);
      if(ice)ring(t,541+36*flutter,821+30*wind,ridge?.024:.012,1.48,2.8+wind*4);
    } else if(workshop.profile(id)==='diamond'){
      // A ringing chassis on continuous crystal. Crushed grains in the
      // valley damp it and replace the high ring with a shorter crunch.
      const chips=kind===3,sheet=kind===4;
      gain=(chips?.035:sheet?.015:.021)*speed;
      tune(low,(chips?125:sheet?285:345)+26*flutter,.96,gain,drift,t);
      tune(high,(chips?670:sheet?1550:1890)+206*speed,chips?.71:3.1,gain*(chips?.43:.77),-drift,t);
      echo=chips?.034:sheet?.14:.22;
      delay.delayTime.setTargetAtTime(sheet?.039:.071,t,.11);
      if(!chips&&speed>.11)ring(t,sheet?664:820,1210+67*speed,.014,1.07,3.4+speed*3);
    } else if(workshop.profile(id)==='gold'){
      // Short resonances transmit through the wheels. Powder damps both
      // the high overtones and the returning vibration of the chassis.
      const powder=kind===4,mirror=kind===2,crystal=kind===3;
      gain=(powder?.036:mirror?.014:.029)*speed;
      tune(low,(powder?104:mirror?227:167)+38*flutter,.88,gain,drift,t);
      tune(high,(powder?390:mirror?1340:812)+172*speed,powder?.43:2.24,gain*(powder?.19:.53),-drift,t);
      echo=crystal?.23:powder?.012:.071;
      delay.delayTime.setTargetAtTime(crystal?.086:.043,t,.14);
      if(crystal&&speed>.1)ring(t,672+21*flutter,1091+47*speed,.016,1.3,3+speed*4);
    } else if(workshop.get(id)){
      // Sonify vibrations transmitted through the running gear and hull.
      const profile=workshop.profile(id),frost=profile==='rime',rock=profile==='kiln',ridge=kind===3;
      const rumble=.12+.88*speed;
      gain=(ridge?.043:.025)*rumble;
      tune(low,(frost?236:rock?143:96)+43*flutter,.86,gain,drift,t);
      tune(high,(frost?1680:rock?842:460)+160*wind,2.1,.011*rumble,-drift,t);
      echo=kind===2?.18:.035;
      delay.delayTime.setTargetAtTime(rock?.064:.042,t,.14);
      if(frost&&speed>.1)ring(t,497+38*flutter,910+30*wind,.017,1.3,3+speed*4);
    } else if(id==='ochre') {
      const height=clamp(ridgeHeight(n)/.082);
      const exposure=Math.max(height,clamp(elevation/.30),zone===1 ? .78 : 0);
      const valley=terrain.canyon ? clamp(1-Math.abs(terrain.cross)/.27)*clamp((terrain.along-.15)/.19) : 0;
      const shelter=valley*(1-exposure);
      const cone=kind===3,impact=kind===4;
      const rumble=cone?.018+.013*flutter:0;
      gain=(.032+.027*wind+.017*exposure)*(1-.33*shelter)+rumble;
      tune(low,cone?128+56*wind:243+179*wind+118*exposure,cone?1.6:.54,gain,drift,t);
      tune(high,zone===5?1870:557+588*exposure+161*wind+(cone?386:0),1.42,
        (.015+.019*exposure+.012*wind+.006*speed+.5*rumble)*(1-.38*shelter),-drift*.87,t);
      echo=impact?.17+.15*(1-clamp(elevation/.35)):shelter*(.37+.19*Math.abs(rover?.turn??0));
      delay.delayTime.setTargetAtTime(impact?.081:.036+.022*shelter,t,.13);
    } else {
      const snow=zone===2 || zone===4,rift=kind===3,crack=rift||zone===1;
      gain=.024+.023*wind+(kind===2?.019*wind:rift?.009:0);
      tune(low,(snow?335:624)+134*wind,.3,gain,drift,t);
      tune(high,zone===3?2810:snow?907:1520,zone===3?4:1.57,
        (.013+.014*wind+.004*speed)*(snow ? .68 : 1),-drift,t);
      echo=rift?.44:crack?.29:0;
      delay.delayTime.setTargetAtTime(rift?.091:.071,t,.14);
      if(rift)ring(t,318+flutter*55,116+wind*23,.022,1.08,2.2+3.5*wind);
      else if(crack)ring(t,223+flutter*62,131+wind*33,.019,1.61,3.8+5.5*wind);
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
