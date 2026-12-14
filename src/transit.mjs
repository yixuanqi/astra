import {blocker} from './cruise.mjs';
import {flightConfig} from './tuning.mjs';

// High impulse is available only for an explicitly powered transit. All
// positions and velocities still advance through the ordinary flight solver.
export const transitLimits=Object.freeze({
  speed:240, accel:84, release:100, brake:64, radius:.045, settle:.002
});
// Snapshot the installed hardware at departure. A purchase in another tab
// must not alter an active braking curve, or a prediction made from its plan.
export function transitProfile(research){
  const thrust=research?.has('A4'),braking=research?.has('C4');
  if(!thrust&&!braking)return transitLimits;
  return Object.freeze({...transitLimits,
    accel:thrust?120:transitLimits.accel,
    brake:braking?80:transitLimits.brake,
    speed:thrust&&braking&&research.has('N4')?320:transitLimits.speed
  });
}
const vector=v=>Array.isArray(v)&&v.length===3&&Number.isFinite(Math.hypot(...v))&&v.every(Number.isFinite);
export function transitPlan(state,target,research){
  if(!state||state.landed||state.sliding||state.recoveryFailed||!target?.id||
    !vector(state.position)||!vector(target.position))return null;
  const point=[...target.position],range=Math.hypot(...point.map((n,i)=>n-state.position[i]));
  if(!Number.isFinite(range))return null;
  return {kind:'transit',target,id:target.id,point,range,epoch:state.inputEpoch,limits:transitProfile(research)};
}

// Approximate time to the berth for a free corridor. Account for initial
// closing speed, acceleration, a possible coasting leg and terminal capture.
function estimate(range,closing,cfg){
  const peak=Math.min(cfg.speed,Math.sqrt((2*range+closing*closing/cfg.accel)/(1/cfg.accel+1/cfg.brake)));
  const burn=Math.max(0,(peak-closing)/cfg.accel);
  const coast=Math.max(0,range-burn*(closing+peak)*.5-peak*peak/(2*cfg.brake));
  const capture=Math.min(2.5,Math.log1p(range/cfg.radius)*.29)*transitLimits.brake/cfg.brake;
  return burn+coast/Math.max(1,peak)+peak/cfg.brake+capture;
}

export function readTransit(obstacles,s,plan,out={}){
  const cfg=plan.limits??transitLimits;
  const p=s.position,v=s.velocity;
  const x=plan.point[0]-p[0],y=plan.point[1]-p[1],z=plan.point[2]-p[2];
  const remaining=Math.hypot(x,y,z),speed=Math.hypot(v[0],v[1],v[2]);
  const closing=remaining>1e-8?(v[0]*x+v[1]*y+v[2]*z)/remaining:0;
  // The stopping envelope includes time for the controller to correct
  // transverse drift. Test the velocity vector as well as the planned line.
  const brake=speed*(speed*.5+24)/cfg.brake;
  const horizon=speed>.001?(brake+1)/speed:0;
  // A low, tangential departure may start inside the high-speed margin.
  // Only require the full velocity clearance after taking on speed.
  const velocityMargin=Math.min(6,.35+speed*.1);
  const blocked=blocker(obstacles,p,v[0]*horizon,v[1]*horizon,v[2]*horizon,velocityMargin)||
    blocker(obstacles,p,x,y,z,6);
  // Invert the envelope. The linear term gives a smooth, bounded capture
  // rather than a position snap at the end of the braking arc.
  const limit=blocked?0:Math.min(cfg.speed,Math.sqrt(2*cfg.brake*remaining+24*24)-24);
  const arrived=!blocked&&remaining<=cfg.radius&&speed<=cfg.settle;
  out.remaining=remaining;out.speed=speed;out.closing=closing;out.brake=brake;
  out.limit=limit;out.blocked=blocked;out.arrived=arrived;
  out.phase=blocked?'blocked':arrived?'arrived':limit<speed-.02||remaining<.3?'brake':
    closing>=cfg.speed-.1?'coast':'accelerate';
  out.eta=arrived?0:estimate(remaining,closing,cfg);
  return out;
}

export function createTransitPilot(obstacles,gravity){
  const reading={};
  return (s,plan,out)=>{
    if(s.landed||s.sliding||!vector(plan.point))return false;
    const {remaining,limit,blocked}=readTransit(obstacles,s,plan,reading);
    const ratio=remaining>1e-8?limit/remaining:0;
    // Near the berth the target speed is proportional to brake * range.
    // Scale velocity feedback with it to preserve the original damping.
    const cfg=plan.limits??transitLimits;
    const response=blocked?flightConfig.stepHz:9*cfg.brake/transitLimits.brake;
    gravity(s.position,out);
    for(let i=0;i<3;i++){
      const desired=ratio*(plan.point[i]-s.position[i]);
      out[i]=(desired-s.velocity[i])*response-out[i];
    }
    const thrust=Math.hypot(out[0],out[1],out[2]);
    if(thrust>cfg.accel)for(let j=0;j<3;j++)out[j]*=cfg.accel/thrust;
    return true;
  };
}
