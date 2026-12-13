import {bodies} from './catalog.mjs';
import {flightConfig} from './tuning.mjs';

const pulse=bodies.find(b=>b.id==='pulse');
const hz=flightConfig.stepHz;
// Simulation units. At 100 u/s the full P1 reception volume spans less
// than one rotation of the source, even at the 32 u/s cruise limit.
const propagation=100;
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const range=p=>distance(p,pulse.position);
const inRange=d=>d>pulse.radius && d<4*pulse.scanRange;
const close=(x,y)=>Number.isFinite(x)&&Math.abs(x-y)<1e-7;
const baseline=(a,b)=>distance(a,b)>=12 && Math.abs(range(a)-range(b))>=4;
const arrival=(p,cycle)=>cycle*pulse.period+range(p)/propagation;
// The ship clock acquires a fixed simulated phase error on its first lock.
// Keep it constant across both stations, independent of rendering cadence.
const offset=cycle=>(cycle%2?1:-1)*(3+cycle%3)*.05;
const delay=(a,b)=>(b.arrival-a.arrival)-(b.cycle-a.cycle)*pulse.period;

function station(s,bias){
  if(!Array.isArray(s?.position)||s.position.length!==3||
     ![...s.position].every(Number.isFinite)||!inRange(range(s.position))||
     !Number.isSafeInteger(s.cycle)||s.cycle<1||
     !close(s.arrival,arrival(s.position,s.cycle)+bias))return null;
  return Object.freeze({position:Object.freeze([...s.position]),cycle:s.cycle,arrival:s.arrival});
}

// Evidence can come from an earlier session. Reconstruct the expected
// arrivals, chronological order and minimum travel time from both fixes.
export function timingMeasurement(r){
  if(r?.id!=='pulse'||!Number.isSafeInteger(r.tick)||r.tick<0||
     !Number.isSafeInteger(r.a?.cycle))return null;
  const bias=offset(r.a.cycle);
  const a=station(r.a,bias),b=station(r.b,bias);
  if(!a||!b||b.cycle<a.cycle+2||!baseline(a.position,b.position))return null;
  const d=distance(a.position,b.position),lag=delay(a,b);
  if(b.arrival-bias>r.tick/hz+1e-6 || b.arrival-a.arrival<d/flightConfig.cruiseSpeed ||
     !close(r.distance,d)||!close(r.delay,lag)||!close(r.correction,-bias))return null;
  return {tech:'P2',id:'pulse',tick:r.tick,a,b,distance:d,delay:lag,correction:-bias};
}

export function createTiming(){
  let a,b,previous,attempts=0,correction=0,recoveries,lastTick;
  function stop(){previous=null;attempts=0}
  function reset(){stop();a=b=null;correction=0}
  function read(s,reference=a){
    const d=range(s.position),speed=Math.hypot(...s.velocity);
    const phase=(s.tick/hz-d/propagation)/pulse.period;
    const separation=reference?distance(reference.position,s.position):0;
    const radial=reference?d-range(reference.position):0;
    const signal=!!s.environment.pulse && inRange(d) && !s.landed;
    const reason=!signal?'range':s.warning?'danger':reference&&separation<12?'near':
      reference&&Math.abs(radial)<4?'radial':speed>.5?'speed':'';
    return {phase,signal,reason,speed,separation,radial,backAway:d<pulse.scanRange,lag:radial/propagation,
      next:(Math.floor(phase)+1-phase)*pulse.period};
  }
  function frame(s,phase){return {tick:s.tick,position:[...s.position],phase}}
  function begin(s){
    const view=read(s);
    if(previous||b||view.reason)return false;
    previous=frame(s,view.phase);
    recoveries=s.recoveries;lastTick=s.tick;
    return true;
  }
  function sample(s){
    if(!previous&&!a)return;
    if(recoveries!==s.recoveries||s.tick<lastTick){
      reset();return 'reset';
    }
    lastTick=s.tick;
    if(!previous||s.tick===previous.tick)return;
    const view=read(s),dt=(s.tick-previous.tick)/hz;
    if(view.reason||dt>.5||distance(previous.position,s.position)>.6*dt){
      stop();return 'lost';
    }
    const cycle=Math.floor(view.phase),before=previous;
    previous=frame(s,view.phase);
    if(cycle<=Math.floor(before.phase))return;
    if(++attempts===1)return 'peak';
    // Interpolate where the moving receiver met the wavefront, rather than
    // treating the end of this display frame as the instant of reception.
    const f=(cycle-before.phase)/(view.phase-before.phase);
    const position=before.position.map((x,i)=>x+f*(s.position[i]-x));
    stop();
    if(a&&!baseline(a.position,position))return 'lost';
    const fix={position,cycle,arrival:arrival(position,cycle)+offset(a?.cycle??cycle)};
    if(a){b=fix;return 'B'}
    a=fix;return 'A';
  }
  function tune(step){
    if(b&&Math.abs(step)===1)correction=Math.max(-350,Math.min(350,correction+50*step));
  }
  function error(){
    if(!b)return null;
    const residual=s=>s.arrival-arrival(s.position,s.cycle);
    return correction+Math.round(500*(residual(a)+residual(b)));
  }
  function calibrate(s){
    if(error()!==0||recoveries!==s.recoveries||s.tick<lastTick)return null;
    return timingMeasurement({id:pulse.id,tick:s.tick,a,b,distance:distance(a.position,b.position),
      delay:delay(a,b),correction:correction/1000});
  }
  return {read,begin,sample,stop,reset,tune,calibrate,
    get a(){return a},get b(){return b},get active(){return !!previous},get peaks(){return attempts},
    get correction(){return correction},get error(){return error()},get delay(){return b?delay(a,b):null}};
}
