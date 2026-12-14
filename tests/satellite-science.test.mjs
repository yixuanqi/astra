import assert from 'node:assert/strict';
import test from 'node:test';
import {flightGalaxy} from '../src/catalog.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch,researchPrefix} from '../src/research.mjs';
import {openBackup} from '../src/backup.mjs';
import {satelliteFieldSites,pairReward} from '../src/field-research.mjs';
import {satellitePrefix,satelliteKeys,satelliteIds} from '../src/satellite-science.mjs';
import {surfaceHeading,surfaceRegion} from '../src/rover.mjs';

const survey=[
  ['kiln','glass',2,'impact','lava'],
  ['rime','bands',3,'compression','fallout'],
  ['shoal','median',2,'sorting','uniform']
];
function fixture(fail=''){
  const db=new Map(),events=new EventTarget();
  const storage=()=>{
    if(fail==='private')throw Error('private mode');
    return {getItem:key=>db.get(key)??null,setItem(key,value){
      if(key===fail)throw Error('quota');
      db.set(key,value);
    },removeItem:key=>db.delete(key)};
  };
  function play(emitter={}){
    const d=createDiscovery(flightGalaxy,storage,emitter);
    return createResearch(d,storage,emitter,null);
  }
  return {db,play,live:()=>play(events),backup:()=>openBackup({storage,events}),
    sync(key){events.dispatchEvent(Object.assign(new Event('storage'),{key}))}};
}
function frame(id,kind,offset=0){
  const {normal:n}=satelliteFieldSites.find(site=>site.id===id&&site.kind===kind);
  const radius=flightGalaxy.find(b=>b.id===id).radius,delta=offset/radius;
  const east=surfaceHeading(n,[1,0,0]);
  const normal=n.map((v,i)=>v*Math.cos(delta)+east[i]*Math.sin(delta));
  return {id,normal,forward:surfaceHeading(normal,[0,0,-1]),tick:210+kind,phase:'drive'};
}
function pair(r,id,kind){
  r.surveyField(frame(id,kind,-.07),3);
  r.collectField(frame(id,kind,.13));
}
function solve(r,id){
  const [,,kind,choice]=survey.find(s=>s[0]===id);
  for(const i of [3,4,2])pair(r,id,i);
  assert.ok(r.satellites.verify(id,id+':'+kind,choice).ok);
}
const key=(id,kind,suffix)=>researchPrefix+'field:'+id+':'+kind+':'+suffix;

for(const [id,metric,index,answer,alternative] of survey){
  test(id+' uses the actual field sample, independent section, and a testable interpretation',()=>{
    const {play,db}=fixture(),r=play(),book=r.satellites;
    assert.equal(book.file(id).ready,false);
    const target=id+':'+index;
    // Travel order, sample order and survey direction need not match.
    const pick=frame(id,4,.24);
    assert.equal(r.collectField(pick).points,0);
    const sample=book.file(id).sites[2];
    assert.equal(sample.value,surfaceRegion(id,pick.normal)[metric]);
    assert.equal(sample.missing,'缺剖面');
    assert.equal(r.surveyField(frame(id,4,-.23),9).points,pairReward);
    pair(r,id,2);
    r.surveyField(frame(id,3,.08),10);
    assert.equal(book.file(id).sites[1].missing,'缺样本');
    assert.match(book.verify(id,target,answer).message,/缺样本/);
    assert.equal(db.has(satellitePrefix+id),false);
    r.collectField(frame(id,3,.05));
    assert.ok(book.file(id).ready);
    for(const item of book.file(id).sites){
      assert.equal(item.section.profile.length,121);
      assert.equal(item.section.h,item.section.profile[60]);
      assert.ok(item.reading);
    }
    assert.ok(!book.verify(id,id+':4',answer).ok);
    assert.ok(!book.verify(id,target,alternative).ok);
    assert.ok(!book.verify(id,target,'fabricated').ok);
    assert.ok(!book.verify('other',target,answer).ok);
    assert.equal(db.has(satellitePrefix+id),false);
    assert.equal(r.balance,pairReward*3);
    assert.ok(book.verify(id,target,answer).ok);
    const bytes=db.get(satellitePrefix+id);
    assert.ok(book.verify(id,target,answer).ok);
    assert.equal(db.get(satellitePrefix+id),bytes);
    const reloaded=play();
    assert.equal(reloaded.balance,pairReward*3);
    assert.equal(reloaded.satellites.file(id).solved,true);
    assert.equal(reloaded.satellites.file(id).marked,target);
    assert.equal(reloaded.satellites.file(id).choice,answer);
    assert.deepEqual(reloaded.installed,[]);
  });
}

test('revocation, partial evidence and explicit recovery are local to one satellite',()=>{
  const {live,db,sync,play}=fixture(),r=live();
  for(const id of satelliteIds)solve(r,id);
  assert.equal(r.balance,9*pairReward);
  const slot=key('kiln',2,'sample'),record=satellitePrefix+'kiln';
  const bytes=db.get(record);
  db.delete(slot);sync(slot);
  assert.equal(r.satellites.file('kiln').solved,false);
  assert.equal(r.satellites.file('kiln').ready,false);
  assert.equal(r.satellites.file('rime').solved,true);
  assert.equal(r.satellites.file('shoal').solved,true);
  assert.equal(db.get(record+':damaged'),bytes);
  assert.equal(r.balance,8*pairReward);
  r.collectField(frame('kiln',2,.13));
  assert.equal(r.balance,9*pairReward);
  assert.equal(r.satellites.file('kiln').ready,true);
  assert.equal(play().satellites.file('kiln').solved,false);
  assert.equal(db.has(record),false);
  assert.ok(r.satellites.verify('kiln','kiln:2','impact').ok);
  assert.ok(play().satellites.file('kiln').solved);
});

test('a changed observation before its storage event invalidates the previous selection',()=>{
  const {play,db}=fixture(),r=play();
  for(const i of [2,3,4])pair(r,'shoal',i);
  const slot=key('shoal',2,'sample'),newer=JSON.parse(db.get(slot));
  newer.tick++;db.set(slot,JSON.stringify(newer));
  assert.match(r.satellites.verify('shoal','shoal:2','sorting').message,/变化/);
  assert.equal(db.has(satellitePrefix+'shoal'),false);
  assert.ok(r.satellites.verify('shoal','shoal:2','sorting').ok);
  db.delete(satellitePrefix+'shoal');
  assert.equal(play().satellites.file('shoal').solved,false);
});

test('all three dossiers round-trip in a single backup, rejecting detached or edited citations',()=>{
  const source=fixture(),r=source.play();
  for(const id of satelliteIds)solve(r,id);
  const backup=source.backup(),text=backup.exportFile(),old=JSON.parse(text);
  assert.ok(satelliteKeys.every(k=>old.records[k]));
  const dest=fixture(),client=dest.backup();
  const slot=satellitePrefix+'rime';
  for(const change of [
    records=>{delete records[key('rime',2,'section')]},
    records=>records[slot].basis[0].sample.tick++,
    records=>records[slot].choice='sublimation',
    records=>records[slot].basis[0].section.forward.reverse(),
    records=>records[slot].marked='rime:4',
    records=>records[slot].computedReading=9,
    records=>records[slot]=records[satellitePrefix+'kiln']
  ]){
    const file=structuredClone(old);
    change(file.records);
    assert.throws(()=>client.preview(JSON.stringify(file)));
    assert.equal(dest.db.size,0);
  }
  assert.equal(client.preview(text).balance,108);
  client.confirm();client.dispose();
  const restored=dest.play();
  assert.ok(satelliteIds.every(id=>restored.satellites.file(id).solved));
  assert.deepEqual(JSON.parse(dest.backup().exportFile()).records,old.records);
});

test('read-denied storage and full quota preserve the in-memory choice without a second payout',()=>{
  for(const mode of ['private',satellitePrefix+'rime']){
    const {play}=fixture(mode),r=play();
    solve(r,'rime');
    assert.equal(r.persistent,false);
    assert.equal(r.satellites.file('rime').solved,true);
    assert.equal(play().satellites.file('rime').solved,false);
    assert.equal(r.balance,3*pairReward);
  }
});
