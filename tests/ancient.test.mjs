import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {ancientKeys as keys,ancientPrefix,weakSlots} from '../src/ancient.mjs';
import {flightGalaxy,layoutId} from '../src/catalog.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {cruiseStops,periods} from '../src/deep-space.mjs';
import {createResearch,researchPrefix} from '../src/research.mjs';

const radio=researchPrefix+'deep:'+layoutId+':';
const clock=researchPrefix+'P2:pulse';
const pose=(range=0,tick=3501)=>{
  const position=[...cruiseStops[2].position];
  position[0]+=range;
  return {position,tick};
};
function fixture(){
  const data=JSON.parse(readFileSync(new URL('./fixtures/v0243-ready.json',import.meta.url),'utf8'));
  const db=new Map(Object.entries(data.records).map(([key,item])=>[key,JSON.stringify(item)]));
  let quota=null;
  const storage=()=>({
    getItem:k=>db.get(k)??null,
    setItem(k,v){if(k===quota)throw Error('quota');db.set(k,v)},
    removeItem:k=>db.delete(k)
  });
  function open(events={}){
    const d=createDiscovery(flightGalaxy,storage,events);
    return createResearch(d,storage,events,null);
  }
  function solved(){
    const r=open(),a=r.ancient;
    assert.ok(a.predict([4,7]).ok);
    assert.ok(a.capture(pose(12)).ok);
    assert.ok(a.verify('source').ok);
    return r;
  }
  return {db,open,solved,refuse:k=>{quota=k}};
}
test('N6 / marking, wrong indices, uncalibrated and unsafe poses cannot create a timed observation',()=>{
  const {db,open}=fixture();
  db.delete(clock);
  const r=open(),a=r.ancient;
  assert.ok(a.file.ready&&r.has('P2')&&!a.file.timing);
  for(const input of [false,'4,7',null,[7,7],[4],[0,7],[4,8],[1,2.1],['4',7],[4,7,1],Array(2)])
    assert.equal(a.predict(input).ok,false);
  assert.ok(![...db.keys()].some(k=>k.startsWith(ancientPrefix)));
  assert.ok(a.predict([7,4]).ok);
  assert.deepEqual(a.file.plan.marks,[4,7]);
  assert.match(a.capture(pose()).message,/P2/);
  assert.equal(r.deep.visited,false);
  const clean=fixture().open();
  for(const s of [undefined,pose(20.001),pose(1,-1),pose(0,NaN),{...pose(),recoveryFailed:true}]){
    assert.equal(clean.ancient.capture(s).ok,false);
    assert.equal(clean.deep.visited,false);
  }
  assert.ok(clean.ancient.capture(pose(20)).ok);
  assert.ok(clean.deep.visited);
  assert.ok(!clean.ancient.file.sample&&clean.ancient.file.prior);
});
test('N6 / neither an ordinary M visit nor a prior exposure can fill the prediction slot',()=>{
  const {db,open}=fixture(),r=open();
  const original=db.get(radio+'signal:radio');
  assert.ok(r.deep.observe('signal','radio',pose(20)).ok);
  assert.ok(r.deep.visited&&!r.ancient.file.prior);
  const near=db.get(radio+'near');
  assert.ok(r.ancient.capture(pose(11)).ok);
  const prior=r.ancient.file.prior;
  assert.equal(prior.forecast,null);
  assert.ok(r.ancient.predict([4,7]).ok);
  const fresh=open().ancient;
  assert.ok(!fresh.file.sample&&!fresh.verify('source').ok);
  assert.ok(fresh.capture(pose(11,0)).ok);
  const sample=fresh.file.sample;
  assert.deepEqual(sample.forecast.marks,[4,7]);
  assert.ok(sample.seq>fresh.file.plan.seq&&fresh.file.plan.seq>prior.seq);
  assert.deepEqual(fresh.file.prior,prior);
  assert.ok(fresh.verify('source').ok);
  assert.equal(db.get(radio+'near'),near);
  assert.equal(db.get(radio+'signal:radio'),original);
  const end=open();
  assert.ok(end.deep.visited&&end.deep.solved&&end.ancient.file.solved);
  assert.deepEqual([end.earned,end.spent,end.balance],[311,200,111]);
});
test('N6 / same pose and sequence yield independent-of-choice, calibrated dual traces',()=>{
  let reference;
  for(const marks of [[1,3],[2,6],[4,7]]){
    const r=fixture().open(),a=r.ancient;
    assert.ok(a.predict(marks).ok);
    assert.ok(a.capture(pose(19.999)).ok);
    const {source,control,clock,rawMs}=a.file.sample;
    assert.equal(source.length,7);assert.equal(control.length,7);
    assert.equal(periods.signal,7.2);
    assert.deepEqual(weakSlots(source),[4,7]);assert.deepEqual(weakSlots(control),[2,6]);
    assert.equal(clock.correction,-.2);
    assert.equal(rawMs[0]+clock.correction*1000,50450);
    assert.deepEqual(rawMs.slice(1).map((t,i)=>t-rawMs[i]),Array(6).fill(7200));
    reference??={source,control,rawMs};
    assert.deepEqual({source,control,rawMs},reference);
    assert.throws(()=>{source[0]=1},TypeError);
    assert.equal(a.verify('control').ok,false);assert.equal(a.verify('unknown').ok,false);
    assert.equal(a.verify('source').ok,marks[0]===4);
    assert.equal(r.balance,111);
  }
});
test('N6 / revising a prediction or repeating a measurement requires a fresh choice',()=>{
  const {db,open,solved}=fixture(),a=solved().ancient,before=new Map(db);
  assert.ok(a.predict([7,4]).ok&&a.verify('source').ok);
  assert.deepEqual(db,before);
  const first=a.file.sample;
  assert.ok(a.capture(first.pose).ok);
  assert.ok(!a.file.solved&&a.file.sample.seq>first.seq);
  assert.notDeepEqual(a.file.sample.source,first.source);
  assert.ok(!db.has(keys.case)&&a.verify('source').ok);
  assert.ok(a.predict([1,3]).ok);
  assert.ok(!a.file.sample&&!a.file.solved&&!db.has(keys.sample)&&!db.has(keys.case));
  assert.ok(!a.verify('source').ok&&a.capture(pose()).ok);
  assert.match(a.verify('source').message,/1、3.*4、7/);
  assert.equal(open().ancient.file.solved,false);
});
test('S3 / an unseen prediction, capture or retraction cannot be accepted from another tab',()=>{
  const {open,db}=fixture();
  const left=open().ancient,right=open().ancient;
  assert.ok(left.predict([4,7]).ok);
  assert.ok(!right.predict([2,6]).ok);
  assert.ok(right.capture(pose()).ok);
  assert.ok(!left.verify('source').ok);
  assert.ok(left.verify('source').ok);
  assert.ok(!right.capture(pose()).ok);
  db.delete(clock);
  assert.ok(!left.verify('source').ok);
  assert.ok(left.file.plan&&!left.file.sample&&!left.file.solved);
  assert.equal(open().deep.solved,true);
});
test('N5 / cross-tab withdrawal invalidates only the dependent chapter decisions',()=>{
  for(const key of [radio+'near',clock,radio+'case',researchPrefix+'ice:'+layoutId+':link',
    researchPrefix+'micro:'+layoutId+':control:0',researchPrefix+'strata:'+layoutId+':case']){
    const {db,solved,open}=fixture();
    solved();
    const callbacks=[];
    const r=open({addEventListener(type,fn){if(type==='storage')callbacks.push(fn)}});
    const missing=db.get(key);assert.ok(missing,key);
    db.delete(key);
    for(const fn of callbacks)fn({key});
    const f=r.ancient.file;
    assert.equal(f.solved,false,key);assert.equal(f.sample,null,key);
    assert.equal(!!f.plan,key===clock||key===radio+'near',key);
    assert.equal(r.deep.solved,key!==radio+'case',key);
    assert.equal(r.deep.visited,key!==radio+'near',key);
    db.set(key,missing);
    assert.equal(open().ancient.file.solved,false);
  }
});
test('N5 / moving the active core marker removes the dependent conclusion immediately',()=>{
  const {solved,open}=fixture(),r=solved();
  assert.ok(r.ice.mark(6).ok);
  assert.ok(!r.ancient.file.plan&&!r.ancient.file.solved);
  assert.ok(open().deep.solved);
});
test('S2 / invalid readings and cloned prior data are isolated without losing the old radio visit',()=>{
  for(const mutate of [s=>s.seq=1,s=>s.pose.position[1]-=60,s=>s.rawMs[3]++,s=>s.source.reverse(),
    s=>s.forecast=null,s=>s.clock.correction+=.01,s=>s.control[4]=0,s=>s.answer=true]){
    const {db,open,solved}=fixture();solved();
    const s=JSON.parse(db.get(keys.sample));mutate(s);db.set(keys.sample,JSON.stringify(s));
    const r=open();
    assert.ok(r.ancient.file.plan&&!r.ancient.file.solved&&!r.ancient.file.sample);
    assert.equal(db.get(keys.sample+':damaged'),JSON.stringify(s));
    assert.ok(r.deep.visited&&r.deep.solved&&r.ice.file.linked);
  }
});
test('S2 / a quota failure keeps the last consistent view on disk and permits in-memory retries',()=>{
  const {open,solved,db,refuse}=fixture(),r=solved(),before=new Map(db);
  refuse(keys.plan);
  assert.ok(r.ancient.predict([1,3]).ok);
  assert.ok(!r.persistent&&!r.ancient.file.solved);
  assert.match(r.ancient.capture(pose()).message,/本次会话/);
  assert.ok(!r.ancient.verify('source').ok);
  assert.deepEqual(db,before);
  assert.ok(open().ancient.file.solved);
});
