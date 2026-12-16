import test from 'node:test';
import assert from 'node:assert/strict';
import {satellites,flightGalaxy,systemAt,localTargets,sector,capability,flightSystems,layoutId} from '../src/catalog.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createOrbitComputer} from '../src/orbit.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch} from '../src/research.mjs';

const legacy=flightGalaxy.filter(b=>!b.satellite);
const flight=(position,bodies=flightGalaxy)=>createFlightSession({...flightConfig,bodies,position,velocity:[0,0,0]});
test('new companions extend only five local destinations without changing gas giant access',()=>{
  assert.equal(legacy.length,54);
  assert.equal(flightSystems.length,16);
  assert.deepEqual(satellites.map(b=>b.id),['kiln','rime','shoal','gold','diamond']);
  for(const [i,s] of sector.systems.entries()){
    const b=satellites[i];
    assert.deepEqual(localTargets(s),b?[...s.planets,b.id]:s.planets);
    if(!b)continue;
    assert.equal(systemAt(b.position).id,s.id);
    assert.equal(s.planets[0],b.parent);
    assert.equal(capability(legacy.find(x=>x.id===b.parent)).hazard,'pressure');
    assert.equal(capability(b).surface,i===1?'ice':'rock');
  }
});

test('remote companions leave the 120 Hz home trajectory unchanged',()=>{
  const current=flight([0,0,0]),previous=flight([0,0,0],legacy);
  const input=()=>({mode:'explore',throttle:.2});
  for(let i=0;i<6;i++){
    for(const flight of [current,previous])flight.advance(2,input);
    for(const key of ['position','velocity','tick'])assert.deepEqual(current.snapshot()[key],previous.snapshot()[key]);
  }
  assert.equal(current.snapshot().tick,1440);
  assert.ok(current.snapshot().position[2]<-20);
  assert.equal(current.snapshot().recoveries,0);
});

for(const b of satellites){
  const host=systemAt(b.position);
  test(b.id+' is revealed only in the visited system on restoring an existing arrival',()=>{
    const db=new Map();
    const store=()=>({getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v)});
    const open=()=>createResearch(createDiscovery(flightGalaxy,store),store);
    const before=open();
    assert.ok(!before.sky.known(b.id));
    db.set('astra:arrivals:1:'+layoutId+':'+host.id,JSON.stringify(host.position));
    const after=open();
    for(const moon of satellites)assert.equal(after.sky.known(moon.id),moon===b);
    assert.equal(after.balance,before.balance);
    assert.equal(after.balance,0);
  });
  test(b.id+' supports both orbit directions at all presets from the arrival port',()=>{
    for(const height of [1,4,12])for(const direction of [-1,1]){
      const session=flight(host.position),maneuver={kind:'orbit',height,direction,id:b.id};
      session.advance(32,()=>({mode:'explore',maneuver}));
      const state=session.snapshot(),result=createOrbitComputer(flightGalaxy).read(state,maneuver);
      assert.equal(state.recoveries,0);
      assert.ok(!state.landed);
      assert.ok(result.stable);
      assert.ok(Math.abs(result.altitude-height)<.05);
    }
  });
}
