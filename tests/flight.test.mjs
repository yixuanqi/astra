import test from 'node:test';
import assert from 'node:assert/strict';
import {createFlightSession} from '../src/flight.mjs';
import {verifyFlight} from '../tools/flight-contract.mjs';

const star = {id:'star', position:[0,0,-18], radius:3, scanRange:25, mu:4};
const scan = () => ({scan:true});

test('production simulation satisfies flight contract', () => verifyFlight(createFlightSession));

test('right yaw, right bank, inverse thrust and thrust limiter', () => {
  const ship = createFlightSession({maxSpeed:2});
  ship.advance(1, () => ({throttle:-1}));
  assert.deepEqual(ship.snapshot().velocity,[0,0,2]);
  ship.advance(1, () => ({yaw:1}));
  assert.ok(ship.snapshot().forward[0] > .9);
  ship.recover();
  ship.advance(1, () => ({roll:1}));
  assert.ok(ship.snapshot().quaternion[2] < 0);
  assert.equal(ship.snapshot().forward[2],-1);
});

test('coasting orbit conserves radius over one full period', () => {
  const ship = createFlightSession({
    bodies:[{position:[0,0,0],mu:40}], position:[10,0,0], velocity:[0,0,-2],
  });
  ship.advance(10*Math.PI);
  const {position,velocity} = ship.snapshot();
  assert.ok(Math.abs(Math.hypot(...position) - 10) < 1e-4);
  assert.ok(Math.abs(Math.hypot(...velocity) - 2) < 1e-4);
  assert.ok(position[0] > 9.99);
});

test('manual recovery and swept capture retain discoveries and monotonic time', () => {
  const ship = createFlightSession({
    bodies:[{id:'core',position:[0,0,-5],radius:1}], velocity:[0,0,-1200], discoveries:['star'],
  });
  ship.advance(1/120);
  const state = ship.snapshot();
  assert.equal(state.recoveries,1);
  assert.equal(state.tick,1);
  assert.deepEqual(state.position,[0,0,0]);
  assert.deepEqual(state.discoveries,['star']);
  ship.recover();
  assert.equal(ship.snapshot().tick,1);
  assert.equal(ship.snapshot().recoveries,2);
  const nearMiss = createFlightSession({
    bodies:[{position:[1.01,0,-5],radius:1}], velocity:[0,0,-1200],
  });
  nearMiss.advance(1/120);
  assert.equal(nearMiss.snapshot().recoveries,0);
});

test('scan needs focus, visibility, proximity and continuous input', () => {
  for (const bodies of [
    [star, {position:[0,0,-10], radius:2}],
    [{...star,position:[0,0,-30]}],
    [{...star,position:[17,0,-5]}],
  ]) {
    const ship = createFlightSession({bodies});
    ship.advance(1,scan);
    assert.equal(ship.snapshot().focusId,null);
    assert.deepEqual(ship.snapshot().discoveries,[]);
  }
  const ship = createFlightSession({bodies:[star]});
  ship.advance(.5,scan);
  assert.equal(ship.snapshot().scanProgress,.625);
  ship.advance(.1);
  assert.equal(ship.snapshot().scanProgress,0);
  ship.advance(.5,scan);
  assert.equal(ship.snapshot().discoveries.length,0);
  ship.advance(.3,scan);
  assert.equal(ship.snapshot().scanProgress,1);
  ship.advance(1,scan);
  assert.deepEqual(ship.snapshot().discoveries,['star']);
  assert.equal(ship.snapshot().records.length,1);
  const loaded = createFlightSession({bodies:[star],records:ship.snapshot().records});
  loaded.advance(2,scan);
  assert.deepEqual(loaded.snapshot().records,ship.snapshot().records);
});

test('targets can be explored in either order, across 30/60/120 Hz', () => {
  const right = {id:'moon', position:[18,0,0], radius:3, scanRange:25};
  const travel = (rate, reverse) => {
    const ship = createFlightSession({
      bodies:[star,right],
      quaternion:reverse ? [0,-Math.SQRT1_2,0,Math.SQRT1_2] : [0,0,0,1],
      turnRate:Math.PI / 2,
    });
    const input = k => (k>=120 && k<240) ? {yaw:reverse?-1:1} : scan();
    for(let f=0;f<rate*3;f++) ship.advance(1/rate,input);
    return ship.snapshot().records;
  };
  for(const reverse of [true,false]){
    const records=travel(120,reverse);
    assert.deepEqual(records.map(r=>r.id),reverse?['moon','star']:['star','moon']);
    assert.deepEqual(records.map(r=>r.tick),[96,336]);
    assert.deepEqual(travel(30,reverse),records);
    assert.deepEqual(travel(60,reverse),records);
  }
});

test('forecast is isolated, paused time does not accumulate', () => {
  const ship = createFlightSession({bodies:[star]});
  const before = ship.snapshot();
  const expected = ship.predict(1,scan);
  assert.deepEqual(ship.snapshot(),before);
  ship.setPaused(true);
  ship.advance(5,scan);
  assert.deepEqual(ship.snapshot(),before);
  ship.setPaused(false);
  ship.advance(1,scan);
  assert.deepEqual(ship.snapshot(),expected);
  const observed = ship.snapshot();
  observed.records[0].position[0] = 123;
  observed.position[2] = 456;
  assert.deepEqual(ship.snapshot(),expected);
});
