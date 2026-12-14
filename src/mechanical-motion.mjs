import {flightConfig as cfg} from './tuning.mjs';
import {bodies} from './catalog.mjs';
import {reliefHeight} from './relief.mjs';
import {createVehicleMotion,contactMaterial} from './vehicle-motion.mjs';

const ocean=bodies.find(b=>b.id==='blue');
function waterTouch(state) {
  if(!ocean || !state.position)return true;
  const p=ocean.position.map((x,i)=>state.position[i]-x);
  const length=Math.hypot(...p);
  return !length || reliefHeight('blue',p.map(x=>x/length))===0;
}

const clamp=x=>Math.min(1,Math.max(0,x));

// Read the same 120 Hz snapshots as the animations. Some snapshots and the
// rover are mutable, so the previous frame is represented by scalars only.
export function createMechanicalMotion(emit) {
  const vehicle=createVehicleMotion(emit),out={};
  let tick,recoveries,held,landed,sliding,gear,latched;
  let firing,lastIgnition,scanId,records,probe,sequence;
  function reset() {
    tick=undefined;
    vehicle.reset();
    lastIgnition=-Infinity;
    firing=scanId=null;
    probe=held=false;
    out.gear=0;
  }
  reset();
  function update(state,rover) {
    if(recoveries!==state.recoveries || state.tick<tick) reset();
    const first=tick===undefined;
    const dt=(state.tick-tick)/cfg.stepHz;
    const now=state.tick/cfg.stepHz;
    const onSurface=state.landed || state.sliding;
    const force=state.landed?0:Math.hypot(...state.engine);
    const ahead=state.forward.reduce((sum,v,i)=>sum+v*state.engine[i],0);
    // Control corrections and side thrusters open smaller valves. Coast
    // speed alone never drives the chamber or the reverse nozzles.
    const axial=state.braking || state.slowing || !force ? 0 : Math.max(0,ahead);
    const lateral=Math.sqrt(Math.max(0,force*force-axial*axial));
    const main=axial>.2;
    const load=force>(firing ? .09 : .24)?(main?'ignite':'jet'):null;
    out.burn=Math.sqrt(clamp(axial/cfg.cruiseAccel));
    out.jet=Math.sqrt(clamp(lateral/cfg.brakeAccel));
    out.pan=.43*state.strafe;
    if(!first) {
      if((landed || sliding) && !onSurface && force>.1) {
        emit('launch');
        lastIgnition=now;
      } else if(load && !firing && now-lastIgnition>.48) {
        emit(load,main?1:.74,out.pan);
        lastIgnition=now;
      } else if(firing && !load && !onSurface && now-lastIgnition>.16) {
        emit('cutoff',firing==='ignite' ? .84 : .55);
      }
    }
    firing=load;

    // End stops have a dead band. A slow hover at the gear threshold
    // must not ratchet the latch each time altitude changes sign.
    const g=state.gear;
    if(first) latched=g===1?1:g===0?0:null;
    else if(dt>0) {
      out.gear=Math.sqrt(clamp(Math.abs(g-gear)/dt*.78));
      if(latched===0 && g>.014) {emit('gearOpen');latched=null;}
      if(latched===1 && g<.986) {emit('gearUp');latched=null;}
      if(latched===null && (g===1 || g===0)) {
        emit(g?'gearLock':'gearStow');
        latched=g;
      }
    }
    if(!first && onSurface && !landed && !sliding) {
      const weight=clamp((state.contact?.normalSpeed??0)/cfg.touchdownSpeed);
      const material=contactMaterial(onSurface,onSurface==='blue'&&waterTouch(state));
      emit(material+'Land',(.84+.16*weight)*(state.sliding ? .64 : 1));
    } else if(sliding && state.landed && !first) emit('settle');
    out.vehicle=vehicle.update(rover);

    // The HUD also shows 100% when looking at old records. Only a new
    // journal entry or a fresh specimen may resolve an instrument phrase.
    const scan=!rover && state.scan && state.scanProgress<1;
    const id=scan?state.focusId:null;
    const sampling=rover?.phase==='drive' && rover.progress>0 && rover.progress<1 && !rover.sampled;
    if(!first) {
      if(state.records.length>records) emit('discovery');
      else if(scan && (!held || (id && id!==scanId))) emit('scan',id?1:.45);
      if(rover && sequence!==undefined && rover.sampleSeq>sequence) {
        emit(contactMaterial(rover.id,rover.water)+'Sample');
      } else if(sampling && !probe) emit('probe');
      else if(probe && !sampling && rover) emit('retract');
    }
    out.scan=id?state.scanProgress:0;
    out.sample=sampling?rover.progress:0;
    scanId=id;
    held=!rover && state.scan;
    records=state.records.length;
    probe=sampling;
    sequence=rover?.sampleSeq;
    landed=state.landed;
    sliding=state.sliding;
    gear=g;
    recoveries=state.recoveries;
    tick=state.tick;
    return out;
  }
  return {update,reset};
}
