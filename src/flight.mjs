// Right-handed body axes, forward = local -Z. Camera inputs never enter the
// integrator. Reuse vectors in the tick loop, detach them at the API boundary.
import {flightConfig,recoveryConfig,mediumConfig} from './tuning.mjs';
import {hasRift,nearRift,riftClearance,riftSkin} from './rift-hull.mjs';
import {capability} from './catalog.mjs';
import {createEnvironment,applyMedium,createCrossings,trackCrossings} from './environment.mjs';
import {createFlybySystem,failFlyby,flybyFailureText} from './flyby.mjs';
import {createGravity,createPilot} from './orbit.mjs';
import {transitLimits} from './transit.mjs';
import {contactRadius,contactCeiling,elevationAt,firstContact,classifyContact,createRescue,slide} from './recovery.mjs';
import {hasRelief,reliefNormal} from './relief.mjs';

const neutral = Object.freeze({});
const idle = () => neutral;
const input = value => Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
const lengthSq = v => v[0]*v[0] + v[1]*v[1] + v[2]*v[2];
const dot = (a,b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];

function copy(source, dest = []) {
  for (let i = 0; i < source.length; ++i) dest[i] = source[i];
  return dest;
}

function normalize(q) {
  const length = Math.hypot(q[0], q[1], q[2], q[3]);
  if (!(length > 0) || !Number.isFinite(length)) throw new RangeError('Invalid orientation');
  for (let i = 0; i < 4; ++i) q[i] /= length;
}

function heading(q, forward) {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  forward[0] = -2*(x*z + w*y);
  forward[1] = 2*(w*x - y*z);
  forward[2] = 2*(x*x + y*y) - 1;
}

function frame(ship) {
  const q = ship.quaternion, right = ship.right, up = ship.up;
  const x = q[0], y = q[1], z = q[2], w = q[3];
  right[0] = 1-2*(y*y+z*z);
  right[1] = 2*(x*y+w*z);
  right[2] = 2*(x*z-w*y);
  up[0] = 2*(x*y-w*z);
  up[1] = 1-2*(x*x+z*z);
  up[2] = 2*(y*z+w*x);
  heading(q,ship.forward);
}

function steer(ship, command, rate, response, dt, tuning) {
  const omega = ship.angularVelocity;
  let pitch = input(command.pitch)*rate, yaw = -input(command.yaw)*rate, roll = -input(command.roll)*rate;
  if (command.aim && !pitch && !yaw) {
    // Steer the shortest arc in body coordinates, with a deterministic choice
    // for a target exactly astern. The angular error is independent of roll.
    const right = dot(command.aim,ship.right), up = dot(command.aim,ship.up);
    const axis = Math.hypot(right,up), ahead = dot(command.aim,ship.forward);
    const speed = Math.min(rate, tuning.aimResponse * Math.atan2(axis,ahead));
    if (axis > 1e-9) {
      pitch = speed * up / axis;
      yaw = -speed * right / axis;
    } else if (ahead < 0) yaw = -rate;
  }
  if (command.up && !roll) {
    const right = dot(command.up,ship.right), top = dot(command.up,ship.up);
    if (right*right + top*top > .0025)
      roll = rate * input(tuning.levelResponse * Math.atan2(-right,top) / rate);
  }
  omega[0] += (pitch - omega[0]) * response;
  omega[1] += (yaw - omega[1]) * response;
  omega[2] += (roll - omega[2]) * response;
  const x = omega[0], y = omega[1], z = omega[2];
  const speed = Math.sqrt(lengthSq(omega));
  if (speed < 1e-8) {
    omega[0] = omega[1] = omega[2] = 0;
    return;
  }
  // Multiply by one body-space axis-angle increment. Local -Y turns right.
  const a = speed * dt / 2;
  const s = Math.sin(a) / speed, c = Math.cos(a);
  const q = ship.quaternion;
  const i = q[0], j = q[1], k = q[2], w = q[3];
  q[0] = c*i + s*(w*x + j*z - k*y);
  q[1] = c*j + s*(w*y + k*x - i*z);
  q[2] = c*k + s*(w*z + i*y - j*x);
  q[3] = c*w - s*(i*x + j*y + k*z);
  normalize(q);
  frame(ship);
}

function focus(p, f, bodies, halfAngle,rift) {
  let bestId = null, bestScore = -Infinity;
  for (let i = 0; i < bodies.length; ++i) {
    const b = bodies[i];
    if (!b.id || !(b.scanRange > 0)) continue;
    const x = b.position[0] - p[0], y = b.position[1] - p[1], z = b.position[2] - p[2];
    const d2 = x*x + y*y + z*z;
    if (d2 > b.scanRange*b.scanRange) continue;
    const distance = Math.sqrt(d2);
    const radius = b.visualRadius ?? b.radius ?? 0;
    const angularSize = Math.asin(Math.min(1, radius / Math.max(distance, 1e-9)));
    const score = distance ? (x*f[0] + y*f[1] + z*f[2]) / distance : 1;
    if (score <= bestScore || score < Math.cos(halfAngle + angularSize)) continue;
    if (firstContact(p,b.position,bodies,b,null,false,null,rift)) continue;
    bestId = b.id;
    bestScore = score;
  }
  return bestId;
}

function scale(v, factor) {
  v[0] *= factor;
  v[1] *= factor;
  v[2] *= factor;
}

export function createFlightSession(options = {}) {
  // A bare session retains the original instantaneous, unbounded controls
  // for numerical experiments. The playable session passes flightConfig.
  const {
    stepHz = flightConfig.stepHz, thrustAccel = 5, maxSpeed = Infinity,
    turnRate = 1.35, scanSeconds = flightConfig.scanSeconds,
    scanHalfAngle = flightConfig.scanHalfAngle, assist = false,
    turnResponse = flightConfig.turnResponse, throttleResponse = flightConfig.throttleResponse,
    brakeAccel = flightConfig.brakeAccel, cruiseAccel = flightConfig.cruiseAccel,
    cruiseSpeed = maxSpeed, cruiseResponse = flightConfig.cruiseResponse,
  } = options;
  if (!(Number.isInteger(stepHz) && stepHz > 0)) throw new RangeError('Invalid stepHz');
  if (!(maxSpeed > 0 && cruiseSpeed >= maxSpeed)) throw new RangeError('Invalid speed limit');
  const dt = 1 / stepHz, halfStep = dt / 2;
  const turnGain = -Math.expm1(-turnResponse * dt);
  const throttleGain = -Math.expm1(-throttleResponse * dt);
  const cruiseGain = -Math.expm1(-cruiseResponse * dt);
  const peakDecay = dt/mediumConfig.peakSeconds;
  const scanTicks = Math.max(1, Math.ceil(scanSeconds * stepHz));
  const bodies = (options.bodies ?? []).map(b => {
    const local={...b,position:[...b.position]};
    // Custom scenes can omit IDs. A supported ship still needs a stable
    // key for its exact surface and for the single-step launch exception.
    if(b.id==null && capability(b).surface)
      local.id='@'+[b.kind,b.radius,...b.position,b.mu].join(',');
    return local;
  });
  const rift=options.rift!==false&&hasRift(bodies);
  const tuning = {...flightConfig, ...options};
  const pilot = createPilot(bodies), byId = new Map(bodies.filter(b=>b.id!=null).map(b=>[b.id,b]));
  const gravity = createGravity(bodies), acceleration = [0,0,0];
  const medium = createEnvironment(bodies), forces = {};
  const solids=bodies.filter(b=>b.radius>0), radii=solids.map(contactCeiling);
  // Remote gravity vanishes at 600 u. Cache the bodies that can reach a
  // 256 u box around the current pose. Flight, previews and recovery probes
  // share this cache, checking both halves of each integration step.
  const remote=bodies.filter(b=>b.generated||b.satellite);
  const center=[Infinity,Infinity,Infinity];
  const outside=(p,q,r)=>Math.abs(p[0]-q[0])>r||Math.abs(p[1]-q[1])>r||Math.abs(p[2]-q[2])>r;
  const core=bodies.filter(b=>!b.generated&&!b.satellite);
  const fields=list=>{
    const local=list.filter(b=>b.radius>0);
    return {gravity:createGravity(list),medium:createEnvironment(list),solids:local,radii:local.map(contactCeiling)};
  };
  const inner=remote.length?fields(core):null;
  let region={gravity,medium,solids,radii};
  function selectRegion(p){
    copy(p,center);
    const near=remote.filter(b=>!outside(p,b.position,856));
    region=near.length?fields(core.concat(near)):inner;
  }
  const spawn = {
    position: [...(options.position ?? [0, 0, 0])],
    velocity: [...(options.velocity ?? [0, 0, 0])],
    quaternion: [...(options.quaternion ?? [0, 0, 0, 1])],
  };
  normalize(spawn.quaternion);
  if (![...spawn.position,...spawn.velocity].every(Number.isFinite)) throw new RangeError('Invalid spawn');
  if(rift&&nearRift(spawn.position,1)&&riftClearance(spawn.position)<riftSkin-1e-8)
    throw new RangeError('Spawn inside contact layer: rift');
  for (const b of bodies) {
    if (!(b.radius>0)) continue;
    const offset=spawn.position.map((x,i)=>x-b.position[i]);
    const d=Math.hypot(...offset), r=contactRadius(b)+elevationAt(b,spawn.position);
    if (d<r-1e-7) throw new RangeError('Spawn inside contact layer: '+(b.id??b.position));
    if (d<r) for(let j=0;j<3;j++) spawn.position[j]=b.position[j]+offset[j]*r/d;
  }

  function release(s) {
    frame(s);
    s.angularVelocity.fill(0);
    s.throttle = s.cruise = 0;
    s.braking = s.slowing = s.piloting = false;
    s.transit = s.transitRelease = false;
    s.drive = transitLimits;
    s.strafe = s.lift = 0;
    s.approachId = s.landed = s.sliding = s.departure = null;
    s.engine.fill(0);
    s.focusId = focus(s.position, s.forward, bodies, scanHalfAngle,rift);
    s.scanTicks = 0;
  }

  const rescue=createRescue(bodies,stepHz,move,spawn,options.layoutId ?? 'b1-01',cruiseSpeed,rift);
  function resetPose(s) {
    copy(spawn.position,s.position);
    copy(spawn.velocity,s.velocity);
    copy(spawn.quaternion,s.quaternion);
    s.held=s.oldPlan=s.settleTicks=0;
    s.peaks={pressure:0,ring:0};
    s.fields=createCrossings(medium.sample(s.position,0,forces));
    s.history=rescue.history();
    release(s);
    rescue.load(s,options.anchors);
  }

  const flyby=stepHz===flightConfig.stepHz?createFlybySystem(byId,move,gravity):null;
  const enabled=()=>!!flyby && (typeof options.flybyEnabled==='function' ?
    options.flybyEnabled() : options.flybyEnabled===true);
  const records = structuredClone(options.records ?? []);
  const state = {
    tick: 0, recoveries: 0, records, contact:null,
    eventSeq:0, inputEpoch:0, safeRevision:0, recoveryFailed:false, recoverySource:null, rejections:[],
    warning:null, riskTick:-Infinity, riskMask:-1, clearAt:null,
    position: [0, 0, 0], velocity: [0, 0, 0], forward: [0, 0, -1],
    right: [1,0,0], up: [0,1,0], engine: [0,0,0],
    angularVelocity: [0, 0, 0], quaternion: [0, 0, 0, 1],
    discoveries: new Set([...(options.discoveries ?? []), ...records.map(r => r.id)]),
  };
  let residual = 0, paused = false;

  // Split local drag on either side of velocity Verlet. Vacuum remains
  // lossless, and narrow beams use the actual simulation time at each end.
  function kick(s,begin) {
    const p = s.position, v = s.velocity;
    if(remote.length&&outside(p,center,256))selectRegion(p);
    region.medium.sample(p,(begin ? s.tick-1 : s.tick)*dt,forces,v,!s.fields);
    // Hold brief crossings for the HUD and sound only. Ballistic forecasts
    // use scratch states without sensors and cannot affect the current ship.
    if (begin && s.peaks) {
      s.peaks.pressure=Math.max(forces.pressure,s.peaks.pressure-peakDecay);
      s.peaks.ring=Math.max(forces.ring,s.peaks.ring-peakDecay);
    }
    if (begin && forces.drag) applyMedium(v,forces,halfStep);
    region.gravity(p,acceleration);
    acceleration[0]+=forces.ax;
    acceleration[1]+=forces.ay;
    acceleration[2]+=forces.az;
    for (let j=0;j<3;j++) v[j] += acceleration[j] * halfStep;

    // Disengaging a high-speed leg sheds its excess speed over a finite
    // distance. The ship can still turn, brake and redirect during release.
    const cap=s.transit?s.drive.speed:s.transitRelease?
      Math.max(cruiseSpeed,Math.sqrt(lengthSq(v))-transitLimits.release*halfStep):cruiseSpeed;
    let limitSq = cap * cap;
    if (s.braking || s.slowing) {
      // Vector braking can cancel a lateral drift and hold against weak gravity.
      // Limit the impulse by remaining speed to prevent reverse oscillation.
      const speed = Math.sqrt(lengthSq(v));
      // Keep enough authority to hold position against gravity at low speed.
      const decel = s.braking ? brakeAccel : Math.min(tuning.slowAccel,
        tuning.fineBrakeAccel + speed*tuning.slowResponse + Math.sqrt(lengthSq(acceleration)));
      const k = speed ? -Math.min(decel/speed,1/halfStep) : 0;
      for (let j=0;j<3;j++) s.engine[j] = v[j]*k;
      if (speed <= decel * halfStep) v.fill(0);
      else scale(v, 1 + k * halfStep);
    } else if (lengthSq(s.engine)) {
      if (!s.cruise && !s.piloting) limitSq = Math.min(limitSq, Math.max(maxSpeed * maxSpeed, lengthSq(v)));
      for (let j=0;j<3;j++) v[j] += s.engine[j] * halfStep;
    }
    const speedSq = lengthSq(v);
    if (speedSq > limitSq) scale(v, Math.sqrt(limitSq / speedSq));
    if (!begin && forces.drag) applyMedium(v,forces,halfStep);
  }

  const next = [0, 0, 0], intersection = {};
  function move(s, leaving) {
    kick(s,true);
    for (let j = 0; j < 3; j++) next[j] = s.position[j] + s.velocity[j] * dt;
    // Even a custom initial velocity crossing the cache boundary must be
    // tested along its entire segment, including the far endpoint.
    const longStep=remote.length&&outside(next,s.position,256);
    const hit=firstContact(s.position,next,longStep?solids:region.solids,leaving,
      intersection,true,longStep?radii:region.radii,rift);
    if (hit) {
      for (let j=0;j<3;j++) s.position[j] += (next[j]-s.position[j])*intersection.fraction;
      return hit;
    }
    copy(next, s.position);
    kick(s,false);
    return null;
  }

  // The nose can be well off centre while the velocity still intersects a
  // planet. Check both rays and cap inward acceleration in the local frame.
  function approach(s, previous, thrust) {
    const v = s.velocity, speedSq = lengthSq(v), engine = s.engine;
    for (let i=0;i<bodies.length;i++) {
      const b = bodies[i];
      if (!capability(b).orbit) continue;
      const x = b.position[0]-s.position[0], y = b.position[1]-s.position[1], z = b.position[2]-s.position[2];
      const d2 = x*x+y*y+z*z, d = Math.sqrt(d2);
      const along = x*s.forward[0]+y*s.forward[1]+z*s.forward[2];
      const toward = x*v[0]+y*v[1]+z*v[2], closing = toward/d;
      const safe = contactCeiling(b);
      const rayHit = along>0 && d2-along*along<safe*safe;
      const pathHit = toward>0 && (d2-safe*safe)*speedSq<toward*toward;
      // Once braking, retain the cap until neither velocity nor thrust
      // points inward. A tangential pass naturally releases the cap.
      if (!rayHit && !pathHit && !(previous===b.id && (closing>0 || along>0))) continue;
      // Cruise holds on a constant-radius shell (as do orbital targets),
      // always clear of the highest possible support even in custom modes.
      const gap = Math.max(0,d-Math.max(safe,b.radius+tuning.approachHeight));
      const speed = Math.min(gap,Math.sqrt(brakeAccel*gap));
      const tangentSq = Math.max(0,speedSq-closing*closing);
      const limit = Math.max(-brakeAccel,(speed-closing)*5-(b.mu || 0)/d2+tangentSq/d);
      const inward = (x*engine[0]+y*engine[1]+z*engine[2])/d;
      if (limit < inward) {
        s.approachId = b.id;
        const alignment = along/d;
        // Throttle down before firing the radial brake. Blend out this cut
        // near tangent so the player can power through a flyby.
        const cut = Math.max(0,Math.min(thrust,(inward-limit)*alignment/Math.max(.36,alignment*alignment)));
        const correction = (inward-limit-cut*alignment)/d;
        engine[0] -= x*correction+cut*s.forward[0];
        engine[1] -= y*correction+cut*s.forward[1];
        engine[2] -= z*correction+cut*s.forward[2];
      }
    }
  }

  function engines(s,command,assisted,refresh=false) {
    const engine = s.engine;
    const previous = s.approachId;
    s.approachId = null;
    s.piloting = pilot(s,command,engine);
    if(command.maneuver?.kind==='flyby' && enabled())
      s.piloting = flyby.drive(s,command,refresh);
    const powered=s.piloting&&command.maneuver?.kind==='transit';
    s.transitRelease=!!(!powered&&(s.transit||s.transitRelease)&&lengthSq(s.velocity)>cruiseSpeed*cruiseSpeed);
    s.transit=powered;
    if(powered)s.drive=command.maneuver.limits??transitLimits;
    s.braking = !s.piloting && Boolean(command.brake);
    s.slowing = !s.piloting && !s.braking && Boolean(command.slow);
    if (s.piloting) {
      s.cruise = 0;
      s.throttle = input(dot(engine,s.forward)/cruiseAccel);
      return;
    }
    if (s.braking || s.slowing) {
      s.throttle = s.cruise = 0;
      return;
    }
    const raw = input(command.throttle);
    const cruising = command.cruise && raw >= 0;
    const demand = cruising ? 1 : raw;
    if (s.throttle * demand <= 0) s.throttle = 0;
    s.throttle += (demand - s.throttle) * (assisted ? throttleGain : 1);
    s.cruise = cruising ? s.cruise + (1 - s.cruise) * cruiseGain : 0;
    const accel = thrustAccel + (cruiseAccel - thrustAccel) * s.cruise;
    const thrust = s.throttle * accel;
    let right = input(command.strafe)*tuning.strafeAccel;
    let lift = input(command.lift)*tuning.strafeAccel;
    const explore = command.mode === 'explore';
    if ((explore || command.mode === 'guided') && thrust > 0) {
      const correction = (explore ? tuning.exploreCorrection : tuning.guidedCorrection)*s.throttle;
      const limit = explore ? cruiseAccel : thrustAccel;
      if (!right) right = -limit*input(correction*dot(s.velocity,s.right)/limit);
      if (!lift) lift = -limit*input(correction*dot(s.velocity,s.up)/limit);
    }
    if (!thrust && !right && !lift) engine.fill(0);
    else for (let j=0;j<3;j++) engine[j] = s.forward[j]*thrust + s.right[j]*right + s.up[j]*lift;
    if (explore && thrust > 0) approach(s,previous,thrust);
  }

  const radial = [0,0,0], slope=[0,0,0];
  function supportNormal(b) {
    if(b.kind==='rift')return b.normal;
    return hasRelief(b) ? reliefNormal(b.id,radial,slope) : radial;
  }
  function outward(p,b) {
    for (let j=0;j<3;j++) radial[j] = p[j]-b.position[j];
    const radius = Math.sqrt(lengthSq(radial));
    scale(radial,1/radius);
    return radius;
  }
  function cancelFlyby(code='abort') {
    flyby?.recorder.interrupt();
    if(state.flybyToken!=null)failFlyby(state,code);
    state.flybyRecording=false;
    state.flybyExpected=state.flybyTrace=null;
  }
  function install(s,point) {
    if(enabled()){
      if(s===state)flyby.recorder.interrupt();
      if(s.flybyToken!=null)failFlyby(s,s.contact.kind==='manual'?'reset':'rescue');
      s.flybyRecording=false;
      s.flybyExpected=s.flybyTrace=null;
    }
    if (point && !(s.contact.kind==='manual' && point.kind==='spawn')) s.history.awaitingChoice=false;
    if (point) {
      copy(point.position,s.position);
      copy(point.velocity,s.velocity);
      copy(point.quaternion,s.quaternion);
    } else {
      s.recoveryFailed=true;
      s.velocity.fill(0);
    }
    release(s);
    if (point?.kind==='landed') s.focusId=s.landed=point.bodyId;
    s.warning=null;
    s.riskTick=-Infinity;
    s.recoveries++;
    s.inputEpoch++;
    s.contact.inputEpoch=s.inputEpoch;
    s.contact.result=point?'rescue':'paused';
    s.recoverySource=s.contact.source;
    trackCrossings(s,medium.sample(s.position,s.tick*dt,forces));
  }
  function supportStep(s,ground,command) {
    const radius=outward(s.position,ground);
    if (!s.piloting && !s.braking && !s.slowing && command.lift>0) {
      copy(radial,s.engine);
      scale(s.engine,input(command.lift)*tuning.strafeAccel);
      s.departure=ground.id;
    } else s.departure=null;
    const normal=lengthSq(s.engine) ? supportNormal(ground) : radial;
    if (dot(s.engine,normal)>(ground.mu || 0)*dot(radial,normal)/(radius*radius)) {
      s.landed=s.sliding=null;
      return false;
    }
    if (s.sliding) slide(s,ground,radial,dt,tuning);
    else {
      s.engine.fill(0);
      s.throttle=s.cruise=0;
    }
    return true;
  }
  function drive(s,command) {
    const ground=byId.get(s.landed ?? s.sliding);
    if (ground && supportStep(s,ground,command)) {
      medium.sample(s.position,s.tick*dt,forces);
      return;
    }
    if (!ground && s.departure) {
      if (!s.piloting && !s.braking && !s.slowing && command.lift>0) {
        outward(s.position,byId.get(s.departure));
        copy(radial,s.engine);
        scale(s.engine,input(command.lift)*tuning.strafeAccel);
      } else s.departure=null;
    }
    const hit=move(s,ground);
    if (!hit) return;
    trackCrossings(s,medium.sample(s.position,s.tick*dt,forces));
    outward(s.position,hit);
    const normal=supportNormal(hit);
    const event=s.contact=classifyContact(s,hit,normal,tuning.touchdownSpeed);
    event.seq=++s.eventSeq;
    event.fraction=intersection.fraction;
    event.inputEpoch=s.inputEpoch;
    if (event.kind==='land' || event.kind==='skim') {
      const radius=contactRadius(hit,radial);
      for (let j=0;j<3;j++) s.position[j]=hit.position[j]+radial[j]*radius;
      release(s);
      s.warning=null;
      s.settleTicks=0;
      if (event.kind==='skim') {
        const inward=dot(s.velocity,normal);
        const surface=capability(hit).surface;
        const retention=surface==='rock'?.55:surface==='ice'?recoveryConfig.iceRetention:recoveryConfig.waterRetention;
        for (let j=0;j<3;j++) s.velocity[j]=(s.velocity[j]-inward*normal[j])*retention;
        s.sliding=hit.id;
        event.result='sliding';
      } else {
        s.landed=hit.id;
        s.velocity.fill(0);
        event.result='landed';
      }
      return;
    }
    if (event.kind==='pressure') s.peaks.pressure=1;
    install(s,rescue.restore(s,hit,radial));
  }
  const controls=['throttle','cruise','strafe','lift','brake','slow','burn','yaw','pitch','roll','scan','aim','up'];
  const filtered={};
  const planIds=new WeakMap();
  let planCount=0;
  function planId(plan) {
    if (!plan) return 0;
    if (!planIds.has(plan)) planIds.set(plan,++planCount);
    return planIds.get(plan);
  }
  function heldActions(raw) {
    if(raw===neutral || raw.epoch!=null) return 0;
    let mask=0;
    for(let i=0;i<controls.length;i++) if(raw[controls[i]]) mask|=1<<i;
    return mask;
  }
  function gate(s,raw) {
    if (raw.epoch!=null && raw.epoch!==s.inputEpoch) return neutral;
    const plan=raw.maneuver;
    const stale=plan && (plan.epoch!=null ? plan.epoch!==s.inputEpoch : s.oldPlan && planId(plan)===s.oldPlan);
    if ((!s.held || raw.epoch!=null) && !stale) return raw;
    filtered.mode=raw.mode;
    filtered.assist=raw.assist;
    filtered.maneuver=stale?null:plan;
    for (let j=0;j<controls.length;j++) {
      const k=controls[j];
      if (!raw[k]) s.held&=~(1<<j);
      filtered[k]=(s.held&(1<<j)) || (stale && (k==='aim' || k==='up')) ? undefined:raw[k];
    }
    return filtered;
  }

  function step(s, raw, recorder) {
    if (s.recoveryFailed) return;
    s.tick++;
    const command=gate(s,raw);
    const assisted = command.mode ? command.mode !== 'manual' : command.assist ?? assist;
    steer(s, command, turnRate, assisted ? turnGain : 1, dt, tuning);
    if(s.flybyPhase==='approach'&&(!command.burn||command.mode==='manual'||
       command.maneuver?.token!==s.flybyToken))s.flybyExpected=s.flybyTrace=null;
    engines(s,command,assisted,true);
    if (s.history.awaitingChoice && (s.piloting || command.throttle || command.cruise ||
        command.strafe || command.lift)) s.history.awaitingChoice=false;
    const recoveries = s.recoveries;
    drive(s,command);
    if (recoveries !== s.recoveries) {
      recorder?.interrupt();
      s.held=heldActions(raw);
      s.oldPlan=planId(raw.maneuver);
      return;
    }
    // A forecast uses a private recorder. Only a committed step may
    // dispatch measurements to the laboratory.
    if(recorder && enabled()){
      const rec=recorder,plan=command.maneuver;
      const planned=plan?.kind==='flyby'&&s.flybyPhase==='coast';
      const powered=s.piloting||s.braking||s.slowing||lengthSq(s.engine)>0||s.landed||s.sliding;
      if(powered){
        if(s.piloting && plan?.kind==='flyby')rec.reset();
        else if(rec.active)rec.interrupt();
      }
      // A released approach may already be coasting through the gate.
      // If the refreshed solution needs no more thrust, its entry is now,
      // not the earlier passive sample collected while the button was up.
      if(planned&&s.flybyExpected?.tick===s.tick-1)rec.reset();
      const result=powered?null:rec.observe(s,planned?s.flybyExpected:null);
      if(planned&&!rec.active){
        if(result)s.flybyPhase='done';
        else failFlyby(s,rec.failure||'lost');
      }
      s.flybyRecording=rec.active;
      if(result&&s===state)options.onFlyby?.(result);
    }else if(s.flybyRecording){
      recorder?.reset();
      s.flybyRecording=false;
    }
    if (s.history.lastUse!=null && (s.piloting || s.braking || s.slowing ||
        command.throttle || command.cruise || command.strafe || command.lift ||
        command.pitch || command.yaw || command.roll)) {
      s.history.excluded=s.history.lastUse=null;
    }
    trackCrossings(s,forces);
    updateWarning(s,command);
    rescue.sample(s);
    s.strafe = input(dot(s.engine,s.right)/tuning.strafeAccel);
    s.lift = input(dot(s.engine,s.up)/tuning.strafeAccel);

    // The parked ship can scan the surface below even with its nose pointing up.
    const id = s.landed || focus(s.position, s.forward, bodies, scanHalfAngle,rift);
    if (!command.scan || id !== s.focusId) s.scanTicks = 0;
    s.focusId = id;
    if (id && command.scan && !s.discoveries.has(id) && ++s.scanTicks >= scanTicks) {
      s.discoveries.add(id);
      s.records.push({id, tick: s.tick, position: [...s.position]});
    }
  }

  // Optional reusable frame buffers never alias simulation state. A discovery
  // appends a record, so the render loop need only clone the journal on change.
  const versions = new WeakMap();
  function snapshot(s, out = {}) {
    out.tick = s.tick;
    out.position = copy(s.position, out.position);
    out.velocity = copy(s.velocity, out.velocity);
    out.forward = copy(s.forward, out.forward);
    out.quaternion = copy(s.quaternion, out.quaternion);
    out.angularVelocity = copy(s.angularVelocity, out.angularVelocity);
    out.recoveries = s.recoveries;
    const accel = thrustAccel + (cruiseAccel-thrustAccel)*s.cruise;
    out.throttle = s.approachId && accel > 0 ? Math.max(0,dot(s.engine,s.forward)/accel) : s.throttle;
    out.cruise = s.cruise;
    out.braking = s.braking;
    out.slowing = s.slowing;
    out.strafe = s.strafe;
    out.lift = s.lift;
    out.retro = Math.max(0,-dot(s.engine,s.forward)/brakeAccel);
    out.approachId = s.approachId;
    out.engine = copy(s.engine,out.engine);
    out.piloting = s.piloting;
    out.transit = s.transit;
    out.transitRelease = s.transitRelease;
    out.flybyPhase=s.flybyPhase??'';
    out.flybyFailure=s.flybyFailure??'';
    out.flybyRecording=!!s.flybyRecording;
    out.flybyExpected=s.flybyExpected?
      {...s.flybyExpected,direction:s.flybyExpected.direction.slice()}:null;
    out.landed = s.landed;
    out.sliding = s.sliding;
    out.contact = out.lastEvent = s.contact ? {...s.contact} : null;
    out.eventSeq=s.eventSeq;
    out.inputEpoch=s.inputEpoch;
    out.recoveryFailed=s.recoveryFailed;
    out.recoverySource=s.recoverySource;
    out.rejections=s.rejections.slice();
    out.safeRevision=s.safeRevision;
    out.contactPhase=s.landed?'landed':s.sliding?'sliding':'free';
    out.supportId=s.landed ?? s.sliding;
    out.warning=s.warning ? {...s.warning}:null;
    out.environment = medium.sample(s.position,s.tick*dt,out.environment,s.velocity);
    out.fields??={};
    for(const key in s.fields) Object.assign(out.fields[key]??={},s.fields[key]);
    out.peaks ??= {};
    out.peaks.pressure = Math.max(s.peaks.pressure,out.environment.pressure);
    out.peaks.ring = Math.max(s.peaks.ring,out.environment.ring);
    out.safeSamples = s.history.count;
    out.oldestSafeTick = rescue.oldest(s.history);
    out.focusId = s.focusId;
    out.scanProgress = s.discoveries.has(s.focusId) ? 1 : s.scanTicks / scanTicks;
    if (versions.get(out) !== s.records.length) {
      out.discoveries = [...s.discoveries];
      out.records = structuredClone(s.records);
      if (s === state) versions.set(out, s.records.length);
    }
    return out;
  }

  function tickCount(seconds, carry) {
    if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('Invalid duration');
    return Math.floor(seconds * stepHz + carry + 1e-9);
  }

  // Sample a zero-thrust forecast at evenly spaced ticks in a caller-owned
  // XYZ buffer. Stop before capture, never draw a jump back to spawn.
  const coast = {position: [0, 0, 0], velocity: [0, 0, 0], engine:[0,0,0], braking: false};
  function trajectory(buffer, seconds = 8) {
    const ticks = tickCount(seconds, residual);
    const count = Math.min(Math.floor(buffer.length / 3), state.landed ? 1 : ticks + 1);
    copy(state.position, coast.position);
    copy(state.velocity, coast.velocity);
    coast.tick=state.tick;
    coast.transitRelease=state.transit||state.transitRelease;
    coast.sliding=state.sliding;
    coast.settleTicks=state.settleTicks;
    coast.landed=state.landed;
    let tick = 0;
    for (let i = 0; i < count; ++i) {
      const target = i ? Math.floor(i * ticks / (count - 1)) : 0;
      while (tick < target) {
        coast.tick++;
        if (coast.sliding) {
          const b=byId.get(coast.sliding);
          supportStep(coast,b,neutral);
          if (coast.landed) return i;
        } else if (move(coast)) return i;
        ++tick;
      }
      for (let j = 0; j < 3; ++j) buffer[3*i + j] = coast.position[j];
    }
    return count;
  }

  function forecastContact(out={},seconds=8) {
    if (state.landed) return null;
    const coast={position:state.position.slice(),velocity:state.velocity.slice(),tick:state.tick,
      engine:[0,0,0],sliding:state.sliding,settleTicks:state.settleTicks,
      transitRelease:state.transit||state.transitRelease};
    for(let i=0;i<tickCount(seconds,residual);i++) {
      coast.tick++;
      if(coast.sliding) {
        supportStep(coast,byId.get(coast.sliding),neutral);
        if(coast.landed) return null;
        continue;
      }
      const hit=move(coast);
      if(!hit) continue;
      outward(coast.position,hit);
      return Object.assign(out,classifyContact(coast,hit,supportNormal(hit),tuning.touchdownSpeed),
        {time:(i+intersection.fraction)*dt,fraction:intersection.fraction,position:coast.position.slice()});
    }
    return null;
  }
  let lastHeld=0,lastPlan=0;
  function manual(point) {
    residual=0;
    state.recoveryFailed=false;
    state.contact={tick:state.tick,id:null,bodyId:null,kind:'manual',normalSpeed:0,tangentSpeed:0,
      seq:++state.eventSeq,source:point?.kind==='recent'?'saved':point?.kind ?? 'spawn'};
    state.held=lastHeld;
    state.oldPlan=lastPlan;
    state.peaks={pressure:0,ring:0};
    if (!point) {
      state.history=rescue.history(state.history.saved,state.history.sequence);
      point=rescue.restore(state);
    } else {
      state.history.lastUse=point.sequence;
      state.history.orbitSteps=state.history.groundSteps=0;
    }
    install(state,point);
    return !!point;
  }
  const risk={position:[],velocity:[],engine:[],forward:[],right:[],up:[],quaternion:[],angularVelocity:[]};
  const emergency={brake:true};
  const reaction=recoveryConfig.reactionSeconds, delay=Math.ceil(reaction*stepHz);
  function warningPath(s,command,brakeTick) {
    for(const key of ['position','velocity','engine','forward','right','up','quaternion','angularVelocity']) copy(s[key],risk[key]);
    risk.tick=s.tick;
    risk.throttle=s.throttle;
    risk.cruise=s.cruise;
    risk.transit=s.transit;
    risk.transitRelease=s.transitRelease;
    risk.approachId=s.approachId;
    risk.flybyToken=s.flybyToken;
    risk.flybyPhase=s.flybyPhase;
    risk.burnTicks=s.burnTicks;
    const assisted=command.mode ? command.mode!=='manual' : command.assist ?? assist;
    // At 320 u/s the reaction interval, release and local braking take
    // about 6.6 seconds combined. Keep the full stop in the forecast.
    const fast=(s.transit||s.transitRelease)&&s.drive.speed>transitLimits.speed;
    const limit=Math.ceil((fast?7:6)*stepHz);
    for(let k=0;k<limit;k++) {
      const input=k>=brakeTick ? emergency : command;
      risk.tick++;
      if (k<brakeTick) steer(risk,input,turnRate,assisted ? turnGain:1,dt,tuning);
      engines(risk,input,assisted);
      const hit=move(risk);
      if (hit) {
        outward(risk.position,hit);
        const impact=classifyContact(risk,hit,supportNormal(hit),tuning.touchdownSpeed);
        if (impact.kind==='land' || impact.kind==='skim') return null;
        return {hit,time:(k+intersection.fraction)*dt};
      }
      if (k>=brakeTick && !lengthSq(risk.velocity)) break;
    }
    return null;
  }
  // A manual brake during transit first sheds excess velocity, then uses
  // the local thrusters. Integrate the two bounds separately so a distant
  // star does not trigger thousands of needless forecast steps.
  function brakeRange(speed,g,high){
    const normal=Math.max(.001,brakeAccel-g);
    if(!high||speed<=cruiseSpeed)return speed*speed/(2*normal);
    const low=cruiseSpeed*cruiseSpeed;
    return low/(2*normal)+(speed*speed-low)/(2*Math.max(.001,transitLimits.release-g));
  }
  function checkRisk(s,command) {
    const v=s.velocity,p=s.position,speed=Math.sqrt(lengthSq(v));
    const high=s.transit||s.transitRelease;
    const limit=s.transit?s.drive.speed:command.cruise || s.piloting ?
      Math.max(speed,cruiseSpeed):Math.max(speed,maxSpeed);
    const a=s.transit?s.drive.accel:command.cruise || s.piloting ? cruiseAccel : Math.max(Math.sqrt(lengthSq(s.engine)),
      Math.abs(command.throttle || 0)*thrustAccel);
    let near=false;
    for(let i=0;i<solids.length;i++) {
      const b=solids[i];
      const r=contactRadius(b);
      const x=p[0]-b.position[0],y=p[1]-b.position[1],z=p[2]-b.position[2];
      const d=Math.sqrt(x*x+y*y+z*z), gap=d-radii[i];
      const g=(b.mu||0)/(r*r);
      const incoming=Math.max(0,-(x*v[0]+y*v[1]+z*v[2])/d);
      const stop=brakeAccel-g, accel=a+g;
      const vr=Math.min(limit,(high?speed:incoming)+accel*reaction);
      const bound=incoming*reaction+.5*accel*reaction*reaction+2;
      if (stop>0 && gap>bound+brakeRange(vr,g,high)) continue;
      if (!a && incoming<.005 && (b.mu||0)>0 && speed*speed*d>=(b.mu||0)*.996 && gap>.15) continue;
      near=true;
      break;
    }
    if(!near&&rift){
      const vr=Math.min(limit,speed+(a+.1)*reaction);
      const bound=speed*reaction+.5*(a+.1)*reaction*reaction+brakeRange(vr,.1,high)+2;
      near=nearRift(p,bound);
    }
    if (!near) return null;
    const delayed=warningPath(s,command,delay);
    if (!delayed) return null;
    const held=warningPath(s,command,Infinity);
    if (!held) return null;
    const immediate=warningPath(s,command,0);
    const {hit,time}=held;
    if(hit.kind==='rift'){
      const gap=Math.max(0,riftClearance(p,[hit.rock])-riftSkin);
      const closing=Math.max(0,-dot(v,hit.normal));
      const stop=brakeRange(high?speed:closing,0,high);
      return {id:hit.id,rockId:hit.rock.id,closing,gap,stop,margin:gap-stop,time,urgent:!!immediate,tick:s.tick};
    }
    const r=contactRadius(hit)+elevationAt(hit,p);
    const x=p[0]-hit.position[0],y=p[1]-hit.position[1],z=p[2]-hit.position[2];
    const d=Math.sqrt(x*x+y*y+z*z),gap=d-r;
    const closing=Math.max(0,-(x*v[0]+y*v[1]+z*v[2])/d);
    const stop=brakeRange(high?speed:closing,(hit.mu||0)/(r*r),high);
    return {id:hit.id,closing,gap,stop,margin:gap-stop,time,urgent:!!immediate,tick:s.tick};
  }
  function updateWarning(s,command) {
    if (!solids.length || s.landed || s.sliding) {s.warning=null;return;}
    const mask=(command.cruise?1:0)|(command.throttle?2:0)|(command.brake?4:0)|
      (command.slow?8:0)|(s.piloting?16:0)|(command.strafe?32:0)|(command.lift?64:0)|
      (command.pitch || command.yaw ?128:0)|(command.aim?256:0)|(command.throttle<0?512:0)|
      (s.transit?1024:0)|(s.transitRelease?2048:0);
    if (s.tick-s.riskTick<recoveryConfig.warningInterval && s.riskMask===mask) return;
    s.riskMask=mask;
    s.riskTick=s.tick;
    const danger=checkRisk(s,command);
    if (danger) {
      s.warning=danger;
      s.clearAt=null;
    } else if (s.warning) {
      s.clearAt??=s.tick+Math.ceil(recoveryConfig.warningRelease*stepHz);
      if(s.tick>=s.clearAt) s.warning=null;
    }
  }
  // Loading an anchor performs a full coast with the shared integrator.
  // All scratch buffers must exist before the first deep validation.
  resetPose(state);
  return {
    snapshot: out => snapshot(state, out),
    // Another window can finish scanning while this one is still flying.
    // These records have already been validated by the journal.
    mergeScans(entries) {
      for(const entry of entries) {
        if(!byId.has(entry.id) || state.discoveries.has(entry.id)) continue;
        state.discoveries.add(entry.id);
        state.records.push(structuredClone(entry));
      }
    },
    trajectory,
    flybyOptions:target=>enabled()?flyby.options(state,target):{arcs:[],code:'locked',reason:flybyFailureText('locked')},
    flybyOptionsAsync:(target,options)=>enabled()?flyby.optionsAsync(state,target,options):
      Promise.resolve(options?.cancelled?.()?null:{arcs:[],code:'locked',reason:flybyFailureText('locked')}),
    flybyTrace:()=>state.flybyTrace?.map(p=>p.slice())??[],
    cancelFlyby,
    advance(seconds, commandAtTick = idle) {
      if (paused) return;
      const count = tickCount(seconds, residual);
      residual += seconds * stepHz - count;
      for (let n = 0; n < count; n++) {
        const raw=commandAtTick(state.tick,state) ?? neutral;
        step(state,raw,flyby?.recorder);
        if(n===count-1) {
          lastHeld=heldActions(raw);
          lastPlan=planId(raw.maneuver);
        }
      }
    },
    predict(seconds, commandAtTick = idle) {
      const future = structuredClone(state);
      const recorder=enabled()?flyby.recorder.fork():null;
      const count = tickCount(seconds, residual);
      for (let n = 0; n < count; n++) step(future, commandAtTick(future.tick,future) ?? neutral,recorder);
      return snapshot(future);
    },
    forecastContact,
    safeAnchors:()=>rescue.anchors(state),
    recentSafe(){
      const p=rescue.recent(state);
      return p ? {kind:p.kind,bodyId:p.bodyId,sequence:p.sequence,tick:p.tick,
        distance:Math.hypot(...p.position.map((v,j)=>v-state.position[j]))} : null;
    },
    recoverRecent(){
      const point=rescue.recent(state);
      return point ? manual(point):false;
    },
    recover(){ return manual(null); },
    setPaused(value) {
      paused = Boolean(value);
      if (paused) residual = 0;
    },
  };
}
