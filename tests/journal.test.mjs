import test from 'node:test';
import assert from 'node:assert/strict';
import {createJournal} from '../src/journal.mjs';
import {bodies,layoutId} from '../src/catalog.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig} from '../src/tuning.mjs';

test('old records and unknown future entries survive saving and a separate tab',()=>{
  const key = 'astra:aurora:1', db = new Map();
  const storage = ()=>({getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v)});
  const old = {id:'blue',position:[1,2,3],tick:71,version:'0.1.0'};
  db.set(key,JSON.stringify([old,old,null,{...old,id:'future'},{...old,tick:-2,id:'hole'}]));
  const a = createJournal(bodies,storage), b = createJournal(bodies,storage);
  assert.deepEqual(a.records,[old]);
  a.save([{...old,id:'belt'}]);
  b.save([{...old,id:'hole'}]);
  assert.deepEqual(JSON.parse(db.get(key)).map(r=>r.id),['blue','future','belt','hole']);
  db.set(key,'{bad');
  const recovered = createJournal(bodies,storage);
  recovered.save([old]);
  assert.equal(db.get(key+':damaged'),'{bad');
  assert.deepEqual(createJournal(bodies,storage).records,[old]);
});
test('in-memory journal and bounded trail tolerate unavailable storage',()=>{
  const book = createJournal(bodies,()=>{throw Error('blocked');});
  book.save([]);
  assert.equal(book.persistent,false);
  for(let i=0;i<1000;i++) book.sample({tick:i*30,position:[i,2,3],recoveries:0});
  book.sample({tick:30000,position:[0,0,0],recoveries:1});
  assert.equal(book.trail.length,512);
  assert.equal(book.trail.at(-2),null);
  book.flush();
});

function memory() {
  const db=new Map(), writes=[];
  const storage=()=>({getItem:key=>db.get(key) ?? null,
    setItem:(key,value)=>{ db.set(key,value); writes.push(key); }});
  return {db,writes,storage};
}
test('D01 B1 writes do not relabel old positions or draw over old trails, refreshes or rescues',()=>{
  const {db,writes,storage}=memory();
  const key='astra:aurora:1', oldTrail='astra:trail:1', newTrail='astra:trail:2';
  const old={id:'blue',version:'0.3.0',tick:20,position:[4,5,6]};
  const past='[[9,8,7], null, [2,3,4]]';
  db.set(oldTrail,past);
  db.set(newTrail,JSON.stringify({layoutId:'old-world',points:[[99,99,99]]}));
  db.set(key,JSON.stringify([old]));
  const a=createJournal(bodies,storage), b=createJournal(bodies,storage);
  assert.deepEqual(a.trail,[]);
  a.save([{id:'hole',tick:212,position:[3,1,4]}]);
  b.save([{id:'hole',tick:91,position:[5,5,5]},{id:'pulse',tick:1,position:[3,2,1]}]);
  const entries=JSON.parse(db.get(key));
  assert.deepEqual(entries[0],old);
  assert.deepEqual(entries[1],{id:'hole',tick:212,position:[3,1,4],version:'0.4.0',layoutId});
  assert.deepEqual(entries.map(r=>r.id),['blue','hole','pulse']);
  for (let tick=0;tick<60;tick++) a.sample({tick,recoveries:0,position:[tick,0,0]});
  a.sample({tick:61,recoveries:1,position:[0,0,0]});
  assert.ok(!writes.includes(newTrail));
  a.flush();
  const next=createJournal(bodies,storage);
  next.sample({tick:0,recoveries:0,position:[8,0,0]});
  next.flush();next.flush();
  assert.equal(writes.filter(k=>k===newTrail).length,2);
  assert.deepEqual(next.trail,[[0,0,0],[30,0,0],null,[0,0,0],null,[8,0,0]]);
  assert.equal(db.get(oldTrail),past);
  assert.deepEqual(next.history.map(h=>h.points),[JSON.parse(past),[[99,99,99]]]);
});
test('D01 recoverable poses are versioned, bounded, detached from input and copied',()=>{
  const {db,storage}=memory(), key='astra:safe:1';
  const pose={schema:1,layoutId,worldVersion:'0.4.0',tick:125,sequence:2,bodyId:null,kind:'recent',
    phase:'free',position:[1,2,3],velocity:[0,0,-.2],quaternion:[0,0,0,1]};
  const unsafe=[{layoutId:'a'},{worldVersion:'0.3.0'},{schema:2},{phase:'landed'},
    {sequence:-3},{bodyId:'unknown'},{position:[3,2]},{position:[0,0,null]},
    {velocity:[0,0,1000]},{velocity:[1,2]},{quaternion:[0,0,0,2]},{kind:'personal'},
    {kind:'orbit',bodyId:'hole'},{kind:'landed',phase:'landed',bodyId:'rings',normal:[0,1,0]}];
  db.set(key,JSON.stringify(unsafe.map(p=>({...pose,...p}))));
  const book=createJournal(bodies,storage);
  assert.deepEqual(book.anchors,[]);
  const raw=structuredClone(pose);
  book.saveAnchors([{...raw,throttle:1,maneuver:{id:'blue'},burn:true,scan:true}]);
  raw.position[0]=999;
  book.flush();
  assert.deepEqual(JSON.parse(db.get(key)),[pose]);
  assert.deepEqual(createJournal(bodies,storage).anchors,[pose]);
});
test('D01 independent observations deduplicate across tabs and survive full storage in memory',()=>{
  const {db,storage}=memory(), key='astra:observations:1';
  for (const k of [key,'astra:trail:2','astra:safe:1']) db.set(k,'{broken');
  const a=createJournal(bodies,storage), b=createJournal(bodies,storage);
  const sample={tick:5,position:[1,2,3],recoveries:0};
  for (let i=0;i<10;i++) a.sample({...sample,environment:{cloud:.8,atmosphere:.12}});
  b.sample({...sample,environment:{eclipse:.95}});
  a.flush();b.flush();
  const c=createJournal(bodies,storage);
  assert.deepEqual(c.observations.map(r=>r.kind).sort(),['cloud','eclipse']);
  assert.deepEqual(c.records,[]);
  for (const k of [key,'astra:trail:2','astra:safe:1']) assert.equal(db.get(k+':damaged'),'{broken');
  const full=createJournal(bodies,()=>({...storage(),setItem(){throw Error('quota');}}));
  full.sample({...sample,environment:{ring:.8,pressure:.8,cloud:.9}});
  full.save([{...sample,id:'belt'}]); full.flush();
  assert.equal(full.persistent,false);
  assert.equal(full.records[0].id,'belt');
  assert.deepEqual(full.observations.map(r=>r.kind).sort(),['cloud','eclipse','pressure','ring']);
});

test('D01 real safe points survive refresh without auto-start, physically invalid poses never resume',()=>{
  const {storage}=memory(), opts={...flightConfig,bodies,layoutId}, journal=createJournal(bodies,storage);
  const flight=createFlightSession(opts);
  flight.advance(1.5,()=>({mode:'guided',throttle:1}));
  const anchors=flight.safeAnchors();
  assert.ok(anchors.length>0);
  journal.saveAnchors(anchors);journal.flush();
  const read=()=>createFlightSession({...opts,anchors:createJournal(bodies,storage).anchors});
  const resumed=read();
  assert.deepEqual(resumed.snapshot().position,flightConfig.position);
  assert.equal(resumed.snapshot().throttle,0);
  assert.ok(resumed.recentSafe().distance>4);
  assert.ok(resumed.recoverRecent());
  assert.deepEqual(resumed.snapshot().position,anchors[0].position);
  assert.equal(resumed.snapshot().throttle,0);
  const target=bodies.find(b=>b.id==='blue');
  journal.saveAnchors([{...anchors[0],position:target.position.map((x,i)=>i===2?x+15:x),velocity:[0,0,-10]}]);
  journal.flush();
  const unsafe=read();
  assert.equal(unsafe.recentSafe(),null);
  assert.equal(unsafe.recoverRecent(),false);
  assert.deepEqual(unsafe.snapshot().position,flightConfig.position);
});

test('D01 / a one-tick cloud transit is journalled at the physical pose before rescue at all display rates',()=>{
  const blue=bodies.find(b=>b.id==='blue');
  const opts={...flightConfig,bodies,velocity:[0,0,-24],
    position:blue.position.map((n,i)=>n+(i===2?blue.radius+1.35:0))};
  const probe=createFlightSession(opts);
  probe.advance(5/120);
  const exact=probe.snapshot();
  assert.ok(exact.environment.cloud>.8);
  for(const hz of [10,30,60,120]) {
    const {storage}=memory(),book=createJournal(bodies,storage),flight=createFlightSession(opts);
    for(let i=0;i<hz;i++) {
      flight.advance(1/hz);
      book.sample(flight.snapshot());
    }
    assert.equal(flight.snapshot().recoveries,1);
    assert.equal(flight.snapshot().environment.cloud,0);
    book.flush();
    const log=createJournal(bodies,storage);
    assert.deepEqual(log.observations.filter(r=>r.kind==='cloud'),[
      {id:'blue',kind:'cloud',tick:5,position:exact.position,layoutId,version:'0.4.0'}
    ]);
    assert.deepEqual(log.records,[],'a crossing alone never completes a scan');
  }
});
