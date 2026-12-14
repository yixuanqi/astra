import test from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera} from 'three';
import {galaxy,gloamPlanets,systems} from '../src/catalog.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {contactRadius,contactCeiling} from '../src/recovery.mjs';
import {reliefHeight,reliefLimit,reliefNormal,terrainKind} from '../src/relief.mjs';
import {gloamFieldSites,siteForecast,pairReward} from '../src/field-research.mjs';
import {createFieldGuide,groundDistance} from '../src/field-guide.mjs';
import {createRover,roverConfig,surfaceRegion,surfaceNormal} from '../src/rover.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch} from '../src/research.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {createWorld} from '../src/world.mjs';
import {createTerrain} from '../src/terrain.mjs';

const port=systems.find(s=>s.id==='gloam');
const flight=options=>createFlightSession({...flightConfig,bodies:galaxy,position:[...port.position],velocity:[0,0,0],...options});
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const advance=(car,seconds,input)=>{for(let i=0;i<Math.round(seconds*flightConfig.stepHz);i++)car.step(input)};
function storage(){
  const db=new Map();
  return ()=>({getItem:key=>db.get(key)??null,setItem:(key,value)=>db.set(key,value)});
}

for(const id of gloamPlanets){
  const body=galaxy.find(b=>b.id===id);
  const sites=gloamFieldSites.filter(s=>s.id===id);
  test(id+' has consistent collision heights, gradients and map coordinates over the whole globe',t=>{
    let min=Infinity,max=0,steepest=1;
    const count=16384;
    for(let i=0;i<count;i++){
      const y=2*(i+.5)/count-1,xz=Math.sqrt(1-y*y),a=i*2.399963229728653;
      const n=[xz*Math.cos(a),y,xz*Math.sin(a)];
      const h=reliefHeight(id,n),up=reliefNormal(id,n);
      min=Math.min(min,h);max=Math.max(max,h);steepest=Math.min(steepest,dot(n,up));
      assert.ok(h>0&&h<=reliefLimit(id));
      assert.ok(contactRadius(body,n)<=contactCeiling(body));
      assert.ok(Math.abs(contactRadius(body,n)-contactRadius(body)-h)<1e-12);
      assert.ok(Math.abs(dot(up,up)-1)<1e-10);
      if(i%137===0){
        const r=surfaceRegion(id,n);
        assert.equal(r.zone,terrainKind(id,n,h));
        assert.ok(dot(surfaceNormal(id,r.lat,r.lon),n)>1-1e-12);
        assert.equal(r.water,false);
      }
    }
    t.diagnostic(JSON.stringify({min,max,maxSlope:Math.acos(steepest)*180/Math.PI}));
    assert.ok(max-min>.27);
    assert.ok(steepest>.42&&steepest<.95);
  });
  test(id+' supports three direct approaches, in-world transfers, wheeled sampling and reload',()=>{
    const db=storage(),guide=createFieldGuide(db),d=createDiscovery(galaxy,db);
    const lab=createResearch(d,db),sim=flight(),specimens=[];
    assert.deepEqual(sites.map(s=>s.kind),[2,3,4]);
    for(const site of sites){
      assert.ok(siteForecast(site).maxSlope<5,site.name);
      const goal={kind:'land',id,site:site.normal,height:4,direction:1};
      const land=session=>{
        session.advance(36,()=>({mode:'guided',burn:true,maneuver:goal}));
        const ship=session.snapshot();
        assert.equal(ship.recoveries,0,site.name);
        assert.equal(ship.landed,id,site.name);
        const p=ship.position.map((v,i)=>v-body.position[i]),r=Math.hypot(...p),n=p.map(v=>v/r);
        assert.ok(groundDistance(id,n,site.normal)<.002);
        assert.ok(Math.abs(r-contactRadius(body,n))<1e-7);
        return ship;
      };
      if(sim.snapshot().landed){
        land(flight());
        goal.from=sim.snapshot().position.slice();
      }
      const ship=land(sim);
      const anchor=sim.safeAnchors().find(a=>a.kind==='landed'&&a.bodyId===id&&groundDistance(id,a.normal,site.normal)<.002);
      assert.ok(anchor);
      const rescue=flight({anchors:[anchor]});
      assert.ok(rescue.recoverRecent());
      assert.equal(rescue.snapshot().landed,id);
      const car=createRover(galaxy,db,lab);
      assert.ok(car.deploy(ship));
      advance(car,roverConfig.transferSeconds);
      const state=car.state;
      assert.equal(state.phase,'drive');
      assert.equal(state.terrainKind,site.kind);
      assert.ok(state.tractionHint&&state.reading.length);
      assert.ok(groundDistance(id,state.normal,site.normal)<.10);
      const line=guide.measure(state);
      assert.equal(line.title,site.name);
      assert.ok(line.high>line.low);
      assert.equal(lab.surveyField(line,state.tick).points,0);
      advance(car,2,{scan:true});
      specimens.push(car.samples.at(-1));
      assert.equal(state.fieldSample.site,site);
      assert.equal(state.fieldSample.points,pairReward);
      assert.notEqual(specimens.at(-1).material,site.resource);
      assert.equal(lab.surveyField(line,state.tick).points,0);
      advance(car,2,{drive:1,boost:true});
      assert.ok(state.range>.15,site.name);
      assert.ok(car.recall());
      advance(car,30);
      assert.equal(car.state,null);
    }
    const reloaded=createResearch(createDiscovery(galaxy,db),db);
    assert.equal(reloaded.fieldPoints,3*pairReward);
    for(const site of sites)assert.ok(reloaded.field(site.key).paired);
    assert.deepEqual(createRover(galaxy,db).samples,specimens);
    assert.deepEqual(createFieldGuide(db).entries,guide.entries);
  });
}

test('dust fades outside Gloam and each planet keeps the same material through detail changes',()=>{
  const world=createWorld(galaxy),terrain=createTerrain(galaxy);
  const camera=new PerspectiveCamera(56,16/9,.006,8000);
  const cloud=world.scene.getObjectByName('gloam-dust');
  const render=(position,tier='low')=>{
    camera.position.fromArray(position);
    world.update(0,{position},tier,false,camera);
  };
  try{
    assert.ok(cloud&&!cloud.visible);
    render(port.position);
    assert.ok(cloud.visible);
    assert.equal(cloud.material.uniforms.uOpacity.value,1);
    for(const [index,id] of gloamPlanets.entries()){
      const body=galaxy.find(b=>b.id===id),n=gloamFieldSites.find(s=>s.id===id).normal;
      const material=world.scene.getObjectByName(id).material;
      assert.equal(material.uniforms.uGloam.value,index+1);
      for(const tier of ['low','high']){
        render(body.position.map((v,i)=>v+n[i]*contactRadius(body,n)),tier);
        terrain.update(body,n,n,0,tier,.04,false);
        assert.equal(terrain.root.children[0].material.uniforms.uGloam.value,index+1);
        assert.ok(cloud.visible);
      }
    }
    for(const s of systems.filter(s=>s!==port)){
      render(s.position);
      assert.ok(!cloud.visible);
    }
  } finally {
    terrain.dispose();world.dispose();
  }
});
