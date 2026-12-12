import {legacyBodies} from './fixtures.mjs';
import {itineraries} from './itineraries.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {bodies} from '../src/catalog.mjs';

const speed = state => Math.hypot(...state.velocity);
const close = (a, b, tolerance = 1e-10) => assert.ok(Math.abs(a - b) <= tolerance, a + ' vs ' + b);
const session = (options = {}) => createFlightSession({...flightConfig, velocity:[0,0,0], ...options});

test('assisted rate response settles after release, raw controls respond on the first tick', () => {
  const assisted = session(), manual = session();
  const steer = {pitch:.4, yaw:1, roll:-.2};
  const dt = 1 / flightConfig.stepHz;
  assisted.advance(dt, () => steer);
  manual.advance(dt, () => ({...steer, assist:false}));
  const a = assisted.snapshot(), b = manual.snapshot();
  close(b.angularVelocity[1], -flightConfig.turnRate);
  assert.ok(a.angularVelocity[1] < 0 && a.angularVelocity[1] > b.angularVelocity[1]);
  assert.ok(a.forward[0] > 0 && a.forward[1] > 0 && a.quaternion[2] > 0);
  assisted.advance(dt);
  manual.advance(dt, () => ({assist:false}));
  assert.ok(assisted.snapshot().forward[0] > a.forward[0]);
  assert.deepEqual(manual.snapshot().forward, b.forward);
  assisted.advance(2);
  assert.deepEqual(assisted.snapshot().angularVelocity, [0,0,0]);
  close(speed(assisted.snapshot()), 0);
});

test('engine ramps smoothly, coasts at either speed limit and reverses without residual burn', () => {
  const ship = session();
  const push = () => ({throttle:1});
  ship.advance(1/120, push);
  assert.ok(ship.snapshot().throttle > 0 && ship.snapshot().throttle < .2);
  ship.advance(4, push);
  close(speed(ship.snapshot()), flightConfig.maxSpeed);
  ship.advance(.1, () => ({cruise:true}));
  const boost = ship.snapshot();
  assert.ok(boost.cruise > 0 && boost.cruise < .5);
  assert.ok(speed(boost) > flightConfig.maxSpeed);
  ship.advance(4, () => ({cruise:true}));
  const fast = ship.snapshot();
  close(speed(fast), flightConfig.cruiseSpeed);
  ship.advance(.5);
  const coast = ship.snapshot();
  close(coast.throttle, 0);
  close(coast.cruise, 0);
  close(speed(coast), speed(fast));
  close(coast.position[2], fast.position[2] - .5 * speed(fast));
  ship.advance(.1, push);
  close(speed(ship.snapshot()), speed(fast));
  ship.advance(1/120, () => ({cruise:true, throttle:-1}));
  assert.ok(ship.snapshot().throttle < 0 && speed(ship.snapshot()) < speed(fast));
});

test('vector braking cancels lateral drift without overshoot and can hold against gravity', () => {
  const ship = session({velocity:[3,4,0], brakeAccel:10});
  const brake = () => ({brake:true, cruise:true, throttle:1});
  ship.advance(.2, brake);
  const slowing = ship.snapshot();
  assert.ok(slowing.braking);
  close(slowing.throttle, 0);
  close(slowing.cruise, 0);
  close(slowing.velocity[0], 1.8);
  close(slowing.velocity[1], 2.4);
  ship.advance(.8, brake);
  const rest = ship.snapshot();
  close(speed(rest), 0);
  close(Math.hypot(...rest.position), 1.25);
  ship.advance(.5);
  assert.deepEqual(ship.snapshot().position, rest.position);
  const hover = session({bodies:[{position:[0,-5,0], mu:25}]});
  hover.advance(1, brake);
  assert.deepEqual(hover.snapshot().position, [0,0,0]);
  hover.advance(.1);
  assert.ok(hover.snapshot().velocity[1] < 0);
});

test('ballistic trail samples the actual curved path and stops before capture', () => {
  const orbit = session({position:[10,0,0], velocity:[0,0,-2], bodies:[{position:[0,0,0],mu:40}]});
  orbit.advance(.003);
  const atStart = orbit.snapshot();
  const vertices = new Float64Array(17*3);
  assert.equal(orbit.trajectory(vertices, 8), 17);
  assert.deepEqual(orbit.snapshot(), atStart);
  for (let i = 0; i < 17; ++i) {
    const expected = orbit.predict(i/2).position;
    for (let j = 0; j < 3; j++) close(vertices[3*i+j], expected[j]);
  }
  assert.ok(vertices[48] < 0 && vertices[50] < -9.9);
  orbit.advance(8);
  assert.deepEqual(orbit.snapshot().position, [...vertices.slice(-3)]);
  const fall = session({velocity:[0,0,-4], bodies:[{position:[0,0,-6],radius:1}]});
  const result = new Float32Array(31*3);
  const n = fall.trajectory(result, 3);
  assert.equal(n, 13);
  close(result[n*3-1], -4.8, 1e-6);
  assert.equal(fall.snapshot().recoveries, 0);
  assert.equal(fall.trajectory(result, 0), 1);
  assert.equal(fall.trajectory(new Float32Array(2)), 0);
  assert.throws(() => fall.trajectory(result, -1), RangeError);
});

test('long circular orbit and three-axis turns conserve speed, radius and unit orientation', () => {
  const ship = session({position:[10,0,0], velocity:[0,0,-2], bodies:[{position:[0,0,0],mu:40}]});
  const turn = {roll:.42, yaw:.65, pitch:-.3};
  const command = () => turn;
  for (let n = 0; n < 64; ++n) {
    ship.advance(10*Math.PI, command);
    const s = ship.snapshot();
    close(speed(s), 2, 1e-4);
    close(Math.hypot(...s.position), 10, 1e-4);
    close(Math.hypot(...s.forward), 1);
    close(Math.hypot(...s.quaternion), 1);
  }
});

test('reused snapshots stay detached, journal updates and recovery clears engine and angular velocity', () => {
  const ship = createFlightSession({...flightConfig, bodies});
  const frame = ship.snapshot();
  const initial = ship.snapshot();
  const position = frame.position;
  position[0] = 99;
  frame.angularVelocity[0] = 10;
  assert.deepEqual(ship.snapshot(), initial);
  ship.advance(1, () => ({scan:true}));
  assert.equal(ship.snapshot(frame), frame);
  assert.equal(position, frame.position);
  assert.deepEqual(frame.discoveries, ['belt']);
  assert.equal(frame.records.length, 1);
  frame.records[0].position[0] = 99;
  assert.notEqual(ship.snapshot().records[0].position[0], 99);
  ship.advance(1, () => ({cruise:true, roll:1, yaw:1}));
  ship.recover();
  const reset = ship.snapshot();
  for (const key of ['position','velocity','quaternion','angularVelocity','throttle','cruise','braking']) {
    assert.deepEqual(reset[key], initial[key]);
  }
  assert.equal(reset.recoveries, 1);
  assert.deepEqual(reset.discoveries, ['belt']);
});

test('mixed cruise, reverse, braking and assistance changes are invariant at 30/60/120 Hz', () => {
  const input = tick => ({
    assist:tick < 250 || tick > 413, yaw:tick < 50 ? .4 : -.1,
    pitch:tick < 670 ? -.08 : .32, roll:.2,
    cruise:tick < 483, throttle:tick >= 483 && tick < 600 ? -1 : 0,
    brake:tick >= 615 && tick < 689,
  });
  const replay = rate => {
    const ship = createFlightSession({...flightConfig, bodies});
    const expected = ship.predict(8, input);
    for (let i = 0; i < rate * 8; ++i) ship.advance(1/rate, input);
    assert.deepEqual(ship.snapshot(), expected);
    return ship.snapshot();
  };
  const state = replay(120);
  assert.equal(state.tick, 960);
  assert.equal(state.recoveries, 0);
  assert.deepEqual(replay(60), state);
  assert.deepEqual(replay(30), state);
});

test('A / continuous free flight supports different orders and a distant first scan without recovery', () => {
  const bodies=legacyBodies;
  const scan = {scan:true}, brake = {brake:true}, push = {throttle:1};
  const routes = [
    {ids:['blue','hole','belt'], legs:[
      [.5,{yaw:-1}], [1,scan], [.5,{yaw:1}], [1.8,push], [1,scan],
      [.8,brake], [.5,{pitch:-1}], [1,scan],
    ]},
    {ids:['belt','hole','blue'], legs:[
      [1,scan], [1.8,push], [1,scan], [.8,brake], [.9,{yaw:-1}], [1,scan],
    ]},
    {ids:['rings'], legs:[
      [.5,{yaw:1}], [.2,{pitch:1}], [.5,{}], [5.6,{cruise:true}], [2.6,brake], [1,scan],
    ]},
  ];
  for (const {ids,legs} of routes) {
    const fly = rate => {
      const ship = createFlightSession({...flightConfig, bodies});
      ship.advance(.1);
      for (const [seconds, command] of legs) {
        for (let i = 0; i < Math.round(seconds * rate); ++i) ship.advance(1/rate, () => command);
      }
      const s = ship.snapshot();
      assert.deepEqual(s.records.map(r => r.id), ids);
      assert.equal(s.recoveries, 0);
      return s;
    };
    const expected = fly(120);
    assert.deepEqual(fly(60), expected);
    assert.deepEqual(fly(30), expected);
  }
});


test('B1 / continuous free flight supports different orders and a distant first scan without recovery', () => {
  for (const {ids,keys} of itineraries) {
    const fly = rate => {
      const ship = createFlightSession({...flightConfig, bodies});
      ship.advance(.1);
      let aim=null;
      for (const [key,frames] of keys) {
        if(key.startsWith('@')) {
          const b=bodies.find(b=>b.id===key.slice(1));
          const p=ship.snapshot().position, delta=b.position.map((v,i)=>v-p[i]);
          aim=delta.map(v=>v/Math.hypot(...delta));
        }
        const command={mode:'guided',aim,cruise:key==='Shift',throttle:Number(key==='Shift'),
          brake:key==='x',scan:key==='f',yaw:key==='ArrowLeft'?-1:0};
        for (let i=0;i<frames*rate/10;i++) ship.advance(1/rate,()=>command);
      }
      const s = ship.snapshot();
      assert.deepEqual(s.records.map(r => r.id), ids.split(','));
      assert.equal(s.recoveries, 0);
      return s;
    };
    const expected = fly(120);
    assert.deepEqual(fly(60), expected);
    assert.deepEqual(fly(30), expected);
  }
});
