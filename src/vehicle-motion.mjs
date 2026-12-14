import {mechanism,onRamp} from './bay.mjs';
import {roverConfig} from './rover.mjs';
import {flightConfig} from './tuning.mjs';
import {flightGalaxy as galaxy,capability} from './catalog.mjs';

const icy=new Set(galaxy.filter(b=>capability(b).surface==='ice').map(b=>b.id));
// Liquid contact is local, as the ocean world also has solid islands.
export function contactMaterial(id,water) {
  return water?'water':icy.has(id)?'ice':'rock';
}

// Follow the rendered door, slides and wheel travel in both directions.
// The rover mutates in place, so retain scalar measurements between frames.
export function createVehicleMotion(emit) {
  const out={},pose={},closed=mechanism(0);
  let tick,departure,lid,rail,range,peak;
  function reset() {
    tick=-1;
    peak=0;
    out.lid=out.rail=out.roll=out.turn=0;
    out.water=out.transfer=false;
    return out;
  }
  reset();
  function update(s) {
    if(!s) return reset();
    if(s.phase==='recall' || s.tick<tick || s.departureTick!==departure) reset();
    const transfer=out.transfer=onRamp(s);
    const {open,slide,pitch}=transfer?mechanism(s.transfer,pose):closed;
    const extension=(slide+pitch)*.5;
    const travel=transfer?s.range:roverConfig.rolloutRange;
    out.water=s.water;
    out.turn=s.turn;
    out.roll=Math.sqrt(Math.min(1,Math.abs(s.speed)/roverConfig.boost));
    if(tick>=0 && s.tick>tick) {
      const hz=flightConfig.stepHz/(s.tick-tick);
      // Normalize by the peak stroke rates of the two actuators.
      out.lid=transfer ? Math.min(1,.41*Math.abs(open-lid)*hz) : 0;
      out.rail=transfer ? Math.min(1,.27*Math.abs(extension-rail)*hz) : 0;
      if(!lid && open) emit('hatchOpen',1,-.09);
      if(lid && !open) emit('hatchLock',1,-.09);
      if(rail<1 && extension===1) emit('railOut',1,.08);
      if(rail && !extension) emit('railIn',1,-.05);
      // Front axle descending or rear axle backing onto the incline.
      // Match the spring compression peaks in buggy.mjs.
      if(range<.064 && travel>=.064) emit(contactMaterial(s.id,s.water)+'Touch',1,.14);
      if(range<.074 && travel>=.074) emit('axle',.81,-.16,1.15);
      if(range<.084 && travel>=.084) emit('axle',.96,.15,.93);
      if(range>.084 && travel<=.084) emit('board',1,.12);
      if(range>.074 && travel<=.074) emit('axle',.89,.03,1.06);
      if(range>.064 && travel<=.064) emit('axle',.77,-.11,1.22);

      if(s.contact && s.contact.tick>tick) {
        emit('bump',.25+.75*Math.sqrt(s.contact.speed/roverConfig.boost));
        peak=0;
      } else if(!out.roll && peak>.28) {
        emit('roverStop',.45+.55*peak);
        peak=0;
      }
    }
    if(!transfer) peak=Math.max(peak,out.roll);
    tick=s.tick;
    departure=s.departureTick;
    lid=open;
    rail=extension;
    range=travel;
    return out;
  }
  return {update,reset};
}
