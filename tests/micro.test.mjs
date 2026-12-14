import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies,layoutId} from '../src/catalog.mjs';
import {createResearch,researchPrefix} from '../src/research.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {bayNormal} from '../src/echo-bay.mjs';
import {fieldSites} from '../src/field-research.mjs';
import {createRover,surfaceHeading,surfaceNormal} from '../src/rover.mjs';

const blue='sample:blue:2',sample='astra:discovery:1:'+blue;
const root=researchPrefix+'micro:'+layoutId+':',first=researchPrefix+'B1:'+blue;
const bed=researchPrefix+'strata:'+layoutId+':bed';
const modes=['light','dark'];
const read=(r,key,p=0,t=200)=>r.micro.observe(key,p,t,modes);
const key=(k,p)=>root+k+':'+p;
const specimen={id:'blue',tick:90,normal:bayNormal(0,.7)};
const polar={id:'blue',tick:94,normal:surfaceNormal('blue',87,0)};
const ice={id:'drift',tick:95,normal:[0,0,1]};
const {normal}=fieldSites.find(s=>s.key==='ochre:2');
const pose={id:'ochre',normal,forward:surfaceHeading(normal,[1,0,0]),tick:55,phase:'drive',speed:0,turn:0};
function fixture(mode=''){
  const db=new Map(),events=new EventTarget(),reads=[];
  const store=()=>{
    if(mode==='blocked')throw Error('denied');
    return {getItem:k=>{reads.push(k);return db.get(k)??null},setItem(k,v){
      if(k===mode)throw Error('quota');
      db.set(k,v);
    },removeItem:k=>db.delete(k)};
  };
  const open=(emitter={})=>{
    const d=createDiscovery(bodies,store,emitter);
    return {d,r:createResearch(d,store,emitter,null)};
  };
  const live=()=>open(events);
  const sync=k=>events.dispatchEvent(Object.assign(new Event('storage'),{key:k,newValue:db.get(k)??null}));
  async function start(){
    const {d,r}=live();
    d.land('blue');d.sample(specimen);
    assert.ok(await r.install('B1'));
    return {r,d};
  }
  return {db,reads,open,live,start,sync};
}
function layer(r){
  r.surveyField(pose,12);r.collectField(pose);
  assert.ok(r.strata.measure('bed',pose).ok);
}
function finish(r){
  layer(r);
  for(const [k,i] of [[blue,4],['control',0],[blue,1],['sand',3]])assert.ok(read(r,k,i).ok);
  assert.ok(r.micro.verify('possible').ok);
}

test('N4 / all six legacy B1 choices allow independent repeat exposures, no reward or replacement',async()=>{
  for(let p=0;p<6;p++){
    const {start,open,db}=fixture(),{r}=await start();
    assert.equal(r.complete('B1',{...specimen,tick:100,sample:blue,particle:p}),16);
    const original=new Map(db),again=open().r;
    assert.deepEqual(again.micro.file.observations,[]);
    assert.deepEqual(db,original);
    for(const i of [1,4,p]){
      const visit=read(again,blue,i);
      assert.ok(visit.ok);assert.equal(visit.points,0);
      const copy=new Map(db);
      assert.ok(again.micro.observe(blue,i,133,['dark','light']).ok);
      assert.deepEqual(db,copy);
    }
    const fresh=open().r;
    assert.equal(fresh.balance,17);assert.equal(fresh.spent,12);
    assert.equal(fresh.evidence.length,1);assert.equal(fresh.evidence[0].particle,p);
    assert.equal(fresh.micro.file.observations.length,new Set([1,4,p]).size);
    assert.equal(fresh.micro.file.water,blue);assert.equal(fresh.micro.file.solved,false);
    for(const [k,v] of original)assert.equal(db.get(k),v);
  }
});

test('N4 / no modes, partial fields, bad input, missing sample or missing B1 earn nothing',async()=>{
  const {open,start,db}=fixture(),bare=open().r;
  assert.equal(read(bare,'control').ok,false);
  const {r}=await start(),before=new Map(db);
  for(const bad of [null,1,[],['light'],['dark'],['light','light'],['light','wrong','dark']]){
    assert.equal(r.micro.observe(blue,1,17,bad).ok,false);
  }
  for(const k of ['sample:blue:9','sample:drift:0','sand',null,'__proto__','',17])assert.equal(read(r,k).ok,false);
  for(const [k,p,t] of [[blue,-1],[blue,'2'],[blue,6],['control',1],[blue,0,-1],[blue,0,1.2],[blue,0,NaN]])
    assert.equal(read(r,k,p,t).ok,false);
  assert.deepEqual(db,before);
  assert.equal(r.balance,1);
  assert.equal(r.micro.file.observations.length,0);
});

test('N4 / any water source including polar water needs two rings on the same slide',async()=>{
  const {start,open}=fixture(),{d,r}=await start();
  d.sample(polar);d.sample(ice);
  const other='sample:blue:5',frost=d.evidence.find(e=>e.type==='sample'&&e.id==='drift').key;
  assert.equal(read(r,blue,1).points,16);
  for(let p=0;p<6;p++)assert.equal(read(r,frost,p).points,0);
  for(const i of [1,1,0,2,3,5])assert.equal(read(r,other,i).points,0);
  assert.equal(r.micro.file.water,null);
  assert.equal(r.micro.file.sand,false);
  assert.equal(read(r,other,4).points,0);
  const fresh=open().r;
  assert.equal(fresh.micro.file.water,other);
  assert.equal(fresh.evidence.length,3);assert.equal(fresh.balance,27);
  assert.equal(fresh.micro.file.observations.length,13);
  assert.ok(fresh.micro.file.observations.every(o=>Object.isFrozen(o)&&Object.isFrozen(o.source)));
});

test('N3/N4 / a middle layer, a control and repeated water structures support only a possibility',async()=>{
  const {start,db,open}=fixture(),{r}=await start();
  r.surveyField(pose,12);r.collectField(pose);
  r.strata.measure('cap',pose);r.strata.measure('base',pose);
  assert.ok(!read(r,'sand').ok);
  assert.ok(r.strata.measure('bed',pose).ok);
  assert.ok(!r.strata.file.ready);
  for(const [k,i] of [['sand',2],['sand',3],['control',0],[blue,1],[blue,4]]){
    assert.ok(!r.micro.verify('possible').ok);
    assert.ok(read(r,k,i).ok);
    if(k==='sand')assert.equal(r.micro.file.sand,i===3);
  }
  assert.ok(r.micro.file.ready&&!r.micro.file.solved);
  const before=new Map(db);
  for(const id of ['bubble','kin','certain',null,'','__proto__']){
    const result=r.micro.verify(id);
    assert.ok(!result.ok&&result.message);assert.ok(!r.micro.file.solved);
  }
  assert.deepEqual(db,before);
  assert.ok(r.micro.verify('possible').ok);
  const after=new Map(db);
  assert.ok(r.micro.verify('possible').ok);assert.deepEqual(db,after);
  assert.ok(open().r.micro.file.solved);
  assert.ok(!r.strata.file.solved);assert.equal(r.balance,29);
});

test('N4 / first measured source stays cited even when an earlier slide or grain is added',async()=>{
  const {start,db,open}=fixture(),{r,d}=await start();
  layer(r);
  d.sample(polar);
  const other='sample:blue:5';
  for(const [k,p] of [[other,1],[other,4],['control',0],['sand',3]])assert.ok(read(r,k,p).ok);
  assert.ok(r.micro.verify('possible').ok);
  const saved=db.get(root+'case');
  for(const [k,p] of [[blue,1],[blue,4],['sand',0]])assert.ok(read(r,k,p).ok);
  const active=open().r.micro.file;
  assert.ok(active.solved);assert.equal(active.water,other);
  assert.equal(db.get(root+'case'),saved);
  db.delete(key('sand',3));
  const next=open().r;
  assert.ok(next.micro.file.ready&&!next.micro.file.solved);
  assert.ok(next.micro.verify('possible').ok);
  assert.ok(open().r.micro.file.solved);
});

test('N4 / damaged or swapped images, mode, shape, sample and conclusion are never trusted',async()=>{
  const {start,db,open}=fixture(),{r}=await start();
  finish(r);
  const original=new Map(db);
  const image=key(blue,1);
  for(const [k,patch] of [[image,{tick:1.4}],[image,{v:0}],[image,{key:'sand'}],
    [image,{particle:4}],[image,{modes:['dark']}],[image,{shape:'flake'}],[image,{points:16}],
    [image,{source:null}],[key('sand',3),{source:JSON.parse(db.get(image)).source}],
    [root+'case',{choice:'kin'}],[root+'case',{basis:[]}]]){
    const raw=JSON.stringify({...JSON.parse(original.get(k)),...patch});
    db.set(k,raw);
    const fresh=open().r;
    assert.equal(fresh.micro.file.solved,false,k);
    assert.equal(fresh.micro.file.ready,k===root+'case');
    assert.equal(fresh.balance,29);assert.equal(db.get(k+':damaged'),raw);
    db.set(k,original.get(k));
  }
  for(const k of [image,key('sand',3),bed,sample,first]){
    const raw=JSON.parse(original.get(k));
    db.set(k,JSON.stringify({...raw,tick:raw.tick+1}));
    assert.equal(open().r.micro.file.solved,false);
    db.set(k,original.get(k));
  }
  const bare=fixture();
  bare.db.set(root+'case',original.get(root+'case'));
  assert.equal(bare.open().r.micro.file.solved,false);
});

test('N4 / a repaired observation needs a fresh decision, including identical pose and timestamp',async()=>{
  const {start,db,open}=fixture(),{r}=await start();
  finish(r);
  const original=db.get(root+'case'),image=key('sand',3);
  db.set(image,'{');
  const next=open().r;
  assert.ok(!next.micro.file.solved&&!next.micro.file.sand);
  assert.ok(read(next,'sand',3).ok);
  assert.equal(db.get(image+':damaged'),'{');
  assert.equal(db.get(root+'case:damaged'),original);
  assert.ok(!open().r.micro.file.solved);
  assert.ok(next.micro.verify('possible').ok);
  assert.ok(open().r.micro.file.solved);
});

test('N4 / two tabs can merge readings, never repeat first reward, and withdraw before storage notification',async()=>{
  const {start,db,open,sync,live}=fixture(),{r:a}=await start();
  const b=live().r;
  layer(a);
  assert.equal(read(a,blue,1).points,16);
  assert.equal(read(b,blue,4).points,0);
  assert.ok(read(a,'control').ok);
  assert.ok(read(b,'sand',3).ok);
  assert.ok(a.micro.verify('possible').ok);
  sync(root+'case');
  assert.deepEqual(a.micro.file,b.micro.file);
  assert.equal(a.balance,b.balance);
  for(const k of [key(blue,1),key('control',0),key('sand',3),bed,researchPrefix+'field:ochre:2:section',sample,first,researchPrefix+'installed',root+'case']){
    const raw=db.get(k);db.delete(k);
    if(k!==root+'case')assert.ok(!a.micro.verify('possible').ok,k);
    sync(k);
    const cold=open().r;
    for(const screen of [a,b]){
      assert.deepEqual(screen.micro.file,cold.micro.file,k);assert.equal(screen.balance,cold.balance,k);
      assert.ok(!screen.micro.file.solved,k);
    }
    db.set(k,raw);sync(k);
    assert.ok(a.micro.file.solved&&b.micro.file.solved,k);
    assert.equal(a.balance,29);
  }
});

for(const mode of ['blocked',key('control',0),first])test('N4 / '+mode+' retains current session but never saves dependent conclusions',async()=>{
  const {start,db,open}=fixture(mode),{r}=await start();
  finish(r);
  assert.equal(r.persistent,false);
  assert.ok(r.micro.file.solved);
  assert.equal(r.balance,29);
  assert.ok(!db.has(root+'case'));
  assert.ok(!open().r.micro.file.solved);
});

test('N4 / unopened specimens do not trigger per-grain reads on an empty save',()=>{
  const {reads,open}=fixture();
  open();
  assert.equal(reads.filter(k=>k.startsWith(root+'sample:')).length,0);
});

test('N4 / comparisons cannot borrow a complete pair from another selected sample',async()=>{
  const {start,open,db}=fixture(),{r,d}=await start();
  const other='sample:blue:5';
  d.sample(polar);
  layer(r);
  assert.equal(r.micro.file.sandParticle,null);
  for(const [k,p] of [[other,1],[blue,1],[blue,4],['control',0],['sand',3]])assert.ok(read(r,k,p).ok);
  assert.equal(r.micro.file.sandParticle,3);
  const before=new Map(db);
  for(const bad of [other,'control','sand','sample:blue:1',null,42,{}]){
    assert.equal(r.micro.verify('possible',bad).ok,false);
    assert.ok(!r.micro.file.solved);
  }
  assert.deepEqual(db,before);
  assert.ok(read(r,other,4).ok);
  assert.ok(r.micro.verify('possible',other).ok);
  const saved=db.get(root+'case');
  assert.ok(read(r,'sand',0).ok);
  const second=open().r;
  assert.ok(second.micro.file.solved);
  assert.equal(second.micro.file.water,other);
  assert.equal(second.micro.file.sandParticle,3);
  assert.ok(second.micro.verify('possible',blue).ok);
  assert.equal(db.get(root+'case'),saved);
});

test('N4 / replacing a water source at the same regional key withdraws only dependent findings',async()=>{
  const {start,open,db,sync}=fixture(),{r,d}=await start();
  d.sample(polar);
  finish(r);
  const original=db.get(sample);
  for(const value of [JSON.stringify({...JSON.parse(original),tick:131}),'{',original]){
    db.set(sample,value);sync(sample);
    const cold=open();
    assert.deepEqual(d.info('blue'),cold.d.info('blue'));
    assert.equal(d.points,cold.d.points);
    assert.deepEqual(r.micro.file,cold.r.micro.file);
    assert.equal(r.balance,cold.r.balance);
    assert.ok(r.micro.file.control&&r.micro.file.sand);
    assert.equal(r.micro.file.solved,value===original);
  }
});

test('N3/N4 / exact repairs of the missing wall source recover old images but require confirmation',async()=>{
  for(const k of [bed,researchPrefix+'field:ochre:2:sample',researchPrefix+'field:ochre:2:section']){
    const {start,open,db,sync}=fixture(),{r}=await start();
    finish(r);
    const original=db.get(root+'case');
    db.delete(k);sync(k);
    assert.ok(!r.micro.file.solved&&!r.micro.file.sand);
    assert.ok(r.micro.file.control&&r.micro.file.water===blue);
    if(k===bed)assert.ok(r.strata.measure('bed',pose).ok);
    else if(k.endsWith(':sample'))r.collectField(pose);
    else r.surveyField(pose,120);
    assert.deepEqual(r.micro.file,open().r.micro.file);
    assert.ok(r.micro.file.ready&&!r.micro.file.solved,k);
    assert.equal(db.get(root+'case:damaged'),original);
    assert.ok(r.micro.verify('possible').ok);
    assert.ok(open().r.micro.file.solved);
  }
});

test('N4 / a legacy rover copy is only imported on a cold launch, withdrawal is immediate in live tabs',async()=>{
  const {start,db,sync,open}=fixture(),{r}=await start();
  finish(r);
  const specimenLog='astra:specimens:1';
  db.set(specimenLog,JSON.stringify([specimen]));
  const cold=()=>{
    const store=()=>({getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v)});
    const d=createDiscovery(bodies,store);
    d.importLegacy({samples:createRover(bodies,store).samples});
    return createResearch(d,store);
  };
  db.delete(sample);sync(sample);
  assert.ok(!r.micro.file.solved&&!r.micro.file.water);
  assert.ok(!db.has(sample));
  assert.ok(cold().micro.file.solved);
  sync(sample);
  assert.ok(r.micro.file.solved);
  db.set(specimenLog,JSON.stringify([{...specimen,tick:855}]));
  db.delete(sample);sync(sample);
  assert.ok(!cold().micro.file.solved);
  assert.equal(open().r.micro.file.water,null);
});

test('N4 / isolated damage notifications and rereads never rewrite the same quarantine slot',async()=>{
  const {start,db,sync}=fixture(),{r}=await start();
  finish(r);
  const k=key('control',0);
  db.set(k,'{');
  sync(k);
  assert.ok(!r.micro.file.control&&!r.micro.file.solved);
  const writes=[],original=db.set.bind(db);
  db.set=(name,value)=>{writes.push(name);return original(name,value)};
  sync(k+':damaged');sync(root+'case:damaged');
  assert.ok(!r.micro.verify('possible').ok);
  assert.deepEqual(writes,[]);
});

test('N4 / quota on the control keeps independent local images when another tab withdraws evidence',async()=>{
  for(const loss of [key(blue,4),bed,sample]){
    const {start,db,sync,open}=fixture(key('control',0)),{r}=await start();
    finish(r);
    const original=db.get(loss);
    assert.ok(original);
    assert.ok(!db.has(key('control',0))&&!db.has(root+'case'));
    db.delete(loss);sync(loss);
    const now=r.micro.file;
    assert.ok(!now.solved&&now.control);
    assert.equal(now.sand,loss!==bed);
    assert.equal(now.water,loss===bed?blue:null);
    assert.equal(r.balance,open().r.balance);
    assert.equal(r.micro.verify('possible').ok,false);
    db.set(loss,original);sync(loss);
    assert.ok(r.micro.file.solved);
    assert.ok(!open().r.micro.file.solved);
    assert.equal(r.persistent,false);
  }
});

test('N4 / repairing an image after a quota fault cannot silently restore a local verdict',async()=>{
  const {start,db,sync,open}=fixture(key('control',0)),{r}=await start();
  finish(r);
  const k=key(blue,4);
  db.delete(k);sync(k);
  assert.ok(!r.micro.file.solved);
  assert.ok(read(r,blue,4).ok);
  assert.ok(r.micro.file.ready&&!r.micro.file.solved);
  assert.ok(!db.has(k)&&!db.has(root+'case'));
  assert.ok(r.micro.verify('possible').ok);
  assert.ok(!open().r.micro.file.solved);
});
