import {archCenter,archSpan,bayNormal,bayReading,bayReefs} from './echo-bay.mjs';
import {flightConfig} from './tuning.mjs';
import {reliefHeight} from './relief.mjs';

// Body-fixed coordinates are in u. Depth and clearances are metres below
// the mean water surface. The vehicle position is its pressure hull centre.
export const diveConfig=Object.freeze({
  scale:.003,limit:42,clearance:3.5,archY:.65,halfLength:.055,halfWidth:archSpan,
  roofTop:7,cruise:.128,boost:.20,step:6,initial:24,
});
const cfg=diveConfig,dt=1/flightConfig.stepHz,R=10;
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const arc=(a,b)=>R*Math.acos(Math.min(1,Math.max(-1,dot(a,b))));
const unit=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)&&Math.abs(Math.hypot(...v)-1)<1e-7;
const above=cfg.roofTop-cfg.clearance;
const entrance=.44,exit=.86;
const gates=[entrance,cfg.archY,exit].map(y=>Object.freeze(bayNormal(0,y)));
const foot=bayReefs.find(reef=>reef.kind===2);

export function archCeiling(x) {
  return 13+11*(x/cfg.halfWidth)**2;
}
function below(x,margin) {
  return Math.max(17,archCeiling(Math.min(archSpan,Math.abs(x)+margin))+cfg.clearance);
}
function covered(r,margin) {
  return r.inBay && Math.abs(r.x)<cfg.halfWidth+margin && Math.abs(r.y-cfg.archY)<cfg.halfLength+margin;
}
// The approach between the pillar centrelines is wider than the throat.
// Apply the inner wall limit only at the throat. The contact solver has
// already accounted for hull radius and spherical sliding at the pillars.
const inApproach=r=>r.inBay && Math.abs(r.x)<=archSpan;
function side(r) {
  if(!inApproach(r))return 0;
  if(Math.abs(r.y-entrance)<=.015)return -1;
  if(Math.abs(r.y-exit)<=.015)return 1;
  return 0;
}
function through(r,depth) {
  return r.inBay && Math.abs(r.x)<=archSpan-foot.radius && Math.abs(r.y-cfg.archY)<=.004 &&
    depth>=below(r.x,0) && depth<=Math.min(cfg.limit,r.depth-cfg.clearance);
}

export function passageTarget(s) {
  const d=s.dive;
  if(d?.progress===1)return gates[1];
  if(d?.progress===2)return gates[1-d.side];
  return gates[(d?.water??bayReading(s.normal)).y<cfg.archY?0:2];
}

// Re-evaluate raw survey positions on load. In particular, the opposite
// hemisphere has the same projected x/y, but no passage to survey.
export function validPassage(r) {
  if(r?.id!=='blue'||![r.start,r.through,r.normal].every(unit)||
    ![r.from,r.to,r.depth,r.distance].every(Number.isFinite))return false;
  const a=bayReading(r.start),b=bayReading(r.normal);
  return side(a)*side(b)===-1 && through(bayReading(r.through),r.depth) &&
    Math.abs(r.from-a.depth)<1e-6 && Math.abs(r.to-b.depth)<1e-6 &&
    Math.abs(r.from-r.to)>=6 && Math.abs(r.distance-arc(r.start,r.normal))<1e-6;
}

function survey(s,d,research) {
  if(d.done||!d.target)return;
  const r=d.water;
  if(!inApproach(r)||d.depth<8 || (covered(r,0)&&!d.inArch)){
    d.progress=0;
    return;
  }
  const at=side(r);
  if(d.progress===0 && at) {
    d.side=at;
    d.start=s.normal.slice();
    d.from=r.depth;
    d.progress=1;
  }else if(d.progress===1 && d.inArch && through(r,d.depth)){
    d.through=s.normal.slice();
    d.crossing=d.depth;
    d.progress=2;
  }else if(d.progress===2 && at===-d.side) {
    const record={id:s.id,tick:s.departureTick+s.tick,start:d.start,through:d.through,
      normal:s.normal.slice(),depth:d.crossing,from:d.from,to:r.depth,distance:arc(d.start,s.normal)};
    if(!validPassage(record))return;
    d.award=research.complete('V2',record);
    d.progress=3;
    d.done=true;
  }
}

export function diveCommand(s,action,research) {
  if(s?.phase!=='drive'||s.id!=='blue'||!research?.has?.('V2'))return false;
  const d=s.dive;
  if(!d) {
    if(action!=='toggle'||reliefHeight('blue',s.normal)>0)return false;
    const water=bayReading(s.normal);
    s.dive={water,depth:0,vertical:0,target:cfg.initial,ballast:.5,pitch:0,
      bottom:water.depth,pressure:.1013,blocked:'',inArch:false,emergency:false,
      progress:0,done:false,award:0,returning:'',previous:[]};
    s.sonar=s.echoPing=s.beacon=null;
    s.speed=Math.max(-cfg.boost,Math.min(cfg.boost,s.speed));
    return true;
  }
  if(!d.target && action!=='surface')return false;
  if(action==='toggle'||action==='surface'||action==='deeper'&&d.target>=cfg.limit) {
    d.target=0;
    d.emergency=action!=='toggle';
  }else if(action==='deeper')d.target+=cfg.step;
  else if(action==='shallower')d.target=Math.max(0,d.target-cfg.step);
  else return false;
  return true;
}

// A dock command stays queued until the craft has cleared the beam and
// reached open water. The autopilot must never run through submerged rock.
export function surfaceForReturn(s,mode) {
  s.dive.returning=mode;
  s.dive.target=0;
  s.dive.emergency=true;
  return true;
}

function clearBeam(s,d) {
  const r=d.water;
  // A nearby launch pad suppresses the two pillars together. Move away
  // from the actual obstacle on that sortie (ship or pillars), at fixed x.
  const nearShip=arc(s.home,archCenter)<=archSpan+.23;
  const y=bayReading(nearShip?s.home:foot.normal).y;
  const dy=(r.y>=y?1:-1)*cfg.cruise*dt;
  bayNormal(r.x,r.y+dy,s.normal);
  s.distance+=Math.abs(dy);
}

// On a steep bank the bow can be several metres closer to the rock
// than the depth sounder. Probe the hull perimeter in the same field.
const probe=[],floor={};
function sound(s,direction,distance) {
  const c=Math.cos(distance/R),u=Math.sin(distance/R);
  for(let i=0;i<3;i++)probe[i]=s.normal[i]*c+direction[i]*u;
  return bayReading(probe,floor).depth;
}

export function advanceDive(s,research,travel,arcStep,footprint) {
  const d=s.dive,r=d.water;
  d.blocked='';
  if(!d.target) {
    s.speed=s.turn=0;
    if(d.inArch)clearBeam(s,d);
  }else if(arcStep){
    if(r.depth-d.depth<14) {
      const rise=r.depth-sound(s,s.forward,Math.sign(arcStep)*footprint);
      if(rise>0 && Math.abs(s.speed)*rise>13*footprint){
        // Ease off the propeller before climbing a shelf faster than the
        // vertical thrusters can follow. Reversing downhill stays free.
        s.speed=Math.sign(arcStep)*13*footprint/rise;
        arcStep=s.speed*dt;
      }
    }
    // Preserve the tangent heading when the bow hits the vertical face.
    // At maximum speed each fixed step covers less than 0.002 u.
    const near=covered(r,footprint+cfg.boost*dt);
    const before=d.previous,distance=s.distance,wheel=s.wheel;
    for(let i=0;i<3;i++)before[i]=s.normal[i];
    travel(arcStep);
    // Test the final position including any sideways deflection from a
    // reef. An amphibious crossing is allowed only after surfacing.
    if(reliefHeight('blue',s.normal)>0) {
      for(let i=0;i<3;i++)s.normal[i]=before[i];
      s.distance=distance;s.wheel=wheel;
      s.speed=0;
      d.blocked='coast';
    } else if(near && !d.inArch && d.depth>above) {
      bayReading(s.normal,r);
      if(covered(r,footprint) && d.depth<below(r.x,footprint)) {
        for(let i=0;i<3;i++)s.normal[i]=before[i];
        s.distance=distance;s.wheel=wheel;
        s.speed=0;
        d.blocked='arch';
      }
    }
  }
  bayReading(s.normal,r);
  d.bottom=r.depth;
  const roof=covered(r,footprint);
  d.inArch=roof && d.depth>above;
  const min=d.inArch?below(r.x,footprint):0;
  const bed=d.bottom-d.depth<14?Math.min(d.bottom,
    sound(s,s.forward,footprint),sound(s,s.forward,-footprint),
    sound(s,s.right,footprint),sound(s,s.right,-footprint)):d.bottom;
  const max=roof&&!d.inArch?above:Math.min(cfg.limit,bed-cfg.clearance);
  const target=Math.min(max,Math.max(min,d.target));
  if(!d.blocked) {
    if(target>d.target || (roof&&!d.inArch&&target<d.target))d.blocked='arch';
    else if(target<d.target)d.blocked='bottom';
  }

  // Pump response and drag lag the controller. Pressure, pitch and the
  // seabed constraint all follow measured depth, never the requested dial.
  const fill=d.emergency&&!d.inArch?0:Math.max(0,Math.min(1,.5+.08*(target-d.depth)));
  d.ballast+=(fill-d.ballast)*9*dt;
  d.vertical+=((d.ballast-.5)*32-d.vertical)*7*dt;
  const previous=d.depth;
  d.depth+=d.vertical*dt;
  if(d.depth>=max){d.depth=max;d.vertical=Math.min(0,d.vertical);}
  if(d.depth<=min){d.depth=min;d.vertical=Math.max(0,d.vertical);}
  d.pitch+=(-.022*(d.depth-previous)/dt-d.pitch)*5*dt;
  d.pressure=.1013+.01005*d.depth;
  survey(s,d,research);
  if(!d.target && d.depth<.06)s.dive=null;
}
