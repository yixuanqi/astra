import assert from 'node:assert/strict';
import {test,after} from 'node:test';
import {appendFileSync,copyFileSync,mkdtempSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {legacyBodies} from './fixtures.mjs';
import {generateSector} from '../src/galactic-seed.mjs';
import {createWorkshop,legacyRewards} from '../src/workshop.mjs';
import {definitions} from '../src/satellite-data.mjs';
import {bodies,systems,flightGalaxy,flightSystems,galaxy,sector,surveySerial,workshop} from '../src/catalog.mjs';

const permanent=new Map(galaxy.map(b=>[b.id,surveySerial(b.id)]));
const compile=rows=>createWorkshop(rows,[...galaxy,...sector.bodies],flightSystems,permanent);

// Exercise a second real module graph. Only its authored input changes.
// No injectable global, query parameter or debug API in either release build.
const root=mkdtempSync(join(tmpdir(),'astra-workshop-'));
after(()=>rmSync(root,{recursive:true,force:true}));
const source=new URL('../src/',import.meta.url);
for(const file of readdirSync(source).filter(f=>f.endsWith('.mjs'))){
  copyFileSync(new URL(file,source),join(root,file));
}
const id='labfixture';
const port=sector.systems[3];
const probe=structuredClone(definitions[0]);
probe.serial='901';
Object.assign(probe.body,{id,name:'试验岩',system:port.id,parent:port.planet});
probe.regions[2].resource='试验玻璃';
probe.regions[2].sample='试验薄片';
probe.rewards={scan:4,land:8,sample:0,pair:0,experiment:8};
appendFileSync(join(root,'satellite-data.mjs'),'\ndefinitions.push('+JSON.stringify(probe)+');\n');
const load=name=>import(pathToFileURL(join(root,name+'.mjs')));
const world=await load('catalog');
const {createDiscovery}=await load('discovery');
const {createResearch,researchPrefix,researchSlots}=await load('research');
const {satelliteFieldSites}=await load('field-research');
const {surfaceHeading,surfaceRegion}=await load('rover');
const {openBackup}=await load('backup');
const sites=satelliteFieldSites.filter(s=>s.id===id);
const frame=site=>({id,normal:site.normal,forward:surfaceHeading(site.normal,[0,0,-1]),tick:500+site.kind,phase:'drive'});

test('W5: reject invalid catalogue, terrain, sample and reward data at its source',()=>{
  for(const [error,breakRule] of [
    [/id$/,d=>d.body.id='home'],[/id$/,d=>d.body.id='signal'],[/id$/,d=>d.body.id='space'],
    [/id$/,d=>d.body.id='blue'],[/id$/,d=>d.body.id='gx03a'],[/id$/,d=>d.body.id='a:b'],
    [/serial/,d=>d.serial='001'],[/serial/,d=>d.serial='020'],
    [/system/,d=>d.body.system='nowhere'],[/parent/,d=>d.body.system='cinder'],[/parent/,d=>d.body.parent='gx02a'],
    [/parent/,d=>d.body.parent='gx01'],[/physics/,d=>d.body.generated=true],
    [/physics/,d=>d.body.mu=NaN],[/physics/,d=>d.body.scanRange=1],
    [/position/,d=>d.body.offset=[0,0,0]],
    [/position/,d=>d.body.offset=d.regions[3].normal.map(x=>-x*5.3901)],
    [/position/,d=>d.body.offset=[610,0,0]],
    [/position/,d=>d.body.offset=sector.bodies.find(b=>b.id===d.body.parent).position.map((x,i)=>x-sector.systems[0].position[i])],
    [/axis/,d=>d.body.axis=[0,0,0]],[/material/,d=>delete d.profile],
    [/material/,d=>d.profile='unknown'],[/physics/,d=>d.profile='rime'],
    [/regions/,d=>d.regions.pop()],[/region.kind/,d=>d.regions[3].kind=2],
    [/normal/,d=>d.regions[4].normal=[0,2,0]],[/normal/,d=>d.regions[4].normal=d.regions[2].normal],
    [/resource/,d=>delete d.regions[2].resource],[/region 2/,d=>d.regions[2].sample=''],
    [/rewards/,d=>delete d.rewards],[/rewards/,d=>delete d.rewards.pair],
    [/rewards/,d=>d.rewards.sample=-1],[/rewards/,d=>d.rewards.scan=.5],
    [/rewards/,d=>d.rewards.bonus=40],
  ]){
    const rows=structuredClone(definitions);
    breakRule(rows[0]);
    assert.throws(()=>compile(rows),error);
  }
  assert.throws(()=>compile([...definitions,definitions[0]]),/kiln \/ id/);
});

test('W5: region keys and citation order are independent of copy and display order',()=>{
  const rows=structuredClone(definitions);
  rows[0].regions.reverse();
  rows[0].regions[0].name='重新命名';
  const model=compile(rows);
  assert.deepEqual(model.sites.map(s=>[s.id,s.kind,s.normal]),workshop.sites.map(s=>[s.id,s.kind,s.normal]));
  rows[0].regions[0].normal[0]=0;
  assert.equal(model.sites[2].name,'重新命名');
  assert.deepEqual(model.sites[2].normal,workshop.sites[2].normal);
  assert.throws(()=>model.get('kiln').rewards.scan=100,TypeError);
  assert.deepEqual(model.rewards('blue'),legacyRewards);
});

test('W1: a historical home layout moves G03 but keeps the authored approach',()=>{
  const old=[...legacyBodies,...galaxy.slice(bodies.length)];
  const alternate=generateSector(undefined,systems,old);
  assert.notDeepEqual(alternate.systems[2].position,sector.systems[2].position);
  const model=createWorkshop(definitions,[...old,...alternate.bodies],[...systems,...alternate.systems],permanent);
  for(const {id,system,position} of model.bodies){
    const entry=alternate.systems.find(s=>s.id===system).position;
    const approach=entry.map((n,i)=>n-position[i]);
    const site=model.sites.find(s=>s.id===id&&s.kind===2);
    assert.deepEqual(approach.map(n=>n/Math.hypot(...approach)),site.normal);
  }
});

function fixture(){
  const db=new Map();
  const storage=()=>({getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v),removeItem:k=>db.delete(k)});
  function play(){
    const d=createDiscovery(world.flightGalaxy,storage,{});
    const r=createResearch(d,storage,{},null);
    return {d,r};
  }
  return {play,db,backup:()=>openBackup({storage,events:{}})};
}

test('W5: a test-only profile can be approached, landed on, surveyed and archived',async()=>{
  assert.equal(world.flightGalaxy.length,59);
  assert.equal(flightGalaxy.length,58);
  assert.equal(workshop.get(id),undefined);
  assert.ok(world.localTargets(port).includes(id));
  assert.equal((await load('satellite-material')).satelliteMaterial(id),1);
  for(const slot of ['S1:'+id,'V1:'+id,'B1:sample:'+id+':2'])assert.ok(researchSlots.includes(slot));
  const {createFlightSession}=await load('flight');
  const {flightConfig}=await load('tuning');
  const sim=createFlightSession({...flightConfig,bodies:world.flightGalaxy,position:port.position.slice(),velocity:[0,0,0]});
  const maneuver={kind:'land',id,site:sites[0].normal,height:4,direction:1};
  sim.advance(12,()=>({mode:'guided',burn:true,scan:true,maneuver}));
  const s=sim.snapshot();
  assert.equal(s.landed,id);
  assert.equal(s.recoveries,0);
  const source=fixture(),{d,r}=source.play();
  assert.equal(d.code(id),'ASTR-901');
  assert.equal(r.sky.status(port.id),'hidden');
  assert.equal(r.sky.status(id),'hidden');
  assert.equal(d.scan(s.records.find(v=>v.id===id)),4);
  assert.equal(d.land(id,s),8);
  assert.equal(r.sky.status(id),'surveyed');
  assert.equal(sites.length,3);
  assert.equal(sites[0].resource,'试验玻璃');
  assert.equal(surfaceRegion(id,sites[0].normal).material,'试验薄片');
  for(const site of sites){
    const f=frame(site);
    assert.equal(surfaceRegion(id,f.normal).zone,site.kind);
    assert.equal(d.sample(f),0);
    assert.equal(r.surveyField(f,site.kind).points,0);
    assert.equal(r.collectField(f).points,0);
    assert.ok(r.field(site.key).paired);
  }
  assert.equal(d.info(id).samples,3);
  assert.equal(r.balance,12);
  const judge=book=>book.verify(id,id+':2','impact');
  assert.equal(r.satellites.verify(id,id+':2','lava').ok,false);
  assert.equal(r.experimentPoints,0);
  assert.equal(judge(r.satellites).points,8);
  assert.equal(judge(r.satellites).points,0);
  assert.equal(r.balance,20);
  const copy=fixture(),backup=copy.backup(),raw=source.backup().exportFile();
  assert.equal(backup.preview(raw).balance,20);
  backup.confirm();
  const restored=copy.play();
  assert.equal(restored.r.satellites.file(id).solved,true);
  assert.equal(restored.r.earned,20);
  assert.equal(judge(restored.r.satellites).points,0);
  assert.deepEqual(JSON.parse(copy.backup().exportFile()).records,JSON.parse(raw).records);

  for(const half of ['sample','section']){
    const key=researchPrefix+'field:'+id+':3:'+half;
    const saved=copy.db.get(key);
    copy.db.delete(key);
    const {r:partial}=copy.play();
    assert.equal(partial.satellites.file(id).solved,false);
    assert.equal(partial.earned,12);
    assert.ok(partial.field(id+':2').paired);
    assert.equal(judge(partial.satellites).ok,false);
    if(half==='sample')partial.collectField(frame(sites[1]));
    else partial.surveyField(frame(sites[1]),3);
    assert.ok(saved);
    assert.equal(copy.play().r.satellites.file(id).solved,false);
    assert.equal(judge(partial.satellites).points,8);
    assert.equal(copy.play().r.earned,20);
  }
});

test('W3: zero-credit pair unlocks S3 without a scan, balance alone cannot',async()=>{
  const save=fixture(),{d,r}=save.play();
  for(const other of ['blue','drift','ochre','amber'])assert.equal(d.land(other),8);
  assert.ok(await r.install('S1'));
  assert.equal(r.balance,20);
  assert.equal(await r.install('S3'),false);
  const first=frame(sites[0]);
  r.collectField(first);
  assert.equal(r.available('S3'),false);
  assert.equal(r.surveyField(first,1).points,0);
  assert.equal(r.fieldPoints,0);
  assert.ok(r.available('S3'));
  assert.ok(await r.install('S3'));
  const fresh=save.play();
  assert.equal(fresh.d.evidence.some(e=>e.type==='scan'),false);
  assert.deepEqual(fresh.r.installed,['S1','S3']);
  assert.deepEqual([fresh.r.earned,fresh.r.spent,fresh.r.balance],[32,28,4]);
  const client=fixture().backup();
  assert.equal(client.preview(save.backup().exportFile()).balance,4);
});
