import test from 'node:test';
import assert from 'node:assert/strict';
import {galaxy,systems} from '../src/catalog.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {contactRadius,contactCeiling} from '../src/recovery.mjs';
import {reliefHeight,reliefLimit,reliefNormal,terrainKind,allTerrainSites,terrainSites} from '../src/relief.mjs';
import {fieldSite,remoteFieldSites,gloamFieldSites,allFieldSites,fieldSites,pairReward,siteForecast} from '../src/field-research.mjs';
import {createRover,roverConfig,surfaceNormal,surfaceRegion} from '../src/rover.mjs';
import {createFieldGuide,groundDistance} from '../src/field-guide.mjs';
import {createSurfaceLab} from '../src/surface-lab.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch} from '../src/research.mjs';

const store=()=>{
  const data=new Map();
  return ()=>({getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)});
};
const dot=(n,m)=>n[0]*m[0]+n[1]*m[1]+n[2]*m[2];
const advance=(car,seconds,cmd)=>{
  for(let i=0;i<Math.round(seconds*flightConfig.stepHz);i++)car.step(cmd);
};
const flight=options=>createFlightSession({...flightConfig,bodies:galaxy,...options});
function rollout(ship,db,research){
  const car=createRover(galaxy,db,research);
  assert.ok(car.deploy(ship));
  advance(car,roverConfig.transferSeconds);
  assert.equal(car.state.phase,'drive');
  return car;
}

test('all 39 sites retain nine home entries, six workshop resources and nine dust belt resources before the satellites',()=>{
  assert.deepEqual(allTerrainSites.slice(0,9),terrainSites);
  assert.deepEqual(allFieldSites.slice(0,9),fieldSites);
  assert.equal(remoteFieldSites.length,6);
  assert.equal(gloamFieldSites.length,9);
  assert.deepEqual(allFieldSites.slice(9,15),remoteFieldSites);
  assert.deepEqual(allFieldSites.slice(15,24),gloamFieldSites);
  assert.deepEqual(allFieldSites.slice(36).map(s=>s.key),['diamond:2','diamond:3','diamond:4']);
  assert.equal(new Set(allFieldSites.map(s=>s.resource)).size,39);
  assert.equal(new Set(allFieldSites.map(s=>s.key)).size,39);
  for(const site of [...remoteFieldSites,...gloamFieldSites]){
    assert.equal(site.code,'');
    assert.equal(terrainKind(site.id,site.normal),site.kind);
    assert.equal(fieldSite(site.id,site.normal),site);
    assert.ok(siteForecast(site).high<=reliefLimit(site.id));
    if(site.kind===2)assert.ok(siteForecast(site).maxSlope<5);
  }
});

for(const port of systems.filter(s=>s.id==='cinder'||s.id==='frost')){
  const id=port.planet,b=galaxy.find(t=>t.id===id);
  const sites=remoteFieldSites.filter(s=>s.id===id);
  test(id+' has a continuous relief envelope, exposed features and invertible map coordinates',t=>{
    let peak=0,steepest=1,min=Infinity;
    const size=16384;
    for(let i=0;i<size;i++){
      const y=2*(i+.5)/size-1,r=Math.sqrt(1-y*y),a=i*Math.PI*(3-Math.sqrt(5));
      const n=[r*Math.cos(a),y,r*Math.sin(a)];
      const h=reliefHeight(id,n),up=reliefNormal(id,n);
      assert.ok(h>0&&h<=reliefLimit(id));
      assert.ok(contactRadius(b,n)<=contactCeiling(b));
      assert.ok(Math.abs(Math.hypot(...up)-1)<1e-10);
      steepest=Math.min(steepest,dot(n,up));
      peak=Math.max(peak,h);
      min=Math.min(min,h);
      if(!(i%127)){
        const point=surfaceRegion(id,n);
        assert.equal(point.zone,terrainKind(id,n));
        assert.ok(dot(n,surfaceNormal(id,point.lat,point.lon))>1-1e-12);
      }
    }
    assert.ok(peak-min>.32);
    assert.ok(steepest>.5&&steepest<.91);
    t.diagnostic(JSON.stringify({min,peak,maxSlope:Math.acos(steepest)*180/Math.PI}));
  });

  test(id+' lands from the interstellar approach, transfers to each named site and restores its real altitude',()=>{
    const sim=flight({position:[...port.position],velocity:[0,0,0]});
    for(const site of sites){
      const prev=sim.snapshot();
      const maneuver={kind:'land',id,site:site.normal,height:4,direction:1};
      if(prev.landed)maneuver.from=prev.position.slice();
      sim.advance(32,()=>({mode:'guided',burn:true,maneuver}));
      const ship=sim.snapshot();
      assert.equal(ship.recoveries,0);
      assert.equal(ship.landed,id);
      assert.equal(ship.contact.kind,'land');
      const vec=ship.position.map((v,i)=>v-b.position[i]),r=Math.hypot(...vec),n=vec.map(v=>v/r);
      assert.ok(groundDistance(id,n,site.normal)<.002,site.name);
      assert.ok(Math.abs(contactRadius(b,n)-r)<1e-7);
      const landed=sim.safeAnchors().find(a=>a.kind==='landed'&&groundDistance(id,a.normal,n)<.001);
      assert.ok(landed);
      const restored=flight({anchors:[landed]});
      assert.ok(restored.recoverRecent());
      assert.equal(restored.snapshot().landed,id);
      // Reprojecting onto the geodetic normal can round one coordinate
      // by a few ulps at 3,000 u. Check both absolute distance and support.
      const p=restored.snapshot().position;
      assert.ok(Math.hypot(...p.map((v,i)=>v-landed.position[i]))<1e-10);
      assert.ok(Math.abs(Math.hypot(...p.map((v,i)=>v-b.position[i]))-contactRadius(b,landed.normal))<1e-10);
    }
  });

  test(id+' keeps regional specimens, paired cores and local instrument profiles distinct after reload',async()=>{
    const db=store(),guide=createFieldGuide(db),discovery=createDiscovery(galaxy,db);
    const lab=createResearch(discovery,db);
    const sim=flight({position:[...port.position],velocity:[0,0,0]});
    const samples=[];
    for(const [index,site] of sites.entries()){
      const prev=sim.snapshot(),maneuver={kind:'land',id,site:site.normal,height:4,direction:1};
      if(prev.landed)maneuver.from=prev.position.slice();
      sim.advance(32,()=>({mode:'guided',burn:true,maneuver}));
      const ship=sim.snapshot();
      discovery.land(id,ship);
      const car=rollout(ship,db,lab),s=car.state;
      assert.equal(fieldSite(id,s.normal),site);
      assert.equal(s.terrainKind,site.kind);
      assert.ok(s.tractionHint);
      const line=guide.measure(s);
      assert.equal(line.title,site.name);
      assert.equal(line.profile.length,121);
      assert.ok(line.high-line.low>.1);
      if(index%2)assert.equal(lab.surveyField(line,s.tick).points,0);
      advance(car,1,{scan:true});
      car.step();
      assert.equal(s.progress,0);
      advance(car,2,{scan:true});
      assert.equal(car.samples.length,index+1);
      const specimen=car.samples.at(-1);
      samples.push(specimen);
      assert.notEqual(specimen.material,site.resource);
      assert.equal(discovery.sample(specimen),5);
      assert.equal(s.fieldSample.site,site);
      assert.equal(s.fieldSample.points,index%2?pairReward:0);
      assert.equal(lab.surveyField(line,s.tick).points,index%2?0:pairReward);
      assert.equal(lab.surveyField(line,s.tick).points,0);
      assert.equal(lab.field(site.key).paired,true);
      if(!index){
        assert.ok(await lab.install('S1'));
        assert.ok(await lab.install('V1'));
      }
      const tools=createSurfaceLab(lab);
      assert.ok(tools.toggle(s,'S1'));
      assert.ok(tools.toggle(s,'V1'));
      for(let i=0;i<4*flightConfig.stepHz;i++){
        car.step({drive:1,boost:true});
        tools.step(s);
      }
      assert.ok(s.range>.35);
      assert.ok(s.sonar.done&&s.beacon.done);
      assert.ok(car.recall());
      for(let i=0;i<30*flightConfig.stepHz&&car.state;i++)car.step();
      assert.equal(car.state,null);
    }
    const restored=createResearch(createDiscovery(galaxy,db),db);
    assert.equal(restored.balance,lab.balance);
    assert.equal(restored.fieldPoints,3*pairReward);
    assert.ok(sites.every(t=>restored.field(t.key).paired));
    assert.ok(fieldSites.every(t=>!restored.field(t.key).paired));
    assert.deepEqual(restored.evidence.map(s=>s.tech).sort(),['S1','V1']);
    assert.deepEqual(createFieldGuide(db).entries,guide.entries);
    assert.deepEqual(createRover(galaxy,db).samples,samples);
  });
}
