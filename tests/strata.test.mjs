import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies,layoutId} from '../src/catalog.mjs';
import {createResearch,researchPrefix} from '../src/research.mjs';
import {createRover,roverConfig,surfaceHeading} from '../src/rover.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {fieldSites} from '../src/field-research.mjs';
import {reliefHeight} from '../src/relief.mjs';
import {createDiscovery} from '../src/discovery.mjs';

const root=researchPrefix+'strata:'+layoutId+':';
const parts=['cap','bed','base','glass','impact'];
const sites={cap:2,bed:2,base:2,glass:3,impact:4};
const source=(k,type)=>researchPrefix+'field:ochre:'+k+':'+type;
const frame=(kind,tick=65)=>{
  const {id,normal}=fieldSites.find(s=>s.key==='ochre:'+kind);
  return {id,normal,forward:surfaceHeading(normal,[1,0,0]),tick,phase:'drive',speed:0,turn:0};
};
function fixture(mode='writable'){
  const db=new Map(),events=new EventTarget();
  const store=()=>{
    if(mode==='blocked')throw Error('denied');
    return {getItem:k=>db.get(k)??null,setItem(k,v){
      if(mode==='quota'&&k.startsWith(root))throw Error('full');
      db.set(k,v);
    },removeItem:k=>db.delete(k)};
  };
  const d=createDiscovery(bodies,store,events);
  const open=(legacy,emitter={})=>createResearch(d,store,emitter,null,legacy);
  const sync=key=>events.dispatchEvent(Object.assign(new Event('storage'),{key}));
  return {db,store,open,sync,live:()=>open(undefined,events)};
}
function pair(r,k){
  assert.equal(r.surveyField(frame(k),23).points,0);
  assert.equal(r.collectField(frame(k)).points,12);
}
function prepare(r,order=parts){
  [2,3,4].forEach(k=>pair(r,k));
  for(const id of order)assert.ok(r.strata.measure(id,frame(sites[id])).ok,id);
}

test('N3 / shared ochre field corrections agree with a cold replay, including M2 funding',async()=>{
  const {db,sync,live,open}=fixture(),r=live();
  for(const k of [2,3,4])pair(r,k);
  assert.ok(await r.install('M1'));
  assert.ok(await r.install('M2'));
  assert.equal(r.surveyField(frame(2),81).points,20);
  for(const key of [source(2,'sample'),source(2,'section')]){
    const original=db.get(key);
    for(const raw of [null,JSON.stringify(frame(3)),original]){
      if(raw===null)db.delete(key);else db.set(key,raw);
      sync(key);
      const cold=open();
      assert.equal(r.fieldPoints,cold.fieldPoints);
      assert.deepEqual(r.installed,cold.installed);
      assert.deepEqual(r.evidence,cold.evidence);
      assert.equal(r.balance,cold.balance);
    }
  }
});

test('N3 / prior sections and samples stay intact and never supply a layer or geological age',async()=>{
  const {open,db}=fixture();
  const r=open({sections:[frame(2)],samples:[frame(2)]});
  pair(r,3);pair(r,4);
  assert.equal(r.fieldPoints,36);
  assert.ok(await r.install('M1'));
  assert.ok(await r.install('M2'));
  assert.equal(r.surveyField(frame(2),51).points,20);
  const before=new Map(db);
  assert.equal(r.strata.file.ready,false);
  assert.equal(r.strata.file.water,false);
  assert.equal(r.strata.file.sites.length,3);
  assert.ok(r.strata.file.sites.every(s=>s.paired&&s.section.profile.length===121));
  assert.deepEqual(r.strata.file,open().strata.file);
  assert.deepEqual(db,before);
  for(const id of parts)assert.ok(r.strata.measure(id,frame(sites[id])).ok);
  assert.ok(r.strata.verify('water').ok);
  for(const [k,v] of before)assert.equal(db.get(k),v);
  assert.deepEqual(open().evidence,r.evidence);
  assert.equal(open().balance,28);
});

test('N3 / only a stopped, deployed rover at the matching outcrop can combine local evidence',()=>{
  const {open,db}=fixture(),r=open(),a=frame(2);
  assert.equal(r.strata.at(a),'ochre:2');
  r.surveyField(a,8);
  r.collectField(frame(3));
  assert.equal(r.strata.measure('bed',a).ok,false);
  assert.equal(r.strata.measure('glass',frame(3)).ok,false);
  r.collectField(a);
  for(const bad of [null,{...a,phase:'deploy'},{...a,phase:'return'},{...a,dive:{}},
    {...a,id:'blue'},{...a,normal:[0,0,1]},{...a,forward:a.normal},{...a,normal:[NaN,0,0]},
    {...a,tick:-1},{...a,speed:-.01},{...a,turn:1}]){
    assert.equal(r.strata.at(bad),'');
    assert.equal(r.strata.measure('bed',bad).ok,false);
  }
  for(const id of ['glass','impact','__proto__','',null])assert.equal(r.strata.measure(id,a).ok,false);
  assert.ok(![...db.keys()].some(k=>k.startsWith(root)));
  assert.ok(r.strata.measure('bed',a).ok);
  assert.equal(r.strata.file.water,true);
  assert.equal(r.strata.file.ready,false);
  assert.equal(r.strata.verify('water').ok,false);
  assert.equal(r.balance,12);
});

test('N3 / real deployment, survey and two seconds of sampling make every onsite measurement reachable',()=>{
  const {store,open}=fixture(),r=open(),body=bodies.find(b=>b.id==='ochre');
  const hz=flightConfig.stepHz;
  for(const k of [4,3,2]){
    const {id,normal,forward}=frame(k),rover=createRover(bodies,store,r);
    const radius=body.radius+reliefHeight(id,normal)+.04;
    assert.ok(rover.deploy({landed:id,position:normal.map((v,i)=>body.position[i]+v*radius),forward}));
    for(let i=0;i<Math.round(roverConfig.transferSeconds*hz);i++)rover.step();
    const car=rover.state;
    assert.equal(r.strata.at(car),'ochre:'+k);
    r.surveyField(car,car.tick);
    for(let i=0;i<roverConfig.scanSeconds*hz;i++)rover.step({scan:true});
    for(const part of parts.filter(p=>sites[p]===k))assert.ok(r.strata.measure(part,car).ok);
  }
  assert.ok(r.strata.file.ready&&!r.strata.file.solved);
  assert.equal(r.balance,36);
});

test('N3 / each reference needs the corresponding wall layer, inference is independent of visit order and rover clock',()=>{
  const {open,db}=fixture();
  let r=open();
  for(const k of [3,4,2])pair(r,k);
  for(const [i,id] of ['glass','impact','base','cap','bed'].entries()){
    assert.ok(r.strata.measure(id,frame(sites[id],920-i*200)).ok);
    r=open();
    const f=r.strata.file;
    assert.equal(f.lower,i>=2);assert.equal(f.upper,i>=3);
    assert.equal(f.water,i===4);assert.equal(f.ready,i===4);
    assert.equal(f.solved,false);
    if(!f.ready)assert.equal(r.strata.verify('water').ok,false);
  }
  const {readings}=r.strata.file;
  assert.ok(Object.isFrozen(readings.bed.normal)&&Object.isFrozen(readings));
  for(const [id,age,error] of [['impact',238,4],['glass',164,3]]){
    const item=readings[id];
    assert.equal(item.age,age);assert.equal(item.error,error);
    assert.equal(Math.round(-100*Math.log2(item.fraction)),age);
  }
  assert.equal(readings.bed.age,undefined);
  assert.equal(readings.cap.marker,readings.glass.marker);
  assert.equal(readings.base.marker,readings.impact.marker);
  const ready=new Map(db);
  for(const id of ['wind','built','reversed','__proto__',null]){
    const attempt=r.strata.verify(id);
    assert.ok(!attempt.ok&&attempt.message);
    assert.ok(!r.strata.file.solved);
  }
  assert.deepEqual(db,ready);
  assert.ok(r.strata.verify('water').ok);
  const done=new Map(db);
  for(const id of parts)assert.ok(r.strata.measure(id,frame(sites[id],4555)).ok);
  assert.ok(r.strata.verify('water').ok);
  assert.ok(open().strata.file.solved);
  assert.deepEqual(db,done);
  const forward=fixture().open();
  prepare(forward);
  assert.ok(forward.strata.verify('water').ok);
  assert.equal(r.balance,forward.balance);
  assert.equal(r.balance,36);
});

test('N3 / a single missing reading or field prerequisite withdraws only dependent inferences',()=>{
  const {open,db}=fixture(),r=open();
  prepare(r);r.strata.verify('water');
  for(const key of [...parts.map(k=>root+k),root+'case',...[2,3,4].flatMap(k=>[source(k,'sample'),source(k,'section')])]){
    const original=db.get(key);
    db.delete(key);
    const {water,lower,upper,ready,solved}=open().strata.file;
    assert.equal(solved,false,key);
    assert.equal(ready,key===root+'case');
    assert.equal(water,!(key===root+'bed'||key.includes('ochre:2')));
    assert.equal(lower,!(key===root+'base'||key===root+'impact'||/ochre:[24]/.test(key)));
    assert.equal(upper,!(key===root+'cap'||key===root+'glass'||/ochre:[23]/.test(key)));
    db.set(key,original);
  }
  assert.ok(open().strata.file.solved);
});

test('N3 / swapped layers, synthetic ages, detached verdicts and substituted measurements never authenticate',()=>{
  const {open,db}=fixture(),r=open();
  prepare(r);r.strata.verify('water');
  const original=new Map(db);
  for(const [part,patch] of [
    ['bed',{layer:'cap'}],['base',{site:'ochre:4'}],['glass',{age:238}],
    ['glass',{error:null}],['glass',{fraction:0}],['glass',{marker:'I-42'}],
    ['impact',{age:undefined}],['bed',{tick:1.25}],['cap',{normal:frame(3).normal}],
    ['cap',{v:2}],['bed',{points:900}],['case',{choice:'wind'}],
  ]){
    const k=root+part;
    const fake=JSON.stringify({...JSON.parse(original.get(k)),...patch});
    db.set(k,fake);
    const cold=open();
    assert.equal(cold.strata.file.solved,false,part);
    if(part!=='case')assert.equal(cold.strata.file.readings[part],null);
    assert.equal(cold.balance,36);
    assert.equal(db.get(k+':damaged'),fake);
    db.set(k,original.get(k));
  }
  db.set(root+'base',db.get(root+'cap'));
  db.set(root+'cap',original.get(root+'base'));
  assert.ok(!open().strata.file.solved);
  db.set(root+'base',original.get(root+'base'));
  db.set(root+'cap',original.get(root+'cap'));
  const {normal}=frame(3);
  db.set(source(3,'section'),JSON.stringify({...frame(3),forward:surfaceHeading(normal,[0,1,0])}));
  assert.equal(open().strata.file.readings.glass,null);
  db.set(source(3,'section'),original.get(source(3,'section')));
  db.set(source(3,'sample'),JSON.stringify(frame(3,66)));
  assert.equal(open().strata.file.readings.glass,null);
  const bare=fixture();
  bare.db.set(root+'case',original.get(root+'case'));
  assert.ok(!bare.open().strata.file.solved);
});

test('N3 / two pages merge independent readings and withdraw stale proofs even before a storage event',()=>{
  const {live,db,sync,open}=fixture(),a=live(),b=live();
  prepare(a,['base','bed','cap','glass']);
  assert.ok(b.strata.measure('impact',frame(4,32)).ok);
  assert.ok(a.strata.verify('water').ok);
  sync(root+'case');
  assert.deepEqual(a.strata.file,b.strata.file);
  for(const k of [root+'bed',source(3,'section'),source(2,'sample'),root+'impact',root+'case']){
    const old=db.get(k);
    db.delete(k);
    if(k!==root+'case')assert.equal(a.strata.verify('water').ok,false);
    sync(k);
    assert.ok(!a.strata.file.solved&&!b.strata.file.solved);
    assert.deepEqual(b.strata.file,open().strata.file);
    db.set(k,old);
    sync(k);
    assert.ok(a.strata.file.solved&&b.strata.file.solved);
  }
  db.delete(root+'impact');
  assert.ok(!a.strata.verify('water').ok);
  assert.ok(b.strata.measure('impact',frame(4,32)).ok);
  assert.ok(!open().strata.file.solved);
  assert.ok(b.strata.verify('water').ok);
  assert.ok(open().strata.file.solved);
  assert.equal(b.balance,36);
});

for(const mode of ['blocked','quota'])test('N3 / '+mode+' storage does not erase in-session readings',()=>{
  const r=fixture(mode).open();
  prepare(r);
  assert.equal(r.persistent,false);
  assert.ok(r.strata.verify('water').ok);
  assert.ok(r.strata.file.solved);
  assert.equal(r.balance,36);
});

test('N3 / matching a repaired field source preserves the old readings but cannot answer for the pilot',()=>{
  for(const type of ['sample','section']){
    const {open,db,sync,live}=fixture(),r=live();
    prepare(r);
    assert.ok(r.strata.verify('water').ok);
    const key=source(2,type),before=db.get(root+'case');
    db.delete(key);sync(key);
    assert.ok(!r.strata.file.water&&!r.strata.file.solved);
    if(type==='sample')r.collectField(frame(2));
    else r.surveyField(frame(2),471);
    assert.deepEqual(r.strata.file,open().strata.file);
    assert.ok(r.strata.file.ready&&!r.strata.file.solved);
    assert.equal(db.get(root+'case:damaged'),before);
    assert.ok(r.strata.verify('water').ok);
    assert.equal(open().balance,36);
  }
});

test('N3 / a quota failure cannot persist an answer detached from the failed reading',()=>{
  const {store,db,open}=fixture();
  const storage=()=>({...store(),setItem(k,v){
    if(k===root+'impact')throw Error('quota');
    db.set(k,v);
  }});
  const r=createResearch(createDiscovery(bodies,storage,{}),storage,{},null);
  prepare(r);
  assert.equal(r.persistent,false);
  assert.ok(r.strata.verify('water').ok);
  assert.ok(r.strata.file.solved);
  assert.ok(!db.has(root+'case')&&!db.has(root+'impact'));
  assert.ok(!open().strata.file.solved);
  assert.ok(!db.has(root+'case:damaged'));
});
