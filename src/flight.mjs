// Fixed-step flight in a right-handed frame. Ship axes are local, world gravity
// acts on velocity, and camera inputs never rotate the ship.
const input = value => Math.max(-1, Math.min(1, value ?? 0));
const idle = () => ({});
const offset = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];

function unitQuaternion(q) {
  const length = Math.hypot(...q);
  if (!(length > 0)) throw new RangeError('Invalid orientation');
  return q.map(n => n / length);
}

function steer(q, command, angle) {
  const x = input(command.pitch), y = -input(command.yaw), z = -input(command.roll);
  const length = Math.hypot(x, y, z);
  if (!length) return q;
  // Multiply by one body-space axis-angle increment. Local -Y turns right.
  const a = angle * length / 2;
  const s = Math.sin(a) / length, c = Math.cos(a);
  const [i, j, k, w] = q;
  return unitQuaternion([
    c*i + s*(w*x + j*z - k*y),
    c*j + s*(w*y + k*x - i*z),
    c*k + s*(w*z + i*y - j*x),
    c*w - s*(i*x + j*y + k*z),
  ]);
}

function heading([x, y, z, w]) {
  return [-2*(x*z + w*y), 2*(w*x - y*z), 2*(x*x + y*y) - 1];
}

// The same segment query protects against tunnelling and scans through planets.
function intersects(start, end, body) {
  if (!(body.radius > 0)) return false;
  const d = offset(end, start), to = offset(body.position, start);
  const lengthSq = dot(d, d);
  const t = lengthSq ? Math.max(0, Math.min(1, dot(to, d) / lengthSq)) : 0;
  return (to[0]-d[0]*t)**2 + (to[1]-d[1]*t)**2 + (to[2]-d[2]*t)**2 <= body.radius**2;
}

function focus(position, forward, bodies) {
  let bestId = null, bestScore = -Infinity;
  for (const b of bodies) {
    if (!b.id || !(b.scanRange > 0)) continue;
    const d = offset(b.position, position);
    const distance = Math.hypot(...d);
    if (distance > b.scanRange) continue;
    const radius = b.visualRadius ?? b.radius ?? 0;
    const angularSize = Math.asin(Math.min(1, radius / Math.max(distance, 1e-9)));
    const score = distance ? dot(d, forward) / distance : 1;
    if (score <= bestScore || score < Math.cos(22*Math.PI/180 + angularSize)) continue;
    if (bodies.some(other => other !== b && intersects(position, b.position, other))) continue;
    bestId = b.id;
    bestScore = score;
  }
  return bestId;
}

function gravity(position, bodies) {
  const a = [0, 0, 0];
  for (const b of bodies) {
    if (!b.mu) continue;
    const d = offset(b.position, position);
    const strength = b.mu / Math.max(1e-8, dot(d, d))**1.5;
    for (let j = 0; j < 3; j++) a[j] += d[j] * strength;
  }
  return a;
}

export function createFlightSession(options = {}) {
  const {
    stepHz = 120, thrustAccel = 5, maxSpeed = Infinity,
    turnRate = 1.35, scanSeconds = 0.8,
  } = options;
  if (!(Number.isInteger(stepHz) && stepHz > 0)) throw new RangeError('Invalid stepHz');
  const dt = 1 / stepHz;
  const scanTicks = Math.max(1, Math.ceil(scanSeconds * stepHz));
  const bodies = (options.bodies ?? []).map(b => ({...b, position: [...b.position]}));
  const spawn = {
    position: [...(options.position ?? [0, 0, 0])],
    velocity: [...(options.velocity ?? [0, 0, 0])],
    quaternion: unitQuaternion([...(options.quaternion ?? [0, 0, 0, 1])]),
  };
  if (bodies.some(b => intersects(spawn.position, spawn.position, b))) {
    throw new RangeError('Spawn is inside a capture boundary');
  }

  function resetPose(s) {
    s.position = [...spawn.position];
    s.velocity = [...spawn.velocity];
    s.quaternion = [...spawn.quaternion];
    s.forward = heading(s.quaternion);
    s.focusId = focus(s.position, s.forward, bodies);
    s.scanTicks = 0;
  }

  const records = structuredClone(options.records ?? []);
  const state = {
    tick: 0, recoveries: 0, records,
    discoveries: new Set([...(options.discoveries ?? []), ...records.map(r => r.id)]),
  };
  resetPose(state);
  let residual = 0, paused = false;

  function step(s, command) {
    s.tick++;
    s.quaternion = steer(s.quaternion, command, dt * turnRate);
    s.forward = heading(s.quaternion);
    const thrust = input(command.throttle) * thrustAccel;
    // Velocity Verlet: two gravity samples per tick, with thrust fixed for the tick.
    function kick(at) {
      const a = gravity(at, bodies);
      for (let j = 0; j < 3; j++) s.velocity[j] += (a[j] + thrust * s.forward[j]) * dt / 2;
      const speed = Math.hypot(...s.velocity);
      if (speed > maxSpeed) {
        for (let j = 0; j < 3; j++) s.velocity[j] *= maxSpeed / speed;
      }
    }
    kick(s.position);
    const next = s.position.map((p, j) => p + s.velocity[j]*dt);
    if (bodies.some(b => intersects(s.position, next, b))) {
      s.recoveries++;
      resetPose(s);
      return;
    }
    s.position = next;
    kick(next);

    const id = focus(s.position, s.forward, bodies);
    if (!command.scan || id !== s.focusId) s.scanTicks = 0;
    s.focusId = id;
    if (id && command.scan && !s.discoveries.has(id) && ++s.scanTicks >= scanTicks) {
      s.discoveries.add(id);
      s.records.push({id, tick: s.tick, position: [...s.position]});
    }
  }

  function snapshot(s = state) {
    return {
      tick: s.tick, position: [...s.position], velocity: [...s.velocity],
      quaternion: [...s.quaternion], forward: [...s.forward], recoveries: s.recoveries,
      focusId: s.focusId, scanProgress: s.discoveries.has(s.focusId) ? 1 : s.scanTicks / scanTicks,
      discoveries: [...s.discoveries], records: structuredClone(s.records),
    };
  }

  function tickCount(seconds, carry) {
    if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('Invalid duration');
    return Math.floor(seconds * stepHz + carry + 1e-9);
  }

  return {
    snapshot: () => snapshot(),
    advance(seconds, commandAtTick = idle) {
      if (paused) return;
      const count = tickCount(seconds, residual);
      residual += seconds * stepHz - count;
      for (let n = 0; n < count; n++) step(state, commandAtTick(state.tick) ?? {});
    },
    predict(seconds, commandAtTick = idle) {
      const copy = structuredClone(state);
      const count = tickCount(seconds, residual);
      for (let n = 0; n < count; n++) step(copy, commandAtTick(copy.tick) ?? {});
      return snapshot(copy);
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
