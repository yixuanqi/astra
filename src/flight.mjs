// Right-handed body axes, forward = local -Z. Camera inputs never enter the
// integrator. Reuse vectors in the tick loop, detach them at the API boundary.
import {flightConfig} from './tuning.mjs';

const neutral = Object.freeze({});
const idle = () => neutral;
const input = value => Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
const lengthSq = v => v[0]*v[0] + v[1]*v[1] + v[2]*v[2];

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

function steer(ship, command, rate, response, dt) {
  const omega = ship.angularVelocity;
  omega[0] += (input(command.pitch)*rate - omega[0]) * response;
  omega[1] += (-input(command.yaw)*rate - omega[1]) * response;
  omega[2] += (-input(command.roll)*rate - omega[2]) * response;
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
  heading(q, ship.forward);
}

// Use a swept segment for both capture and line-of-sight tests.
function blocked(start, end, bodies, except) {
  const x = end[0] - start[0], y = end[1] - start[1], z = end[2] - start[2];
  const d2 = x*x + y*y + z*z;
  for (let i = 0; i < bodies.length; ++i) {
    const b = bodies[i];
    if (b === except || !(b.radius > 0)) continue;
    const u = b.position[0] - start[0], v = b.position[1] - start[1], w = b.position[2] - start[2];
    const t = d2 ? Math.max(0, Math.min(1, (x*u + y*v + z*w) / d2)) : 0;
    if ((u-x*t)**2 + (v-y*t)**2 + (w-z*t)**2 <= b.radius*b.radius) return true;
  }
  return false;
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
    if (blocked(p, b.position, bodies, b)) continue;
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
  const scanTicks = Math.max(1, Math.ceil(scanSeconds * stepHz));
  const bodies = (options.bodies ?? []).map(b => ({...b, position: [...b.position]}));
  const spawn = {
    position: [...(options.position ?? [0, 0, 0])],
    velocity: [...(options.velocity ?? [0, 0, 0])],
    quaternion: [...(options.quaternion ?? [0, 0, 0, 1])],
  };
  normalize(spawn.quaternion);
  if (blocked(spawn.position, spawn.position, bodies)) {
    throw new RangeError('Spawn is inside a capture boundary');
  }

  function resetPose(s) {
    copy(spawn.position, s.position);
    copy(spawn.velocity, s.velocity);
    copy(spawn.quaternion, s.quaternion);
    heading(s.quaternion, s.forward);
    s.angularVelocity.fill(0);
    s.throttle = s.cruise = 0;
    s.braking = false;
    s.focusId = focus(s.position, s.forward, bodies, scanHalfAngle);
    s.scanTicks = 0;
  }

  const records = structuredClone(options.records ?? []);
  const state = {
    tick: 0, recoveries: 0, records,
    position: [0, 0, 0], velocity: [0, 0, 0], forward: [0, 0, -1],
    angularVelocity: [0, 0, 0], quaternion: [0, 0, 0, 1],
    discoveries: new Set([...(options.discoveries ?? []), ...records.map(r => r.id)]),
  };
  resetPose(state);
  let residual = 0, paused = false;

  // One half-kick of velocity Verlet. No drag is applied on release, including
  // when coasting above normal engine speed after a cruise burn.
  function kick(s, thrust) {
    const p = s.position, v = s.velocity;
    let ax = 0, ay = 0, az = 0;
    for (let i = 0; i < bodies.length; ++i) {
      const b = bodies[i];
      if (!b.mu) continue;
      const x = b.position[0] - p[0], y = b.position[1] - p[1], z = b.position[2] - p[2];
      const r2 = Math.max(1e-8, x*x + y*y + z*z);
      const strength = b.mu / (r2 * Math.sqrt(r2));
      ax += x * strength;
      ay += y * strength;
      az += z * strength;
    }
    v[0] += ax * halfStep;
    v[1] += ay * halfStep;
    v[2] += az * halfStep;

    let limitSq = cruiseSpeed * cruiseSpeed;
    if (s.braking) {
      // Vector braking can cancel a lateral drift and hold against weak gravity.
      // Limit the impulse by remaining speed to prevent reverse oscillation.
      const speed = Math.sqrt(lengthSq(v));
      if (speed <= brakeAccel * halfStep) v.fill(0);
      else scale(v, 1 - brakeAccel * halfStep / speed);
    } else if (thrust) {
      if (!s.cruise) limitSq = Math.min(limitSq, Math.max(maxSpeed * maxSpeed, lengthSq(v)));
      v[0] += s.forward[0] * thrust * halfStep;
      v[1] += s.forward[1] * thrust * halfStep;
      v[2] += s.forward[2] * thrust * halfStep;
    }
    const speedSq = lengthSq(v);
    if (speedSq > limitSq) scale(v, Math.sqrt(limitSq / speedSq));
  }

  const next = [0, 0, 0];
  function move(s, thrust) {
    kick(s, thrust);
    for (let j = 0; j < 3; j++) next[j] = s.position[j] + s.velocity[j] * dt;
    if (blocked(s.position, next, bodies)) return false;
    copy(next, s.position);
    kick(s, thrust);
    return true;
  }

  function step(s, command) {
    s.tick++;
    const assisted = command.assist ?? assist;
    steer(s, command, turnRate, assisted ? turnGain : 1, dt);
    s.braking = Boolean(command.brake);
    const raw = input(command.throttle);
    const cruising = command.cruise && !s.braking && raw >= 0;
    const demand = s.braking ? 0 : cruising ? 1 : raw;
    if (s.throttle * demand <= 0) s.throttle = 0;
    s.throttle += (demand - s.throttle) * (assisted ? throttleGain : 1);
    s.cruise = cruising ? s.cruise + (1 - s.cruise) * cruiseGain : 0;
    const thrust = s.throttle * (thrustAccel + (cruiseAccel - thrustAccel) * s.cruise);
    if (!move(s, thrust)) {
      s.recoveries++;
      resetPose(s);
      return;
    }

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
    out.throttle = s.throttle;
    out.cruise = s.cruise;
    out.braking = s.braking;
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
  const coast = {position: [0, 0, 0], velocity: [0, 0, 0], braking: false};
  function trajectory(buffer, seconds = 8) {
    const ticks = tickCount(seconds, residual);
    const count = Math.min(Math.floor(buffer.length / 3), ticks + 1);
    copy(state.position, coast.position);
    copy(state.velocity, coast.velocity);
    let tick = 0;
    for (let i = 0; i < count; ++i) {
      const target = i ? Math.floor(i * ticks / (count - 1)) : 0;
      while (tick < target) {
        if (!move(coast, 0)) return i;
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
      for (let n = 0; n < count; n++) step(state, commandAtTick(state.tick) ?? neutral);
    },
    predict(seconds, commandAtTick = idle) {
      const future = structuredClone(state);
      const count = tickCount(seconds, residual);
      for (let n = 0; n < count; n++) step(future, commandAtTick(future.tick) ?? neutral);
      return snapshot(future);
    },
    recover() {
      residual = 0;
      state.recoveries++;
      resetPose(state);
    },
    setPaused(value) {
      paused = Boolean(value);
      if (paused) residual = 0;
    },
  };
}
