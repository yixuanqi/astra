import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {layoutId,sector,flightSystems,flightGalaxy,localTargets,capability} from '../src/catalog.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {allFieldSites} from '../src/field-research.mjs';
import {surfaceRegion} from '../src/rover.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig} from '../src/tuning.mjs';

// Captured from the unmodified src/ at the commit named in the fixture.
// Only real-valued measurements have a tolerance (fixture stores 9 decimals).
const old=JSON.parse(readFileSync(new URL('./fixtures/v0242-flight.json',import.meta.url),'utf8'));
function close(actual,expected,where){
  assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<=1e-7,
    where+' expected '+expected+', got '+actual);
}
function vector(actual,expected,where){
  assert.equal(actual.length,expected.length,where);
  expected.forEach((v,i)=>close(actual[i],v,where+'['+i+']'));
}

test('W1: v0.24.2 ports, target order, identifiers and physical parameters',()=>{
  assert.equal(layoutId,old.layoutId);
  assert.equal(sector.seed,old.seed);
  const additions=id=>({gx04:['gold'],gx05:['diamond']})[id]??[];
  assert.deepEqual(flightSystems.map(s=>[s.id,s.position,s.planet,s.planets,localTargets(s)]),
    old.systems.map(([id,p,planet,planets,local])=>[id,p,planet,planets,[...local,...additions(id)]]));
  const discovery=createDiscovery(flightGalaxy,()=>null,{});
  assert.deepEqual(flightGalaxy.map(b=>b.id),[...old.bodies.map(([id])=>id),'gold','diamond']);
  for(const [id,code,name,kind,system,parent,light,axis,position,radius,mu,range,orbit,surface,hazard] of old.bodies){
    const b=flightGalaxy.find(b=>b.id===id),c=capability(b);
    assert.deepEqual([discovery.code(id),b.name,b.kind,b.system??null,b.parent??null,b.lightFrom??null],
      [code,name,kind,system,parent,light],id);
    vector(b.axis??[],axis??[],id+' axis');
    assert.deepEqual([b.position,b.radius,b.mu,b.scanRange,c.orbit,c.surface,c.hazard],
      [position,radius,mu,range,orbit,surface,hazard],id);
  }
});

test('W1: v0.24.2 landmarks retain their normals, terrain and sample properties',()=>{
  assert.equal(allFieldSites.length,old.sites.length+6);
  assert.deepEqual(allFieldSites.filter(s=>s.id==='gold').map(s=>s.key),['gold:2','gold:3','gold:4']);
  assert.deepEqual(allFieldSites.filter(s=>s.id==='diamond').map(s=>s.key),['diamond:2','diamond:3','diamond:4']);
  for(const [key,code,name,resource,normal,value,zone,water,site,material,metrics] of old.sites){
    const point=allFieldSites.find(s=>s.key===key);
    assert.ok(point,key);
    assert.equal(point.id+':'+point.kind,key);
    assert.deepEqual([point.code,point.name,point.resource],[code,name,resource],key);
    vector(point.normal,normal,key+' normal');
    const region=surfaceRegion(point.id,point.normal);
    assert.deepEqual([region.zone,region.water,region.site,region.material],[zone,water,site,material],key);
    close(region.value,value,key+' terrain');
    for(const [metric,v] of Object.entries(metrics))close(region[metric],v,key+' '+metric);
  }
});

function checkPose(s,[tick,position,velocity]){
  assert.equal(s.tick,tick);
  vector(s.position,position,'position at tick '+tick);
  vector(s.velocity,velocity,'velocity at tick '+tick);
}

for(const route of old.flights){
  test('W1: replay v0.24.2 approach, scans, landing and rescue at '+route.site,()=>{
    assert.equal(flightConfig.stepHz,old.stepHz);
    const {id,site,start,frames,scans,land,contact,rescue}=route;
    const target=allFieldSites.find(s=>s.id===id&&s.key===site);
    const sim=createFlightSession({...flightConfig,bodies:flightGalaxy,position:start.slice(),velocity:[0,0,0]});
    const maneuver={kind:'land',id,site:target.normal,height:4,direction:1};
    const input={mode:'guided',burn:true,scan:true,maneuver};
    let tick=0;
    function flyTo(next){
      sim.advance((next-tick)/old.stepHz,()=>input);
      tick=next;
      return sim.snapshot();
    }
    for(const frame of frames)checkPose(flyTo(frame[0]),frame);
    const [source,recoveries,...pose]=rescue;
    const s=flyTo(pose[0]);
    assert.deepEqual(s.records.map(r=>[r.tick,r.id]),scans);
    assert.equal(s.landed,id);
    assert.equal(s.recoveries,0);
    assert.equal(s.contact.tick,land);
    assert.equal(s.contact.kind,contact[0]);
    close(s.contact.normalSpeed,contact[1],'touchdown normal speed');
    close(s.contact.tangentSpeed,contact[2],'touchdown tangent speed');
    // The earlier satellite touchdowns have a recent safe point. Blue still
    // needs the spawn fallback at the same absolute recovery tick.
    assert.equal(sim.recoverRecent(),source!=='spawn');
    if(source==='spawn')assert.ok(sim.recover());
    const restored=sim.snapshot();
    assert.equal(restored.contact.source,source);
    assert.equal(restored.recoveries,recoveries);
    checkPose(restored,pose);
  });
}
