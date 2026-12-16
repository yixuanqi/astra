import {flightConfig,recoveryConfig} from './tuning.mjs';
import {capability} from './catalog.mjs';
import {contactCeiling} from './recovery.mjs';
import {hasRelief,reliefHeight} from './relief.mjs';
import {createCruisePilot} from './cruise.mjs';
import {createTransitPilot} from './transit.mjs';
import {hasRift,riftBlocker,createRiftPilot} from './rift.mjs';

// Positions and speeds are always taken from the physical session. A maneuver
// supplies acceleration for one tick, never a replacement velocity or pose.
export const orbitLimits = Object.freeze({
  minHeight:1, maxHeight:12, height:4, accel:flightConfig.cruiseAccel, contact:recoveryConfig.contact,
  localHeight:13, blendHeight:22,
});
const axisY = [0,1,0];
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const norm = a => Math.sqrt(dot(a,a));
function cross(a,b,out) {
  out[0] = a[1]*b[2]-a[2]*b[1];
  out[1] = a[2]*b[0]-a[0]*b[2];
  out[2] = a[0]*b[1]-a[1]*b[0];
}
function safeHeight(h) {
  return Number.isFinite(h)
    ? Math.min(orbitLimits.maxHeight,Math.max(orbitLimits.minHeight,h)) : orbitLimits.height;
}

// Patched-conic approximation for fixed planet centres. Close to a planet
// the ship and planet share the external field. Drop the differential
// term too, then smoothly restore the full field in an outer shell. This law
// applies equally to unpowered flight, prediction and commanded maneuvers.
export function createGravity(bodies) {
  const sources = bodies.filter(b=>b.mu);
  const planets = sources.filter(b=>capability(b).orbit && b.radius>0);
  const {localHeight,blendHeight} = orbitLimits;
  return function gravity(position,out) {
    let local = null, external = 1;
    for (let i=0;i<planets.length;i++) {
      const b = planets[i];
      const x = b.position[0]-position[0], y = b.position[1]-position[1], z = b.position[2]-position[2];
      const d2 = x*x+y*y+z*z;
      if (d2>=(b.radius+blendHeight)**2) continue;
      const x0 = Math.max(0,(Math.sqrt(d2)-b.radius-localHeight)/(blendHeight-localHeight));
      const weight = x0*x0*(3-2*x0);
      if (weight<external) { local = b; external = weight; }
    }
    let ax=0,ay=0,az=0;
    for (let i=0;i<sources.length;i++) {
      const b = sources[i];
      if (external===0 && b!==local) continue;
      const x = b.position[0]-position[0], y = b.position[1]-position[1], z = b.position[2]-position[2];
      const d2 = Math.max(1e-8,x*x+y*y+z*z);
      // The remote systems fade smoothly outside their local neighbourhood.
      // They contribute exactly zero force to existing B1 routes.
      if(b.system && d2>=600*600)continue;
      const r=Math.sqrt(d2);
      const f=b.system && r>480 ? (600-r)/120 : 1;
      const k = b.mu * (b===local ? 1 : external) * (f*f*(3-2*f)) / (d2*r);
      ax+=x*k; ay+=y*k; az+=z*k;
    }
    out[0]=ax; out[1]=ay; out[2]=az;
    return out;
  };
}

function target(index,plan) {
  if (!plan) return null;
  const b = index.get(plan.id);
  if (!b || !capability(b).orbit || !(b.mu>0) || !(b.radius>0)) return null;
  return b;
}

function siteTransfer(s,plan,b){
  if(!s.landed || s.landed!==b.id || plan.kind!=='land' || !plan.site || !plan.from)return false;
  // Only the explicitly requested departure may ignite from rest. A
  // touchdown (including an interrupted trip) must never cause a relaunch.
  return s.position.every((x,i)=>Math.abs(x-plan.from[i])<1e-7);
}

// Use the current orbit plane, orienting the direction of motion relative to
// the planet's spin. A radial arrival lacks a plane, so use the local east.
function localFrame(s,b,plan,out) {
  const n = out.up ??= [0,0,0], t = out.tangent ??= [0,0,0];
  const v = s.velocity;
  for (let j=0;j<3;j++) n[j] = s.position[j]-b.position[j];
  const r = Math.max(1e-9,norm(n));
  for (let j=0;j<3;j++) n[j] /= r;
  const vr = dot(v,n);
  const tx = v[0]-vr*n[0], ty = v[1]-vr*n[1], tz = v[2]-vr*n[2];
  const vt = Math.sqrt(tx*tx + ty*ty + tz*tz);
  const direction = plan.direction === -1 ? -1 : 1;
  cross(b.axis ?? axisY,n,t);
  if (norm(t)<1e-7) {
    // Pick a well-conditioned direction even when arriving over a pole.
    t[0] = 0; t[1] = -n[2]; t[2] = n[1];
  }
  const reference = norm(t);
  const along = (tx*t[0]+ty*t[1]+tz*t[2])/reference;
  if (Math.abs(along)>.004) {
    // Fade toward local east as lateral speed vanishes. A discrete switch
    // makes the camera roll abruptly during the last moments of descent.
    const f = Math.min(1,(Math.abs(along)-.004)/.276);
    const weight = f*f*(3-2*f);
    const a = (1-weight)/reference, k = weight*Math.sign(along)/vt;
    t[0] = a*t[0]+k*tx; t[1] = a*t[1]+k*ty; t[2] = a*t[2]+k*tz;
  }
  const gain = direction/Math.max(1e-9,norm(t));
  for (let j=0;j<3;j++) t[j] *= gain;

  // Orbital elements and insertion targets always use the reference
  // radius. The landing controller and low-flight display use the ground
  // below the ship, never a maximum-height sphere.
  out.siteRange=null;
  if(plan.kind==='land' && plan.site?.length===3 && hasRelief(b) && Math.abs(norm(plan.site)-1)<1e-7){
    const goal=plan.site,cos=dot(n,goal),axis=out.course??=[0,0,0];
    for(let j=0;j<3;j++)axis[j]=goal[j]-cos*n[j];
    const sin=norm(axis);
    out.siteRange=b.radius*Math.atan2(sin,cos);
    // At the antipode either departure direction traces a great circle.
    for(let j=0;j<3;j++)axis[j]=sin>1e-8?axis[j]/sin:t[j];
  }
  out.datum = r-b.radius;
  out.elevation = hasRelief(b) ? reliefHeight(b.id,n) : 0;
  out.clearance = out.datum-out.elevation;
  out.altitude = plan.kind==='land' || s.landed===b.id ? out.clearance : out.datum;
  out.nearSurface = out.clearance<=1;
  out.radial = vr;
  out.tangential = vt;
  out.direction = direction;
  out.height = safeHeight(plan.height);
  return r;
}

// Called from commandAtTick. Derive the attitude from the current physical
// pose on every step, including when several ticks share one display frame.
// Keep a user-selected aim intact and reuse the two generated vectors.
export function createTracking(bodies) {
  const index = new Map(bodies.map(b=>[b.id,b]));
  const frame = {}, aim = [0,0,0];
  return function track(s,command) {
    const plan = command.maneuver;
    const b = target(index,plan);
    if (!b || (command.mode!=='guided' && command.mode!=='explore') ||
        command.yaw || command.pitch || (command.aim && command.aim!==aim) ||
        (command.up && command.up!==frame.up)) return command;
    localFrame(s,b,plan,frame);
    const {up,tangent,altitude,height} = frame;
    const horizon = Math.acos(b.radius/(b.radius+Math.max(0,altitude)));
    if(plan.kind==='flyby'){
      // Hold the limb on screen through the turn. Tracking only rotates the
      // camera frame, leaving the coast and its velocity completely alone.
      const pitch=Math.min(1.48,horizon+.06);
      for(let j=0;j<3;j++)aim[j]=tangent[j]*Math.cos(pitch)-up[j]*Math.sin(pitch);
      command.aim=aim;command.up=up;
      return command;
    }
    const rise = plan.kind==='launch' ? Math.max(0,Math.min(1,altitude/height)) : 1;
    const pitch = plan.kind==='land' ? Math.min(1.4,horizon+.14) :
      Math.max(.15,Math.min(1.34,horizon-.04))*rise;
    const c = Math.cos(pitch), d = Math.sin(pitch);
    let course=tangent;
    if(frame.siteRange!==null && frame.datum<10){
      if(frame.siteRange>.01)course=frame.course;
      else {
        // Directly above a selected site the bearing becomes undefined.
        // Hold the ship's current horizontal heading instead of abruptly
        // turning towards local east during the landing camera blend.
        const radial=dot(s.forward,up),level=Math.sqrt(Math.max(0,1-radial*radial));
        if(level>.1){
          course=frame.course;
          for(let j=0;j<3;j++)course[j]=(s.forward[j]-radial*up[j])/level;
        }
      }
    }
    for (let j=0;j<3;j++) aim[j] = course[j]*c - up[j]*d;
    command.aim = aim;
    command.up = up;
    return command;
  };
}

function measure(s,b,plan,out) {
  const r = localFrame(s,b,plan,out);
  const v = s.velocity, t = out.tangent, vt = out.tangential, vr = out.radial;
  // Instantaneous two-body conic, expressed as heights above the surface.
  // The radial and transverse components of the eccentricity vector avoid
  // subtracting two almost equal energies on a circular orbit.
  const p = r*r*vt*vt/b.mu;
  const e = Math.hypot(p/r-1,r*vt*vr/b.mu);
  const energy = .5*dot(v,v)-b.mu/r;
  const bound = energy < -1e-12;
  const peri = p/(1+e);
  out.periapsis = peri-b.radius;
  out.apoapsis = bound ? -b.mu/energy - peri - b.radius : Infinity;
  out.eccentricity = e;
  out.circular = Math.sqrt(b.mu/r);
  out.targetSpeed = Math.sqrt(b.mu/(b.radius+out.height));
  const collision = peri <= contactCeiling(b) && (bound || vr<0);
  out.type = s.landed===b.id ? 'landed' : collision ? 'impact' : bound ? 'orbit' : 'flyby';
  // Bound the entire osculating orbit. A point-in-time speed tolerance alone
  // would flicker as an unpowered near-circle passes each apsis.
  out.stable = plan.kind!=='land' && out.type==='orbit' && e<.003 && dot(v,t)>0 &&
    Math.max(Math.abs(out.periapsis-out.height),Math.abs(out.apoapsis-out.height))<.05;
  out.brakingDistance = Math.min(0,vr)**2 / (2*Math.max(.01,orbitLimits.accel-b.mu/(r*r)));
  return r;
}

// Radial and tangential feedback expressed in the moving local frame. Remove
// gravity from the requested *net* acceleration, then saturate the actuator.
// When a pilot cuts power, all gravitational perturbations remain in flight.
function solve(bodies,gravity,s,b,plan,out) {
  const r = measure(s,b,plan,out);
  const n = out.up, t = out.tangent, v = s.velocity;
  const thrust = out.vector ??= [0,0,0];
  const landing = plan.kind==='land';
  // Traverse at a radius above all possible relief. Use the actual
  // terrain for the final descent. The normal landing path is unchanged.
  const traverse=out.siteRange>.024;
  const gap = traverse ? out.datum-1.16 : landing ? out.clearance : out.datum-out.height;
  const distance = Math.abs(gap);
  const approach = Math.min(.75*flightConfig.cruiseSpeed,Math.sqrt(orbitLimits.accel*distance),2*distance);
  // Bleed angular momentum before sinking quickly. Close to the surface
  // leave enough time to interrupt the descent and maintain a soft contact.
  const descent = (.70*distance+.055)/(1+4*out.tangential**2);
  const requestedRadial = -Math.sign(gap)*(traverse ? Math.min(approach,.86*distance) :
    landing ? Math.min(approach,descent) : approach);
  // Clear a ridge before building lateral speed on a low-orbit launch.
  const launch = plan.kind==='launch' && out.elevation>0
    ? Math.min(1,Math.max(0,(out.clearance-orbitLimits.contact)/.3)) : 1;
  const steer=out.siteRange!==null;
  const lateralGate=Math.min(1,Math.max(0,(8-out.datum)/3),
    traverse ? Math.max(0,(out.datum-.55)/.48) : 1);
  const requestedTangent = steer ? lateralGate*Math.min(3.75,out.siteRange*1.36) :
    landing ? 0 : out.targetSpeed*launch;
  const course=steer?out.course:t;
  const radial = 7*(requestedRadial-out.radial) - out.tangential**2/r;
  for (let j=0;j<3;j++) {
    const lateral = v[j]-out.radial*n[j];
    thrust[j] = radial*n[j] + 5*(requestedTangent*course[j]-lateral) + out.radial*lateral/r;
  }
  out.blocked = null;
  let nearest=Infinity;
  for (const other of bodies) {
    if (other===b || !(other.radius>0)) continue;
    const x=other.position[0]-s.position[0], y=other.position[1]-s.position[1], z=other.position[2]-s.position[2];
    const d2 = x*x+y*y+z*z;
    const along = Math.sign(gap)*(-x*n[0]-y*n[1]-z*n[2]);
    if (along<=0 || along>distance || along>=nearest) continue;
    if (d2-along*along < (contactCeiling(other)+1)**2) {
      nearest = along;
      out.blocked = other.id;
    }
  }
  if(hasRift(bodies)&&distance>0){
    const h=-Math.sign(gap)*distance;
    const rock=riftBlocker(s.position,h*n[0],h*n[1],h*n[2],1);
    if(rock&&rock.t*distance<nearest)out.blocked='rift';
  }
  // An obstructed direct approach brakes to a hold. The user picks the detour.
  if (out.blocked) for (let j=0;j<3;j++) thrust[j] = -6*v[j];
  const g = gravity(s.position,out.gravity ??= [0,0,0]);
  for (let j=0;j<3;j++) thrust[j] -= g[j];
  const limit = orbitLimits.accel;
  const size = norm(thrust);
  if (size>limit) for (let j=0;j<3;j++) thrust[j] *= limit/size;
  out.power = Math.min(1,size/limit);
}

function allowed(s,plan,b) {
  if (s.landed) return (plan.kind==='launch' && s.landed===plan.id) || siteTransfer(s,plan,b);
  return plan.kind==='orbit' || (capability(b).surface && (plan.kind==='land' || plan.kind==='launch'));
}

export function createPilot(bodies) {
  const index = new Map(bodies.map(b=>[b.id,b]));
  const gravity = createGravity(bodies);
  const cruise=createCruisePilot(bodies,gravity);
  const transit=createTransitPilot(bodies,gravity);
  const rift=hasRift(bodies)?createRiftPilot(bodies,gravity):null;
  const scratch = {};
  return function pilot(s,command,out) {
    out[0] = out[1] = out[2] = 0;
    if (command.brake || command.slow || command.throttle || command.cruise || command.strafe || command.lift)
      return false;
    const plan = command.maneuver;
    if (!plan || (command.mode!=='explore' && !(command.mode==='guided' && command.burn))) return false;
    if(plan.kind==='rift')return rift?rift(s,plan,out):false;
    if(plan.kind==='cruise')return cruise(s,plan,out);
    if(plan.kind==='transit')return transit(s,plan,out);
    const b = target(index,plan);
    if (!b || !allowed(s,plan,b)) return false;
    scratch.vector = out;
    solve(bodies,gravity,s,b,plan,scratch);
    return true;
  };
}

export function createOrbitComputer(bodies) {
  const index = new Map(bodies.map(b=>[b.id,b]));
  const gravity = createGravity(bodies);
  const scratch = {};
  function read(s,plan,out={}) {
    const b = target(index,plan);
    if (!b) return null;
    if(plan.kind==='flyby') {
      measure(s,b,plan,out);
      const phase=s.flybyPhase;
      out.stable=false;
      out.blocked=null;
      out.warning='';
      out.phase=phase==='coast'?'无动力掠行':phase==='done'?'已离场':
        phase==='cancelled'?'已中止':s.piloting?'调整入射':'准备掠行';
      out.advice=phase==='coast'?'推力已切断，滑行测量中':phase==='done'?'已记录偏转曲线，可自由驾驶':
        phase==='cancelled'?'请重新选择航线':'按住点火调节速度，松开可暂停修正';
      out.vector??=[0,0,0];
      for(let j=0;j<3;j++)out.vector[j]=s.engine?.[j]??0;
      out.power=Math.min(1,norm(out.vector)/orbitLimits.accel);
      return out;
    }
    solve(bodies,gravity,s,b,plan,out);
    out.transferring=siteTransfer(s,plan,b);
    const land = plan.kind==='land';
    const gap = land ? out.clearance : out.datum-out.height;
    const atRisk = out.radial<0 && (!land || norm(s.velocity)>=flightConfig.touchdownSpeed) &&
      out.brakingDistance > out.clearance-(capability(b).surface ? orbitLimits.contact : 0);
    out.warning = '';
    if (out.blocked) out.warning = (out.blocked==='rift'?'断弦裂隙':index.get(out.blocked).name)+' 遮挡航路，请绕行';
    else if (atRisk) out.warning = '制动余量不足，请立即向外加速';
    if (!allowed(s,plan,b)) {
      out.phase = s.landed ? '已着陆':'不可降落';
      out.advice = s.landed ? '选择当地起飞，再转入航线':'气态行星只可环绕';
      out.vector.fill(0);
      out.power = 0;
    } else if (out.blocked) {
      out.phase = '避障制动';
      out.advice = '接管飞行，绕开遮挡天体';
    } else if (out.siteRange>.024 && out.datum<8) {
      out.phase = out.datum<.9?'越障爬升':'转向落点';
      out.advice = '沿地表转移，抵达后缓降';
    } else if (land && out.nearSurface) {
      out.phase = '末段缓降';
      out.advice = '着地总速保持在 0.5 u/s 以下';
    } else if (land && out.tangential>.25 && out.altitude<12) {
      out.phase = '离轨制动';
      out.advice = '减小横速，转入下降';
    } else if (land) {
      out.phase = '下降';
      out.advice = '逐渐减小下沉速度';
    } else if (out.stable) {
      out.phase = '稳定环绕';
      out.advice = '可以松手，沿轨道滑行';
    } else if (gap<-.25 || s.landed) {
      out.phase = plan.kind==='launch' ? '起飞爬升':'抬升';
      out.advice = '沿当地竖直向外加速';
    } else if (gap>.25 && out.radial<-.1 && out.brakingDistance>.27*gap) {
      out.phase = '接近制动';
      out.advice = '向外制动，减小接近速度';
    } else if (gap>.25) {
      out.phase = '接近';
      out.advice = '靠近目标高度，预留制动距离';
    } else {
      out.phase = '调整圆轨道';
      out.advice = '消除径向速度，将横速调至目标圆速';
    }
    return out;
  }

  function preview(s,plan,buffer) {
    const b = target(index,plan);
    const count = Math.floor(buffer.length/3);
    if (!b || count<3) return 0;
    if(plan.kind==='flyby'){
      const points=plan.trace;
      if(!points?.length)return 0;
      const n=Math.min(points.length,count);
      for(let i=0;i<n;i++){
        const p=points[Math.round(i*(points.length-1)/(n-1))];
        for(let j=0;j<3;j++)buffer[3*i+j]=p[j];
      }
      return n;
    }
    localFrame(s,b,plan,scratch);
    const r = b.radius + scratch.height;
    for (let i=0;i<count;i++) {
      const a = 2*Math.PI*i/(count-1);
      const c = Math.cos(a), d = Math.sin(a);
      for (let j=0;j<3;j++) buffer[3*i+j] = b.position[j]+r*(c*scratch.up[j]+d*scratch.tangent[j]);
    }
    return count;
  }
  return {read,preview};
}
