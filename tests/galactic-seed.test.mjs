import test from 'node:test';
import assert from 'node:assert/strict';
import {capability,flightGalaxy,flightSystems,galaxy,generateSector,sector,systemAt,systems} from '../src/catalog.mjs';
import {generateSector as generateForLayout} from '../src/galactic-seed.mjs';
import {blocker} from '../src/cruise.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createOrbitComputer} from '../src/orbit.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {legacyBodies} from './fixtures.mjs';

const delta=(p,q)=>p.map((x,i)=>x-q[i]);
const norm=v=>Math.hypot(...v);
const dot=(p,q)=>p.reduce((sum,x,i)=>sum+x*q[i],0);

test('the published seed has stable addresses independent of call order and leaves B1 intact',()=>{
  assert.equal(sector.seed,0x41535452);
  assert.equal(flightSystems.length,16);
  assert.equal(flightGalaxy.length,59);
  assert.deepEqual(flightSystems.slice(0,4),systems);
  assert.deepEqual(flightGalaxy.slice(0,18),galaxy);
  assert.deepEqual(flightGalaxy.slice(0,54),[...galaxy,...sector.bodies]);
  assert.deepEqual(flightGalaxy.slice(54,57).map(b=>b.id),['kiln','rime','shoal']);
  assert.equal(flightGalaxy[57].id,'gold');
  assert.equal(flightGalaxy[58].id,'diamond');
  assert.equal(new Set(flightGalaxy.map(b=>b.id)).size,59);
  assert.equal(new Set(flightGalaxy.map(b=>b.name)).size,59);
  const other=generateSector(0);
  assert.notDeepEqual(other.systems.map(s=>s.position),sector.systems.map(s=>s.position));
  assert.notDeepEqual(other.bodies.map(b=>b.name),sector.bodies.map(b=>b.name));
  assert.notDeepEqual(other.systems.map(s=>s.planets.length),sector.systems.map(s=>s.planets.length));
  const replay=generateSector(sector.seed);
  assert.deepEqual(replay,sector);
  assert.deepEqual(generateSector(),sector);
  assert.notEqual(replay.systems[0].position,sector.systems[0].position);
  assert.notEqual(replay.bodies[1].axis,sector.bodies[1].axis);
  assert.deepEqual(sector.systems[0].position,[7038,747,-1496]);
  assert.deepEqual(sector.bodies[1].position,[6992,769,-1485]);
  for(const seed of [-1,0x100000000,2.5,'3',Infinity,NaN,null])assert.throws(()=>generateSector(seed),RangeError);
});

test('three spiral arms contain four distance tiers and 24 individually illuminated giants',()=>{
  for(const seed of [sector.seed,0,1,0xffffffff,0x80000000,123457]){
    const {systems:ports,bodies}=generateSector(seed);
    const byId=new Map(bodies.map(b=>[b.id,b]));
    assert.equal(ports.length,12);
    assert.equal(new Set(ports.map(p=>p.spectral)).size,6);
    assert.deepEqual(ports.map(s=>s.planets.length).sort(),[1,1,1,1,2,2,2,2,3,3,3,3]);
    assert.equal(byId.size,36);
    for(const [index,s] of ports.entries()){
      assert.equal(s.id,'gx'+String(index+1).padStart(2,'0'));
      assert.equal(s.arm,index%3);
      assert.equal(s.index,index);
      assert.ok(s.generated&&s.temperature>=2900&&s.temperature<=16200);
      assert.equal(s.planet,s.planets[0]);
      assert.ok(norm(s.position)>7000&&norm(s.position)<14500);
      if(index>=3)assert.ok(norm(s.position)>norm(ports[index-3].position));
      const star=byId.get(s.id);
      assert.equal(star.kind,'star');
      assert.equal(star.temperature,s.temperature);
      assert.equal(star.spectral,s.spectral);
      assert.equal(star.color,s.color);
      for(const id of [s.id,...s.planets]){
        const b=byId.get(id);
        assert.equal(b.system,s.id);
        assert.ok(b.generated&&b.mu>0&&b.radius>0&&b.note&&b.phenomenon);
        assert.match(b.color,/^#[a-f0-9]{6}$/);
        const eye=delta(s.position,b.position);
        assert.ok(norm(eye)>b.radius+30&&norm(eye)<200);
        if(seed===sector.seed)assert.equal(systemAt(b.position).id,s.id);
        if(id===s.id)continue;
        if(id===s.planet)assert.ok(norm(eye)<=b.scanRange);
        assert.equal(b.kind,'giant');
        assert.equal(b.lightFrom,s.id);
        assert.equal(capability(b).orbit,true);
        assert.equal(capability(b).surface,null);
        assert.equal(b.axis.length,3);
        assert.ok(b.axis.every(Number.isFinite)&&norm(b.axis)>0);
        assert.deepEqual(b.rings,b.ring?[1.27,2.36]:undefined);
        const light=delta(star.position,b.position);
        assert.ok(dot(eye,light)>=0,'illuminated face visible on arrival');
        assert.equal(blocker(bodies.filter(o=>o!==b),s.position,...delta(b.position,s.position),6),'');
      }
    }
  }
});

function checkCorridors(ports,bodies,outerOnly=false){
  let checked=0;
  // Virtual spheres exercise the same swept-line test as actual transit.
  // Entering a third system would otherwise silently add a discovery.
  const zones=ports.filter(s=>s.id!=='home').map(s=>({...s,radius:600}));
  for(const from of ports)for(const to of ports){
    if(from===to||outerOnly&&!(from.generated||to.generated))continue;
    const leg=delta(to.position,from.position),label=from.id+' to '+to.id;
    assert.equal(blocker(bodies,from.position,...leg,6),'',label);
    const unrelated=zones.filter(z=>z.id!==from.id&&z.id!==to.id);
    assert.equal(blocker(unrelated,from.position,...leg,0),'',label);
    checked++;
  }
  return checked;
}
test('all 240 directed corridors avoid solids and unrelated discovery spheres',()=>{
  assert.equal(checkCorridors(flightSystems,flightGalaxy),240);
});

test('alternate seeds and the compact historical chart keep every outer approach clear',()=>{
  const compact=[...legacyBodies,...galaxy.filter(b=>b.system)];
  for(const seed of [sector.seed,734191152,0xffffffff,0,1]){
    for(const local of [galaxy,compact]){
      const map=generateForLayout(seed,systems,local);
      assert.equal(checkCorridors([...systems,...map.systems],[...local,...map.bodies],true),228);
    }
  }
});

test('all 24 planets capture an unmodified flight session from their system berth',()=>{
  const computer=createOrbitComputer(flightGalaxy);
  let captures=0;
  for(const s of sector.systems)for(const id of s.planets){
    const sim=createFlightSession({...flightConfig,bodies:flightGalaxy,position:s.position,velocity:[0,0,0]});
    const maneuver={kind:'orbit',id,height:4,direction:1};
    const command={mode:'explore',maneuver};
    sim.advance(22,()=>command);
    const arrival=sim.snapshot(),orbit=computer.read(arrival,maneuver);
    assert.equal(arrival.recoveries,0,id);
    assert.equal(arrival.landed,null,id);
    assert.equal(systemAt(arrival.position),s);
    assert.ok(!orbit.blocked&&orbit.stable,id);
    assert.ok(Math.abs(orbit.altitude-4)<.05,id);
    captures++;
  }
  assert.equal(captures,24);
});
