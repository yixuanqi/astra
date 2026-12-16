import {galaxy as bodies} from './catalog.mjs';
import {flightConfig} from './tuning.mjs';
import {contactCeiling} from './recovery.mjs';
import {hasRift,riftBlocker} from './rift-hull.mjs';

const {stepHz,cruiseAccel,cruiseSpeed}=flightConfig;
export const longLeg=120;
const approachAccel=6.8; // Leave spare thrust for lateral correction and gravity.
const arrivalRadius=.045,arrivalSpeed=.002;
const magnitude=v=>Math.hypot(v[0],v[1],v[2]);
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const vector=v=>Array.isArray(v)&&v.length===3&&Number.isFinite(magnitude(v))&&v.every(Number.isFinite);

// A solid destination is approached from the side of departure. Leave
// attitude, scan, orbit insertion and landing in the pilot's hands.
function berth(origin,target) {
  if(!target.radius)return [...target.position];
  const r=distance(origin,target.position);
  if(!r)return null;
  const offset=target.radius+14;
  return target.position.map((x,i)=>x+offset*(origin[i]-x)/r);
}
export function cruisePlan(state,target){
  if(state.landed||state.sliding||state.recoveryFailed||!vector(target?.position)||!target.id)return null;
  const point=berth(state.position,target);
  if(!point)return null;
  return {kind:'cruise',id:target.id,target,point,epoch:state.inputEpoch,range:distance(state.position,point)};
}

// Protect both the requested leg and the ship's *actual* velocity vector.
// Outbound motion from inside a margin must still be allowed to escape.
export function blocker(obstacles,p,x,y,z,margin=1.2){
  const d2=x*x+y*y+z*z;
  if(d2<1e-15)return '';
  let first=Infinity,id='';
  for(const body of obstacles){
    if(!(body.radius>0))continue;
    const a=body.position[0]-p[0],b=body.position[1]-p[1],c=body.position[2]-p[2];
    const along=(x*a+y*b+z*c)/d2;
    if(along<=0||along>=first)continue;
    const t=Math.min(1,along),r=contactCeiling(body)+margin;
    if((a-t*x)**2+(b-t*y)**2+(c-t*z)**2<=r*r){
      first=along;id=body.id;
    }
  }
  if(hasRift(obstacles)){
    const rock=riftBlocker(p,x,y,z,margin);
    if(rock&&rock.t<first)return 'rift';
  }
  return id;
}
export function readCruise(obstacles,s,plan,out={}){
  const p=s.position,v=s.velocity;
  const x=plan.point[0]-p[0],y=plan.point[1]-p[1],z=plan.point[2]-p[2];
  const remaining=Math.hypot(x,y,z),speed=magnitude(v);
  const closing=remaining>1e-8?(x*v[0]+y*v[1]+z*v[2])/remaining:0;
  const brake=speed*speed/(2*approachAccel);
  const horizon=speed>.001?(brake+1)/speed:0;
  const blocked=blocker(obstacles,p,v[0]*horizon,v[1]*horizon,v[2]*horizon)||
    blocker(obstacles,p,x,y,z);
  const limit=blocked?0:Math.min(cruiseSpeed,Math.sqrt(2*approachAccel*remaining),remaining*2);
  const arrived=!blocked&&remaining<=arrivalRadius&&speed<=arrivalSpeed;
  out.remaining=remaining;out.speed=speed;out.closing=closing;out.brake=brake;
  out.blocked=blocked;out.limit=limit;out.arrived=arrived;
  out.phase=blocked?'blocked':arrived?'arrived':limit<speed-.04||remaining<.15?'brake':
    closing>=cruiseSpeed-.1?'coast':'accelerate';
  return out;
}

// Called by both the live integrator and the independent collision forecast.
// No leg data is mutated here. Only the physical command stream records it.
export function createCruisePilot(obstacles,gravity){
  const readout={};
  return (s,plan,out)=>{
    if(s.landed||s.sliding||!vector(plan.point))return false;
    const {limit,remaining,blocked}=readCruise(obstacles,s,plan,readout);
    const scale=remaining>1e-8?limit/remaining:0;
    gravity(s.position,out);
    for(let i=0;i<3;i++){
      const desired=scale*(plan.point[i]-s.position[i]);
      out[i]=(desired-s.velocity[i])*(blocked?stepHz:5)-out[i];
    }
    const thrust=magnitude(out);
    if(thrust>cruiseAccel)for(let i=0;i<3;i++)out[i]*=cruiseAccel/thrust;
    return true;
  };
}

// In the archive trust neither the displayed distance nor elapsed time.
// Rebuild the selected approach point from the original position and a
// known target. Saved speed and tick bounds must agree with the controls.
export function cruiseMeasurement(r,stops=[]){
  if(!r||r.id!=='space'||!vector(r.start)||!vector(r.normal))return null;
  const {tick,fromTick,start,normal,target,peakSpeed,finishSpeed,burnTicks}=r;
  if(![tick,fromTick,burnTicks].every(t=>Number.isSafeInteger(t)&&t>=0)||
     tick<=fromTick||burnTicks<stepHz||burnTicks>tick-fromTick||
     !Number.isFinite(peakSpeed)||peakSpeed>cruiseSpeed+.000001||
     !Number.isFinite(finishSpeed)||finishSpeed<0||finishSpeed>arrivalSpeed||peakSpeed<finishSpeed)return null;
  const body=bodies.find(b=>b.id===target)??stops.find(s=>s.id===target);
  if(!body)return null;
  const point=berth(start,body);
  if(!point||distance(point,normal)>arrivalRadius)return null;
  const length=distance(start,normal),time=(tick-fromTick)/stepHz;
  if(!(length>=longLeg&&length<=peakSpeed*time+.000001))return null;
  for(const b of bodies)if(b.radius&&
    (distance(start,b.position)<b.radius||distance(normal,b.position)<b.radius))return null;
  return {tech:'N3',id:'space',tick,fromTick,target,burnTicks,peakSpeed,finishSpeed,
    start:[...start],normal:[...normal],time,distance:length};
}

export function cruiseRecorder(plan){
  let start=null,fromTick,peakSpeed=0,burnTicks=0,finished=false;
  return {
    // Observe the last *completed* fixed step. Drift before first ignition
    // and rescue jumps can never inflate the credited distance.
    step(s,powered){
      if(finished)return null;
      if(s.inputEpoch!==plan.epoch||s.landed||s.sliding||s.recoveryFailed){
        finished=true;return null;
      }
      if(!start){
        if(!powered)return null;
        start=[...s.position];fromTick=s.tick;
        // Coasting before first ignition can change the near side of a planet.
        plan.point=berth(start,plan.target);
        if(!plan.point){finished=true;return null;}
        plan.range=distance(start,plan.point);
      }
      const speed=magnitude(s.velocity);
      peakSpeed=Math.max(peakSpeed,speed);
      if(s.tick===fromTick||!s.piloting)return null;
      burnTicks++;
      if(distance(s.position,plan.point)>arrivalRadius||speed>arrivalSpeed)return null;
      finished=true;
      return {id:'space',tick:s.tick,fromTick,start,normal:[...s.position],target:plan.id,
        burnTicks,peakSpeed,finishSpeed:speed};
    },
    get finished(){return finished;},
  };
}
