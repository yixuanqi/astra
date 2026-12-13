import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies} from '../src/catalog.mjs';
import {flightConfig as config} from '../src/tuning.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createRover,surfaceRegion,surfaceNormal} from '../src/rover.mjs';
import {createSurfaceLab} from '../src/surface-lab.mjs';
import {createResearch} from '../src/research.mjs';
import {canyonHome,canyonNormal,canyonRocks,outcrop,rockSamples,ridgeHeight} from '../src/rock.mjs';
import {eachFormation} from '../src/landforms.mjs';
import {createTerrain} from '../src/terrain.mjs';

const rock=bodies.find(b=>b.id==='ochre');
const arc=(a,b)=>rock.radius*Math.acos(Math.min(1,a.reduce((v,x,i)=>v+x*b[i],0)));
const storage=()=>{
  const db=new Map();
  return ()=>({getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v)});
};
const flight=createFlightSession({...config,bodies});
const maneuver={id:'ochre',kind:'land',height:4,direction:1};
flight.advance(102,()=>({mode:'guided',burn:true,maneuver}));
const ship=flight.snapshot();

function sortie(save=storage(),research,landing=ship){
  const rover=createRover(bodies,save,research);
  const lab=createSurfaceLab(research);
  assert.equal(rover.deploy(landing),true);
  let peak=0,avoided=0;
  const s=rover.state;
  function step(ticks,command={}){
    for(let i=0;i<ticks && rover.state;i++){
      lab.step(rover.step(command));
      peak=Math.max(peak,ridgeHeight(s.normal,s.home));
      if(s.avoiding)avoided++;
    }
  }
  function drive(turn,ticks){
    step(Math.abs(turn),{turn:Math.sign(turn)});
    step(ticks,{drive:1});
    step(32,{brake:true});
  }
  function recover(){
    assert.equal(rover.recall(),true);
    step(3600);
    assert.equal(rover.state,null);
    return avoided;
  }
  step(505);
  assert.equal(s.phase,'drive');
  return {rover,s,lab,step,drive,recover,get peak(){return peak;}};
}

test('Ochre guide approaches the canyon without a scan; two passable routes converge on the same evidence',()=>{
  assert.equal(ship.landed,'ochre');
  assert.equal(ship.recoveries,0);
  assert.equal(ship.discoveries.length,0);
  const low=sortie(), high=sortie();
  assert.ok(arc(low.s.home,canyonHome)<.018);
  low.drive(0,882);
  high.drive(67,283);
  assert.equal(high.s.site,'风蚀脊');
  high.drive(-67,562);
  high.drive(-88,310);
  assert.ok(low.peak===0 && high.peak>.078);
  assert.ok(high.s.distance>low.s.distance+.49);
  for(const trip of [low,high]){
    assert.equal(trip.s.contact,null);
    assert.equal(trip.s.site,'矿脉露头');
    assert.ok(arc(outcrop,trip.s.normal)<.05);
    trip.recover();
  }
});

test('The landing rail still points down the wash when the flight camera changes attitude',()=>{
  const trip=sortie(storage(),null,{...ship,forward:[.635,-.058,-.770]});
  trip.drive(0,888);
  assert.equal(trip.s.contact,null);
  assert.equal(trip.s.site,'矿脉露头');
  trip.recover();
});

test('Ochre canyon drives S1 and V1, samples and committed measurements survive a new session',async()=>{
  const save=storage(),discovery={points:24,persistent:true,evidence:[]};
  const research=createResearch(discovery,save);
  for(const name of ['S1','V1'])assert.ok(await research.install(name));
  const trip=sortie(save,research);
  const {s,lab,rover,step,drive}=trip;
  assert.equal(rover.dive('toggle'),false);
  assert.equal(s.site,'玄武岩台地');
  step(240,{scan:true});
  for(const name of ['S1','V1'])assert.equal(lab.toggle(s,name),true);
  drive(0,882);
  step(240,{scan:true});
  assert.equal(s.sonar.done,true);
  assert.equal(s.beacon.done,true);
  assert.deepEqual(rover.samples.map(m=>m.material),['玄武岩屑','石英晶簇']);
  assert.ok(rover.samples.every(m=>m.id==='ochre' && m.reading.startsWith('岩温')));
  trip.recover();
  const loaded=createRover(bodies,save),ledger=createResearch(discovery,save);
  assert.equal(ledger.balance,32);
  assert.equal(ledger.evidence.length,2);
  assert.ok(ledger.evidence.every(e=>e.id==='ochre'));
  assert.deepEqual(loaded.samples.map(e=>e.site),['玄武岩台地','矿脉露头']);
});

test('The rover collides with the same rock caps as the local map and steers home around them',()=>{
  const trip=sortie();
  trip.drive(-40,1024);
  const touched=trip.s.contact;
  assert.equal(touched?.kind,6);
  assert.ok(canyonRocks.some(r=>r.id===touched.id));
  assert.ok(trip.recover()>0);
  for(const home of [outcrop,canyonRocks[3].normal,canyonNormal(.42,.64)]){
    assert.equal(ridgeHeight(home,home),0);
    eachFormation(rock,home,home,1,(x,y,z,r)=>assert.ok(arc(home,[x,y,z])>=r+.15));
  }
});

test('Two landing sites and a return to the ridge can collect all six rock specimens',()=>{
  const save=storage(),wash=sortie(save);
  for(const duration of [0,180,180,555]){
    wash.drive(0,duration);
    wash.step(240,{scan:true});
  }
  wash.recover();
  const ridge=sortie(save);
  ridge.drive(67,283);
  ridge.step(240,{scan:true});
  ridge.recover();
  const pole=surfaceNormal('ochre',90,0);
  const position=pole.map((v,i)=>rock.position[i]+v*(rock.radius+.04));
  const polar=sortie(save,null,{...ship,position});
  polar.drive(0,265);
  polar.step(240,{scan:true});
  polar.recover();
  const archive=createRover(bodies,save).samples;
  assert.deepEqual(new Set(archive.map(e=>e.material)),new Set(rockSamples.map(r=>r[1])));
});

test('Six stable rock regions include both polar caps, all visible relief uses finite instanced geometry',()=>{
  const zones=new Set(), terrain=createTerrain();
  try{
    for(let latitude=-90;latitude<=90;latitude+=6)for(let longitude=0;longitude<360;longitude+=10){
      const n=surfaceNormal('ochre',latitude,longitude);
      const sample=surfaceRegion('ochre',n);
      zones.add(sample.zone);
      assert.equal(sample.site,rockSamples[sample.zone][0]);
      if(Math.abs(latitude)===90)assert.equal(sample.zone,5);
    }
    assert.equal(zones.size,6);
    for(const n of [canyonHome,outcrop,surfaceNormal('ochre',90,0)]) {
      terrain.update(rock,n,canyonHome,0,'low');
      for(const part of terrain.root.children) {
        const g=part.geometry;
        if(g.isInstancedBufferGeometry)assert.ok(g.instanceCount<=g.attributes.iSite.count);
        for(const a of Object.values(g.attributes))assert.ok(a.array.every(Number.isFinite));
      }
    }
  }finally{terrain.dispose();}
});
