// Right-handed body axes, forward = local -Z. Camera inputs never enter the
// integrator. Reuse vectors in the tick loop, detach them at the API boundary.
import {flightConfig,recoveryConfig,mediumConfig} from './tuning.mjs';
import {capability} from './catalog.mjs';
import {createEnvironment} from './environment.mjs';
import {createGravity,createPilot} from './orbit.mjs';
import {contactRadius,firstContact,classifyContact,createRescue,slide} from './recovery.mjs';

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

function focus(p, f, bodies, halfAngle) {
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
    if (firstContact(p,b.position,bodies,b,null,false)) continue;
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
  const bodies = (options.bodies ?? []).map(b => ({...b, position: [...b.position]}));
  const tuning = {...flightConfig, ...options};
  const pilot = createPilot(bodies), byId = new Map(bodies.map(b=>[b.id,b]));
  const gravity = createGravity(bodies), acceleration = [0,0,0];
  const medium = createEnvironment(bodies), forces = {};
  const spawn = {
    position: [...(options.position ?? [0, 0, 0])],
    velocity: [...(options.velocity ?? [0, 0, 0])],
    quaternion: [...(options.quaternion ?? [0, 0, 0, 1])],
  };
  normalize(spawn.quaternion);
  if (firstContact(spawn.position,spawn.position,bodies,null,null,false)) {
    throw new RangeError('Spawn is inside a capture boundary');
  }

  function release(s) {
    frame(s);
    s.angularVelocity.fill(0);
    s.throttle = s.cruise = 0;
    s.braking = s.slowing = s.piloting = false;
    s.strafe = s.lift = 0;
    s.approachId = s.landed = s.sliding = s.departure = null;
    s.engine.fill(0);
    s.focusId = focus(s.position, s.forward, bodies, scanHalfAngle);
    s.scanTicks = 0;
  }

  const rescue=createRescue(bodies,stepHz,move);
  function resetPose(s) {
    copy(spawn.position,s.position);
    copy(spawn.velocity,s.velocity);
    copy(spawn.quaternion,s.quaternion);
    s.locked=false;
    s.coastUntil=s.tick;
    s.peaks={pressure:0,ring:0};
    s.history=rescue.history();
    release(s);
    rescue.sample(s);
  }

  const records = structuredClone(options.records ?? []);
  const state = {
    tick: 0, recoveries: 0, records, contact:null,
    position: [0, 0, 0], velocity: [0, 0, 0], forward: [0, 0, -1],
    right: [1,0,0], up: [0,1,0], engine: [0,0,0],
    angularVelocity: [0, 0, 0], quaternion: [0, 0, 0, 1],
    discoveries: new Set([...(options.discoveries ?? []), ...records.map(r => r.id)]),
  };
  resetPose(state);
  let residual = 0, paused = false;

  // Split local drag on either side of velocity Verlet. Vacuum remains
  // lossless, and narrow beams use the actual simulation time at each end.
  function kick(s,begin) {
    const p = s.position, v = s.velocity;
    medium.sample(p,(begin ? s.tick-1 : s.tick)*dt,forces,v);
    // Hold brief crossings for the HUD and sound only. Ballistic forecasts
    // use scratch states without sensors and cannot affect the current ship.
    if (begin && s.peaks) {
      s.peaks.pressure=Math.max(forces.pressure,s.peaks.pressure-peakDecay);
      s.peaks.ring=Math.max(forces.ring,s.peaks.ring-peakDecay);
    }
    if (begin && forces.drag) scale(v,Math.exp(-forces.drag*halfStep));
    gravity(p,acceleration);
    acceleration[0]+=forces.ax;
    acceleration[1]+=forces.ay;
    acceleration[2]+=forces.az;
    for (let j=0;j<3;j++) v[j] += acceleration[j] * halfStep;

    let limitSq = cruiseSpeed * cruiseSpeed;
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
    if (!begin && forces.drag) scale(v,Math.exp(-forces.drag*halfStep));
  }

  const next = [0, 0, 0], intersection = {};
  function move(s, leaving) {
    kick(s,true);
    for (let j = 0; j < 3; j++) next[j] = s.position[j] + s.velocity[j] * dt;
    const hit = firstContact(s.position,next,bodies,leaving,intersection);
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
      const safe = contactRadius(b);
      const rayHit = along>0 && d2-along*along<safe*safe;
      const pathHit = toward>0 && (d2-safe*safe)*speedSq<toward*toward;
      // Once braking, retain the cap until neither velocity nor thrust
      // points inward. A tangential pass naturally releases the cap.
      if (!rayHit && !pathHit && !(previous===b.id && (closing>0 || along>0))) continue;
      const gap = Math.max(0,d-b.radius-tuning.approachHeight);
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

  function engines(s,command,assisted) {
    const engine = s.engine;
    const previous = s.approachId;
    s.approachId = null;
    s.piloting = pilot(s,command,engine);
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
    for (let j=0;j<3;j++) engine[j] = s.forward[j]*thrust + s.right[j]*right + s.up[j]*lift;
    if (explore && thrust > 0) approach(s,previous,thrust);
  }

  const radial = [0,0,0];
  function outward(p,b) {
    for (let j=0;j<3;j++) radial[j] = p[j]-b.position[j];
    const radius = Math.sqrt(lengthSq(radial));
    scale(radial,1/radius);
    return radius;
  }
  function drive(s,command) {
    const ground = byId.get(s.landed ?? s.sliding), origin = ground || byId.get(s.departure);
    if (origin) {
      const radius = outward(s.position,origin);
      // Holding lift at touchdown follows local vertical even if the player
      // has rolled or pitched the ship into the surface.
      if (!s.piloting && !s.braking && !s.slowing && command.lift>0) {
        copy(radial,s.engine);
        scale(s.engine,input(command.lift)*tuning.strafeAccel);
        s.departure = origin.id;
      } else s.departure = null;
      if (ground) {
        // At the release speed, lift the skids only when the free path
        // curves away from the surface, even under an inward command.
        const speedSq=lengthSq(s.velocity);
        const lift=s.sliding && speedSq>=recoveryConfig.skimSpeed**2 ? speedSq/radius : 0;
        if (dot(s.engine,radial)+lift <= (ground.mu || 0)/(radius*radius)) {
          if (s.sliding) {
            slide(s,ground,radial,dt,tuning);
            return;
          }
          s.engine.fill(0);
          s.throttle = s.cruise = 0;
          return;
        }
        s.landed = s.sliding = null;
      }
    }
    // Ignore only the pad on the outward launch tick. The following step
    // starts above the surface and can immediately detect a return descent.
    const hit = move(s,ground);
    if (!hit) return;
    outward(s.position,hit);
    const event=s.contact=classifyContact(s,hit,radial,tuning.touchdownSpeed);
    if (event.kind==='land' || event.kind==='skim' || event.kind==='hard') {
      for (let j=0;j<3;j++) s.position[j] = hit.position[j]+radial[j]*contactRadius(hit);
      release(s);
      if (event.kind==='skim') {
        const inward=dot(s.velocity,radial);
        for (let j=0;j<3;j++) s.velocity[j]-=inward*radial[j];
        s.sliding=hit.id;
        return;
      }
      // The landing struts arrest a hard contact at the impact site.
      if (event.kind==='hard') {
        s.recoveries++;
        event.source='surface';
      }
      s.landed=hit.id;
      s.velocity.fill(0);
      return;
    }
    if (event.kind==='pressure') s.peaks.pressure=1;
    event.source=rescue.restore(s,hit,radial);
    release(s);
    s.recoveries++;
  }

  function step(s, command) {
    s.tick++;
    // The display frame may still supply the input that caused the accident.
    // Require neutral power before rearming, including the automatic pilot.
    // All accumulated ticks still advance through gravity and coast.
    if (s.locked) {
      s.locked=!!(command.throttle || command.cruise || command.strafe || command.lift ||
        command.brake || command.slow || command.burn || command.maneuver);
    }
    if (s.locked || s.tick<s.coastUntil) command=neutral;
    const assisted = command.mode ? command.mode !== 'manual' : command.assist ?? assist;
    steer(s, command, turnRate, assisted ? turnGain : 1, dt, tuning);
    engines(s,command,assisted);
    const recoveries = s.recoveries;
    drive(s,command);
    rescue.sample(s);
    if (recoveries !== s.recoveries) {
      // Use simulation ticks, not callback count, so a cut and relight
      // within the same display frame behaves identically across rates.
      s.locked=true;
      s.coastUntil=s.tick+Math.ceil(stepHz*tuning.frameLimit);
      return;
    }
    s.strafe = input(dot(s.engine,s.right)/tuning.strafeAccel);
    s.lift = input(dot(s.engine,s.up)/tuning.strafeAccel);

    const id = focus(s.position, s.forward, bodies, scanHalfAngle);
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
    out.landed = s.landed;
    out.sliding = s.sliding;
    out.contact = s.contact ? {...s.contact} : null;
    out.environment = medium.sample(s.position,s.tick*dt,out.environment,s.velocity);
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
    coast.sliding=state.sliding;
    coast.landed=state.landed;
    let tick = 0;
    for (let i = 0; i < count; ++i) {
      const target = i ? Math.floor(i * ticks / (count - 1)) : 0;
      while (tick < target) {
        coast.tick++;
        if (coast.sliding) {
          const b=byId.get(coast.sliding);
          const r=outward(coast.position,b);
          const speedSq=lengthSq(coast.velocity);
          if (speedSq>=recoveryConfig.skimSpeed**2 && speedSq*r>(b.mu || 0)) {
            coast.sliding=null;
            if (move(coast,b)) return i;
          } else {
            slide(coast,b,radial,dt,tuning);
            if (coast.landed) return i;
          }
        } else if (move(coast)) return i;
        ++tick;
      }
      for (let j = 0; j < 3; ++j) buffer[3*i + j] = coast.position[j];
    }
    return count;
  }

  return {
    snapshot: out => snapshot(state, out),
    trajectory,
    advance(seconds, commandAtTick = idle) {
      if (paused) return;
      const count = tickCount(seconds, residual);
      residual += seconds * stepHz - count;
      for (let n = 0; n < count; n++) step(state, commandAtTick(state.tick,state) ?? neutral);
    },
    predict(seconds, commandAtTick = idle) {
      const future = structuredClone(state);
      const count = tickCount(seconds, residual);
      for (let n = 0; n < count; n++) step(future, commandAtTick(future.tick,future) ?? neutral);
      return snapshot(future);
    },
    recover() {
      residual = 0;
      state.recoveries++;
      resetPose(state);
      state.contact={tick:state.tick,id:null,kind:'manual',normalSpeed:0,tangentSpeed:0,source:'spawn'};
    },
    setPaused(value) {
      paused = Boolean(value);
      if (paused) residual = 0;
    },
  };
}
