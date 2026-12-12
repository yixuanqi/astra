import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies,capability} from '../src/catalog.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createOrbitComputer} from '../src/orbit.mjs';
import {contactRadius} from '../src/recovery.mjs';
import {flightConfig,recoveryConfig} from '../src/tuning.mjs';

// Simulated time. Drive the production integrator without resetting its state
// between planets. Browser FPS, heap and GPU lifetime are measured separately.
test('one continuous 20+ minute flight wraps the rescue buffer across six interplanetary incidents',t=>{
  const sim=createFlightSession({...flightConfig,bodies});
  const computer=createOrbitComputer(bodies);
  const s=sim.snapshot(), journal=[], events=[], launches=[];
  const capacity=recoveryConfig.sampleHz*recoveryConfig.historySeconds;
  const dt=.1, frames=seconds=>Math.ceil(seconds/dt);
  const fields=['atmosphere','cloud','aurora','ring','pressure'];
  const peaks=Object.fromEntries(fields.map(key=>[key,0]));
  const norm=v=>Math.hypot(...v);
  const offset=(p,c)=>p.map((x,j)=>x-c[j]);
  let distance=0, top=0, full=0, previous=s.position.slice();
  function frame(command) {
    const tick=s.tick;
    sim.advance(dt,()=>command);
    sim.snapshot(s);
    assert.equal(s.tick,tick+12);
    assert.ok(s.safeSamples>=0 && s.safeSamples<=capacity);
    if (s.safeSamples) {
      assert.ok(s.oldestSafeTick<=s.tick);
      assert.ok(s.tick-s.oldestSafeTick<flightConfig.stepHz*recoveryConfig.historySeconds);
    }
    if (s.safeSamples===capacity) full++;
    for (const v of [s.position,s.velocity,s.angularVelocity,s.engine])
      assert.ok(v.every(Number.isFinite));
    assert.ok(Math.abs(norm(s.quaternion)-1)<1e-10 && Math.abs(norm(s.forward)-1)<1e-10);
    assert.ok(Object.values(s.environment).every(Number.isFinite));
    for (const key of fields) peaks[key]=Math.max(peaks[key],s.environment[key]);
    for (const body of bodies) {
      if (body.radius>0) assert.ok(norm(offset(s.position,body.position))>=contactRadius(body)-1e-8);
    }
    top=Math.max(top,norm(s.velocity));
    assert.ok(top<=flightConfig.cruiseSpeed+1e-8);
    if (s.recoveries===events.length) {
      const step=norm(offset(s.position,previous));
      assert.ok(step<=flightConfig.cruiseSpeed*dt+1e-8);
      distance+=step;
    } else {
      assert.equal(s.recoveries,events.length+1);
      assert.equal(s.contact.source,s.contact.kind==='pressure'?'local':'trail');
      if (s.contact.source==='trail') {
        assert.ok(s.contact.sampleTick<=s.contact.tick-3*flightConfig.stepHz);
        assert.ok(s.contact.tick-s.contact.sampleTick<flightConfig.stepHz*recoveryConfig.historySeconds);
      }
      assert.equal(s.recoveryFailed,false);
      assert.equal(s.inputEpoch,events.length+1);
      assert.ok(s.contact.trials<=6);
      assert.deepEqual(s.engine,[0,0,0]);
      events.push([s.contact.id,s.contact.kind]);
    }
    previous=s.position.slice();
    // Compare fresh detached records as well as the frame's incremental copy.
    if (s.records.length!==journal.length) {
      assert.equal(s.records.length,journal.length+1);
      journal.push(structuredClone(s.records.at(-1)));
    }
    if (s.tick%flightConfig.stepHz===0) assert.deepEqual(sim.snapshot().records,journal);
  }
  function until(predicate,command,seconds,label) {
    for (let i=0;i<frames(seconds) && !predicate();i++) frame(command);
    assert.ok(predicate(),label+' at tick '+s.tick+' near '+s.position);
  }
  until(()=>s.discoveries.includes('belt'),{scan:true},1,'initial scan');
  const route=['blue','drift','rings','blue','drift','rings'];
  for (const [i,id] of route.entries()) {
    const body=bodies.find(b=>b.id===id);
    const maneuver={id,kind:'orbit',height:4,direction:i%2?1:-1};
    const pilot={mode:'explore',maneuver};
    const orbital=()=>computer.read(s,maneuver);
    // Wait for the natural orbit to clear the departing planet's limb.
    until(()=>!orbital().blocked,{},180,'line of sight to '+id);
    until(()=>orbital().stable,pilot,75,'arrival at '+id);
    assert.equal(events.length,i);
    for (let j=0;j<frames(5);j++) {
      frame({mode:'manual',aim:offset(body.position,s.position),scan:true});
    }
    assert.ok(s.discoveries.includes(id));
    if (id==='drift') {
      // Incline the orbital plane before descending toward the polar lights.
      for (let k=0;k<frames(4);k++) frame({mode:'manual',aim:body.axis});
      for (let k=0;k<3;k++) frame({mode:'manual',throttle:1});
      maneuver.height=1;
      until(()=>orbital().stable,pilot,8,'aurora pass');
      const period=2*Math.PI*Math.sqrt((body.radius+1)**3/body.mu);
      for(let k=0;k<frames(period);k++) frame({});
      assert.equal(orbital().stable,true);
      maneuver.height=4;
    }
    if (capability(body).surface) {
      maneuver.kind='land';
      until(()=>s.landed===id,pilot,8,'touchdown on '+id);
      assert.equal(s.contact.kind,'land');
      const touchdown=s.contact.tick;
      const speed=Math.hypot(s.contact.normalSpeed,s.contact.tangentSpeed);
      assert.ok(speed<flightConfig.touchdownSpeed);
      const pad=s.position.slice();
      for (let j=0;j<frames(2);j++) frame({});
      assert.deepEqual(s.position,pad);
      assert.deepEqual(s.velocity,[0,0,0]);
      maneuver.kind='launch';
      frame(pilot);
      assert.ok(!s.landed && s.piloting && orbital().radial>0);
      const lift=s.tick;
      until(()=>orbital().stable,pilot,8,'liftoff from '+id);
      assert.ok(Math.abs(orbital().altitude-4)<.05);
      launches.push({id,touchdown,speed,lift,stable:s.tick});
    }
    for (let j=0;j<frames(180);j++) {
      frame({});
      assert.ok(orbital().stable,id+' orbit unstable at '+s.tick);
    }
    assert.equal(s.safeSamples,capacity);
    for (let j=0;j<frames(4);j++) frame({mode:'guided',aim:offset(body.position,s.position)});
    until(()=>s.recoveries===i+1,{mode:'guided',cruise:true},3,'contact with '+id);
    assert.deepEqual(events[i],[id,id==='rings'?'pressure':'impact']);
    const before=sim.snapshot();
    const coast=sim.predict(recoveryConfig.forecastSeconds);
    const samples=frames(recoveryConfig.forecastSeconds)+1;
    const path=new Float64Array(samples*3);
    assert.equal(sim.trajectory(path,recoveryConfig.forecastSeconds),samples);
    assert.deepEqual(sim.snapshot(),before);
    for (let j=0;j<frames(recoveryConfig.forecastSeconds);j++) {
      frame({});
      assert.equal(s.recoveries,i+1);
      assert.deepEqual(s.engine,[0,0,0]);
      assert.deepEqual(s.position,[...path.subarray(3*j+3,3*j+6)]);
    }
    assert.deepEqual(sim.snapshot(),coast);
    // Pressure rescue returns to the upper atmosphere, outside a stable
    // orbit. Burn outward before waiting for the next line of sight.
    if(id==='rings') until(()=>orbital().stable,pilot,8,'exit gas giant');
  }
  assert.ok(s.tick>=1200*flightConfig.stepHz);
  const centres=[[0,0,0],...route.map(id=>bodies.find(b=>b.id===id).position)];
  let minimum=0;
  for(let i=1;i<centres.length;i++) minimum+=norm(offset(centres[i],centres[i-1]))-30;
  assert.ok(distance>minimum && top>=23.9 && full>3000);
  for (const key of fields) assert.ok(peaks[key]>.05,key+' not observed '+JSON.stringify(peaks));
  assert.deepEqual(sim.snapshot().records,journal);
  assert.deepEqual(journal.map(r=>r.id),['belt','blue','drift','rings']);
  assert.equal(launches.length,4);
  t.diagnostic(JSON.stringify({ticks:s.tick,seconds:s.tick/flightConfig.stepHz,distance,top,full,peaks,events,launches}));
});
