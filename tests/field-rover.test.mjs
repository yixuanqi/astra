import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies} from '../src/catalog.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {createRover,roverConfig,surfaceHeading} from '../src/rover.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch} from '../src/research.mjs';
import {fieldSites,fieldSite,pairReward} from '../src/field-research.mjs';
import {createFieldGuide} from '../src/field-guide.mjs';
import {reliefHeight} from '../src/relief.mjs';
import {echoBayNormal} from '../src/echo-bay.mjs';

const hold={scan:true},hz=flightConfig.stepHz;
const duration=hz*roverConfig.scanSeconds;
const transfer=Math.round(hz*roverConfig.transferSeconds);
function run(rover,count,cmd) {
  for(let i=0;i<count;i++)rover.step(cmd);
}
function storage() {
  const db=new Map();
  return ()=>({getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v)});
}
function deploy(site,store,research,cmd) {
  const {id,normal}=site,body=bodies.find(b=>b.id===id);
  const r=body.radius+reliefHeight(id,normal)+.04;
  const rover=createRover(bodies,store,research);
  assert.ok(rover.deploy({landed:id,position:normal.map((v,i)=>body.position[i]+v*r),forward:[1,0,0]}));
  run(rover,transfer,cmd);
  assert.equal(rover.state.phase,'drive');
  return rover;
}
function offset(site,distance) {
  const axis=surfaceHeading(site.normal,[1,0,0]),arc=distance/bodies.find(b=>b.id===site.id).radius;
  return {...site,normal:site.normal.map((v,i)=>v*Math.cos(arc)+axis[i]*Math.sin(arc))};
}

test('all nine field sites support a full two-second hold at rollout and either order of survey and collection',()=>{
  const store=storage(),guide=createFieldGuide(store);
  const research=createResearch(createDiscovery(bodies,store),store);
  for(const [i,site] of fieldSites.entries()){
    const rover=deploy(site,store,research),s=rover.state;
    const prior=rover.samples.length;
    assert.equal(fieldSite(s.id,s.normal),site);
    const survey=()=>research.surveyField(guide.measure(s),s.tick);
    const measuredFirst=i%2===0;
    if(measuredFirst)assert.equal(survey().points,0);
    run(rover,duration/2,hold);
    assert.equal(s.progress,.5);
    rover.step();
    assert.equal(s.progress,0);
    run(rover,duration-1,hold);
    assert.equal(s.fieldSample,null);
    assert.equal(research.field(site.key).sample,null);
    rover.step(hold);
    const found=s.fieldSample,entry=research.field(site.key);
    assert.equal(found.site,site);
    assert.equal(found.points,measuredFirst?pairReward:0);
    assert.equal(found.paired,measuredFirst);
    assert.deepEqual(entry.sample.normal,s.normal);
    assert.equal(entry.sample.tick,s.tick);
    // Dry island cores are never passed to the ocean intake. Solid-world
    // cores and any new regional sample finish on the same tick.
    assert.equal(rover.samples.length-prior,Number(site.id!=='blue'));
    assert.equal(s.sampleSeq,rover.samples.length-prior);
    if(!measuredFirst)assert.equal(survey().points,pairReward);
    run(rover,duration+1,hold);
    assert.equal(s.fieldSample,found);
    assert.equal(survey().points,0);
    assert.equal(research.fieldPoints,pairReward*(i+1));
  }
  const reopened=createResearch(createDiscovery(bodies,store),store);
  assert.ok(fieldSites.every(site=>reopened.field(site.key).paired));
  assert.equal(reopened.fieldPoints,9*pairReward);
});

test('a previously sampled patch permits an independent core without issuing a second regional event',()=>{
  const site=fieldSites.find(s=>s.key==='drift:3'),store=storage();
  // The old regional sample is 0.197 u from rollout, just outside the
  // landmark radius but inside the regular sampler's 0.20 u exclusion.
  const old=deploy(offset(site,.197),store);
  run(old,duration,hold);
  assert.equal(fieldSite(site.id,old.state.normal),null);
  const research=createResearch(createDiscovery(bodies,store),store,undefined,undefined,{samples:old.samples});
  const rover=deploy(site,store,research,hold);
  assert.ok(rover.state.sampled);
  run(rover,duration+1,hold);
  assert.equal(rover.state.fieldSample,null,'holding F during deployment stays disarmed');
  rover.step();
  run(rover,duration/2,hold);
  assert.equal(rover.state.progress,.5);
  assert.ok(rover.recall());
  run(rover,duration-1,hold);
  assert.equal(rover.state.fieldSample,null,'interrupted hold starts over after recall');
  rover.step(hold);
  assert.equal(rover.state.fieldSample.site,site);
  assert.equal(rover.state.sampleSeq,0);
  assert.deepEqual(rover.samples,old.samples);
});

test('a regular sample taken while entering a site cannot become a full two-second core on reload',()=>{
  const site=fieldSites.find(s=>s.key==='drift:3'),store=storage();
  const discovery=createDiscovery(bodies,store),research=createResearch(discovery,store);
  const rover=deploy(offset(site,-.38),store,research);
  assert.equal(fieldSite(site.id,rover.state.normal),null);
  run(rover,duration-100,hold);
  run(rover,100,{scan:true,drive:1});
  assert.equal(fieldSite(site.id,rover.state.normal),site);
  assert.equal(rover.samples.length,1);
  assert.equal(rover.state.fieldSample,null);
  discovery.sample(rover.samples[0]);
  const reloaded=createResearch(createDiscovery(bodies,store),store,undefined,undefined,{samples:rover.samples});
  assert.equal(reloaded.field(site.key).sample,null);
});

test('leaving a site under thrust cancels the core while open water still supplies ordinary samples',()=>{
  const store=storage(),research=createResearch(createDiscovery(bodies,store),store);
  const site=fieldSites.find(s=>s.key==='blue:3');
  const rover=deploy(site,store,research);
  run(rover,duration,{scan:true,drive:1,boost:true});
  assert.ok(rover.state.range>.28);
  assert.equal(rover.state.fieldSample,null);
  assert.equal(research.field(site.key).sample,null);
  const sea=deploy({id:'blue',normal:echoBayNormal},store,research);
  run(sea,duration,hold);
  assert.equal(sea.state.fieldSample,null);
  assert.equal(sea.samples.length,1);
  assert.equal(sea.state.sampleSeq,1);
});
