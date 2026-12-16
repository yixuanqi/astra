import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {flightGalaxy,layoutId} from '../src/catalog.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {riftEntry,riftExit,riftOrigin,riftPaths,riftMid,riftRocks,riftPoint,riftRay,riftSkin} from '../src/rift.mjs';
import {riftStations,riftKeys,createRiftStudy,measureRift,riftProfiles,riftSector,validRiftRecord} from '../src/rift-study.mjs';
import {version} from '../src/version.mjs';
import {memory} from './optical-study.mjs';

const prior=name=>JSON.parse(readFileSync(new URL('./fixtures/v0270-'+name+'.json',import.meta.url),'utf8'));
const safe='astra:safe:1';

test('W10 / use actual measured poses, and never claim a line through the divider',()=>{
  for(const [sector,p] of Object.entries(riftStations)){
    const {both,rays,gap}=measureRift(p);
    assert.equal(riftSector(p),sector);
    assert.ok(gap>1);
    assert.equal(both,sector==='wide'||sector==='narrow');
    assert.equal(rays[sector].length,0);
    assert.equal(rays[sector].hit,null);
    if(both){
      assert.ok(rays.entry.passable&&rays.exit.passable);
      assert.equal(rays[sector==='wide'?'narrow':'wide'].hit.id,'rock-0');
    }else{
      const blocked=rays[sector==='entry'?'exit':'entry'];
      assert.equal(blocked.hit.id,'rock-0');
      assert.ok(blocked.range>14&&blocked.range<16);
      assert.equal(blocked.passable,false);
    }
  }
  // The same side, with a different altitude and distance along the fault.
  const before=measureRift(riftPaths.narrow[2]);
  assert.equal(before.sector,'narrow');
  assert.equal(before.rays.exit.hit.id,'rock-11');
  assert.equal(before.both,false);
  assert.equal(measureRift(riftMid.narrow).both,true);
  assert.equal(measureRift(riftOrigin),null);
  for(const rock of riftRocks)assert.equal(measureRift(rock.center),null);
});

test('W10 / clearance means the minimum over every chord, including the ship skin',()=>{
  for(const [key,path] of Object.entries(riftPaths)){
    const {length,gap}=riftProfiles[key];
    const blocked=delta=>path.slice(1).some((p,i)=>riftRay(path[i],p,gap+riftSkin+delta));
    assert.ok(length>49&&length<51);
    assert.ok(!blocked(-.001)&&blocked(.001));
    assert.ok(key==='wide'?gap>2:gap>.7&&gap<1);
  }
});

test('S1 / four independent sectors, retries, copied poses and cross-page refresh',()=>{
  const store=memory(),a=store.backup(),b=store.backup();
  const one=createRiftStudy(a.storage),two=createRiftStudy(b.storage);
  const input={tick:8,position:riftMid.wide.slice()};
  assert.equal(one.count,0);assert.equal(store.db.size,0);
  assert.equal(one.record({...input,position:riftOrigin}),false);
  assert.equal(one.record(input),true);
  input.position[0]=0;
  assert.deepEqual(one.read('wide').position,riftMid.wide);
  assert.equal(two.refresh('not-an-event'),false);
  assert.equal(two.count,0);assert.equal(two.refresh(riftKeys[1]),true);
  assert.equal(two.read('wide').both,true);
  two.read('wide').position[1]=0;
  assert.deepEqual(two.read('wide').position,riftMid.wide);
  assert.equal(one.record({position:riftPaths.narrow[2],tick:120}),true);
  assert.equal(one.read('narrow').both,false);
  for(const p of Object.values(riftStations))assert.ok(one.record({position:p,tick:151}));
  assert.equal(one.read('narrow').both,true);
  two.refresh();
  assert.equal(two.count,4);
  assert.deepEqual([...store.db.keys()].sort(),riftKeys.slice().sort());
  const exported=a.exportFile(),other=memory(),preview=other.load(exported);
  assert.deepEqual([preview.sightings,preview.balance,preview.scans,preview.installed],[4,0,0,0]);
  // A hand-built save containing only sight lines predates the ordinary
  // field ledger bootstrap. Its migration marker is the sole allowed delta.
  const migrated=other.backup().exportFile();
  assert.deepEqual(JSON.parse(migrated).records,{'astra:research:1:field:migrated':1,...JSON.parse(exported).records});
  const again=memory();again.load(migrated);
  assert.deepEqual(JSON.parse(again.backup().exportFile()).records,JSON.parse(migrated).records);
  store.db.delete(riftKeys[1]);two.refresh();
  assert.equal(two.read('wide'),null);
  assert.equal(two.count,3);
});

test('S2 / forbidden, malformed, mislabelled and unreachable observations fail without replacing the save',()=>{
  const store=memory(),backup=store.backup(),study=createRiftStudy(backup.storage);
  assert.ok(study.record({tick:0,position:riftEntry}));
  const text=backup.exportFile(),initial=new Map(store.db);
  const key=riftKeys[0];
  for(const position of [null,[],[0,0],riftOrigin,riftExit,riftPoint(0,0,23),riftPoint(0,10,23),
    [NaN,0,1],['33',-34,-58],riftEntry.concat(4)])
    assert.equal(validRiftRecord(key,{v:1,tick:0,position}),false);
  for(const update of [
    f=>f.version='0.27.0',
    f=>f.records[key].position=riftMid.narrow,
    f=>f.records[key].position=riftRocks[0].center,
    f=>f.records[key].position=riftOrigin,
    f=>f.records[key].tick=.5,
    f=>f.records[key].tick=-1,
    f=>f.records[key].v=2,
    f=>f.records[key].range=23,
    f=>f.records[key].reward=1,
    f=>f.records[key].passable=true,
    f=>f.records[key+':extra']=f.records[key]
  ]){
    const file=JSON.parse(text);
    update(file);
    backup.preview(text);
    assert.throws(()=>backup.preview(JSON.stringify(file)),Error,update.toString());
    assert.throws(()=>backup.confirm());assert.deepEqual(store.db,initial);
  }
});

test('S2 / no storage and a failed retry retain the latest measured ray in the same tab',()=>{
  const denied=createRiftStudy(()=>{throw Error('denied')});
  assert.equal(denied.persistent,false);
  assert.ok(denied.record({tick:10,position:riftEntry}));
  denied.refresh();assert.equal(denied.count,1);
  const store=memory(),storage=store.backup().storage;
  let fail=false;
  const study=createRiftStudy(()=>({...storage(),setItem(k,v){
    if(fail)throw Error('quota');
    storage().setItem(k,v);
  }}));
  study.record({tick:8,position:riftPaths.narrow[2]});
  fail=true;
  study.record({tick:120,position:riftMid.narrow});
  study.refresh();
  assert.equal(study.persistent,false);
  assert.equal(study.read('narrow').both,true);
  assert.equal(createRiftStudy(storage).read('narrow').both,false);
  fail=false;study.record({tick:121,position:riftMid.narrow});
  assert.equal(study.persistent,true);
  assert.equal(createRiftStudy(storage).read('narrow').both,true);
});

test('S3 / merge ordinary new observations, invalidate a stale preview and respect cancel',()=>{
  const store=memory(),b=store.backup(),peer=createRiftStudy(store.backup().storage);
  const target=JSON.stringify(prior('low'));
  b.preview(target);peer.record({tick:1,position:riftExit});
  const live=new Map(store.db);
  assert.throws(()=>b.confirm(),/变化/);
  b.preview(target);b.cancel();
  assert.throws(()=>b.confirm());assert.deepEqual(store.db,live);
  b.preview(target);b.confirm();
  for(const key of riftKeys)assert.equal(store.db.has(key),false);
});

for(const [name,count,balance] of [['single',35,13],['near',36,13],['solved',38,21],['low',38,1]]){
  test('W4 / v0.27 '+name+' restored and re-exported, without changing the ledger',()=>{
    const file=prior(name),store=memory();
    const view=store.load(JSON.stringify(file));
    assert.deepEqual([view.version,view.balance,view.sightings,view.skippedAnchors],['0.27.0',balance,0,0]);
    assert.equal(Object.keys(file.records).length,count);
    assert.deepEqual(JSON.parse(store.backup().exportFile()).records,file.records);
    const study=createRiftStudy(store.backup().storage);
    assert.equal(study.count,0);
    study.record({tick:180,position:riftMid.wide});
    const roundtrip=memory().load(store.backup().exportFile());
    assert.deepEqual([roundtrip.sightings,roundtrip.balance,roundtrip.diamondSolved],[1,balance,view.diamondSolved]);
  });
}

test('W4 / distinguish a v0.27 free-flight anchor in the new ridge from a corrupt current anchor',()=>{
  const sim=createFlightSession({...flightConfig,bodies:flightGalaxy,layoutId,rift:false,
    position:riftRocks[0].center.slice(),velocity:[0,0,0]});
  sim.advance(7,()=>({mode:'manual',strafe:.005}));
  const [recent]=sim.safeAnchors();
  assert.equal(recent.kind,'recent');
  const file=prior('solved'),source=structuredClone(file);
  source.records[safe].splice(1,0,recent);
  const store=memory(),backup=store.backup();
  const preview=backup.preview(JSON.stringify(source));
  assert.deepEqual([preview.skippedAnchors,preview.anchors],[1,2]);
  assert.equal(store.db.size,0);
  backup.cancel();assert.throws(()=>backup.confirm());
  assert.throws(()=>backup.preview(JSON.stringify({...source,version})));
  assert.equal(store.db.size,0);
  store.load(JSON.stringify(source));
  assert.deepEqual(JSON.parse(store.backup().exportFile()).records,file.records);
});
