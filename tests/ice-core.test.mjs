import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies,layoutId} from '../src/catalog.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch,researchPrefix} from '../src/research.mjs';
import {fieldSites} from '../src/field-research.mjs';
import {surfaceHeading,surfaceNormal,surfaceRegion} from '../src/rover.mjs';
import {bayNormal} from '../src/echo-bay.mjs';

const root=researchPrefix+'ice:'+layoutId+':';
const depths=[0,3,6,10,14],modes=['light','dark'];
const core=d=>root+'core:'+d,view=d=>root+'view:'+d;
const mark=root+'mark',peak=root+'case',link=root+'link';
const field=researchPrefix+'field:drift:4:',bed=researchPrefix+'strata:'+layoutId+':bed';
const slide=(key,i)=>researchPrefix+'micro:'+layoutId+':'+key+':'+i;
const water='sample:blue:2',control=slide('control',0),sand=slide('sand',3);
function carAt(key){
  const {id,normal}=fieldSites.find(s=>s.key===key);
  return {id,normal,forward:surfaceHeading(normal,[1,0,0]),tick:70,phase:'drive',speed:0,turn:0};
}
const car=carAt('drift:4'),wall=carAt('ochre:2');
function fixture(mode=''){
  const db=new Map(),events=new EventTarget();
  const store=()=>{
    if(mode==='blocked')throw Error('denied');
    return {getItem:k=>db.get(k)??null,setItem(k,v){
      if(k===mode)throw Error('quota');
      db.set(k,v);
    },removeItem:k=>db.delete(k)};
  };
  function open(emitter={}){
    const d=createDiscovery(bodies,store,emitter);
    return {d,r:createResearch(d,store,emitter,null)};
  }
  const sync=k=>events.dispatchEvent(Object.assign(new Event('storage'),{key:k,newValue:db.get(k)??null}));
  const live=()=>open(events);
  async function start(){
    const {d,r}=live();
    r.surveyField(car,70);r.collectField(car);
    assert.ok(await r.install('B1'));
    return {d,r};
  }
  return {db,live,start,sync,open};
}
function cores(r){
  for(const depth of depths){
    assert.ok(r.ice.take(depth,{...car,tick:70+depth}).ok);
    assert.ok(r.ice.inspect(depth,100+depth,modes).ok);
  }
  assert.ok(r.ice.mark(10).ok);
  assert.ok(r.ice.verify().ok);
}
function slides(r,d){
  d.sample({id:'blue',normal:bayNormal(0,.7),tick:40});
  r.collectField(wall);r.surveyField(wall,70);
  assert.ok(r.strata.measure('bed',wall).ok);
  for(const [k,i] of [[water,1],[water,4],['sand',3],['control',0]])
    assert.ok(r.micro.observe(k,i,80,modes).ok);
}
function finish(r,d){
  cores(r);slides(r,d);
  assert.ok(r.ice.propose('deposit').ok);
}

test('N3 / pre-existing drift sample, paired resource and B1 ice slides have no depth',async()=>{
  const {start,open,db}=fixture(),{r,d}=await start();
  d.sample(car);
  const sample=d.evidence.find(e=>e.type==='sample'&&e.id==='drift');
  assert.equal('depth' in sample,false);
  assert.equal('depth' in r.field('drift:4').sample,false);
  for(let i=0;i<6;i++)assert.ok(r.micro.observe(sample.key,i,111,modes).ok);
  const before=new Map(db),fresh=open().r;
  assert.ok(fresh.ice,'missing depth investigation');
  assert.deepEqual(fresh.ice.file.cores,[]);
  assert.deepEqual(fresh.ice.file.views,[]);
  for(const depth of depths)assert.ok(!fresh.ice.inspect(depth,130,modes).ok);
  assert.ok(!fresh.ice.verify().ok&&!fresh.ice.propose('deposit').ok);
  assert.deepEqual(db,before);
});

test('N3 / only a stopped rover and both original field records at the platform permit extraction',async()=>{
  const {open,db}=fixture(),{r}=open();
  assert.ok(!r.ice.take(0,car).ok);
  r.surveyField(car,70);
  assert.ok(!r.ice.take(10,car).ok);
  const other=carAt('drift:2');
  r.collectField(other);r.surveyField(other,70);
  assert.ok(!r.ice.take(10,car).ok);
  r.collectField(car);
  const before=new Map(db);
  for(const pose of [null,other,wall,...[{phase:'dock'},{dive:true},{speed:.01},{turn:.01},{normal:[1,1,1]},
    {forward:car.normal},{forward:[0,0,0]},{tick:-1},{tick:1.5}].map(p=>({...car,...p}))]){
    assert.ok(!r.ice.at(pose));assert.ok(!r.ice.take(10,pose).ok);
  }
  for(const depth of ['10',-1,null,1,3.5,NaN,15,Infinity,{}])assert.ok(!r.ice.take(depth,car).ok);
  assert.deepEqual(db,before);
  assert.ok(r.ice.at(car)&&r.ice.take(10,car).ok);
  assert.ok(!r.ice.inspect(10,100,modes).ok);
  const cold=open().r;
  assert.deepEqual(cold.ice.file.cores,r.ice.file.cores);
  assert.ok(await cold.install('B1'));
  for(const fields of [null,{},[],['light'],['dark'],['light','light'],['light','dark','unknown']])
    assert.ok(!cold.ice.inspect(10,100,fields).ok);
  for(const t of [-1,1.2,Infinity])assert.ok(!cold.ice.inspect(10,t,modes).ok);
  assert.ok(!cold.ice.mark(10).ok);
  assert.ok(cold.ice.inspect(10,100,['dark','light']).ok);
  assert.ok(cold.ice.mark(10).ok&&!cold.ice.verify().ok);
});

test('N3 / unordered stops reference one bore, keep actual poses and preserve the original samples and wallet',async()=>{
  const {start,open,db}=fixture(),{r}=await start();
  const balance=r.balance,prior=new Map(db);
  const n=car.normal.map((x,i)=>x*Math.cos(.001)+car.forward[i]*Math.sin(.001));
  const parked={...car,normal:n,forward:surfaceHeading(n,car.forward)};
  const region=surfaceRegion(car.id,car.normal);
  assert.ok(depths.at(-1)<region.thickness);assert.match(region.reading,/-66.3/);
  for(const d of [14,6,3,0,10]){
    assert.ok(!r.ice.mark(d).ok&&!r.ice.verify().ok);
    assert.ok(r.ice.take(d,{...(d?parked:car),tick:70+d}).ok);
    assert.ok(r.ice.inspect(d,100+d,modes).ok);
    const copy=new Map(db);
    assert.ok(r.ice.take(d,car).ok&&r.ice.inspect(d,200,modes).ok);
    assert.deepEqual(db,copy);
  }
  const fresh=open().r,{cores,views,ready,marked,solved}=fresh.ice.file;
  assert.deepEqual(cores.map(c=>c.depth),depths);
  assert.deepEqual(cores.map(c=>c.temperature),[-66.3,-63,-58,-52,-46]);
  assert.ok(cores.every(c=>Object.isFrozen(c)&&Object.isFrozen(c.bore)&&c.tick===70+c.depth));
  for(const c of cores){assert.deepEqual(c.bore,car.normal);assert.deepEqual(c.normal,c.depth?n:car.normal)}
  assert.deepEqual(views.map(v=>v.rings),[2,1,3,4,2]);
  assert.deepEqual(views.map(v=>v.groups),[0,0,0,3,0]);
  assert.ok(views.every(v=>v.tick===100+v.depth&&Object.isFrozen(v)&&Object.isFrozen(v.source)));
  assert.ok(ready&&!solved);assert.equal(marked,null);
  assert.equal(fresh.balance,balance);assert.deepEqual(fresh.evidence,[]);
  for(const [k,v] of prior)assert.equal(db.get(k),v);
});

test('N3 / mark a single reviewed depth, correct a ring-only match, explicitly verify and revisit',async()=>{
  const {start,open,db}=fixture(),{r,d}=await start();
  for(const depth of [0,3,10,14]){
    assert.ok(r.ice.take(depth,car).ok&&r.ice.inspect(depth,100,modes).ok);
  }
  assert.ok(r.ice.mark(10).ok&&!r.ice.verify().ok);
  assert.ok(r.ice.take(6,car).ok&&!r.ice.verify().ok);
  assert.ok(r.ice.inspect(6,103,modes).ok);
  for(const wrong of [0,3,6,14]){
    assert.ok(r.ice.mark(wrong).ok);
    assert.equal(open().r.ice.file.marked,wrong);
    const before=new Map(db),result=r.ice.verify();
    assert.ok(!result.ok&&result.message);assert.deepEqual(db,before);
  }
  assert.ok(r.ice.mark(10).ok&&r.ice.verify().ok);
  assert.ok(open().r.ice.file.solved&&!r.ice.propose('deposit').ok);
  slides(r,d);
  assert.ok(!r.strata.file.solved&&!r.micro.file.solved);
  const before=new Map(db);
  for(const choice of ['surface','kin','native','',{},null,'__proto__']){
    const result=r.ice.propose(choice);assert.ok(!result.ok&&result.message);
  }
  assert.deepEqual(db,before);
  assert.ok(r.ice.propose('deposit').ok&&open().r.ice.file.linked);
  const after=new Map(db);
  assert.ok(r.ice.mark(10).ok&&r.ice.verify().ok&&r.ice.propose('deposit').ok);
  assert.deepEqual(db,after);
  assert.ok(r.ice.mark(0).ok);
  assert.ok(!r.ice.file.solved&&!open().r.ice.file.linked);
  assert.ok(r.ice.mark(10).ok&&!open().r.ice.file.solved);
  assert.equal(r.balance,33);
});

test('N3 / altered frames, depths, field references, shapes, marks and decisions are isolated separately',async()=>{
  const {start,open,db}=fixture(),{r,d}=await start();
  finish(r,d);
  const json=k=>JSON.parse(db.get(k)),source=core(10),photo=view(10);
  for(const [key,patch] of [
    [source,{v:2}],[source,{site:'drift:3'}],[source,{depth:0}],[source,{temperature:0}],
    [source,{tick:1.5}],[source,{bore:wall.normal}],[source,{normal:wall.normal}],[source,{forward:car.normal}],
    [source,{sample:json(field+'section')}],[source,{section:json(field+'sample')}],[source,{points:16}],
    [photo,{tech:'S2'}],[photo,{depth:14}],[photo,{tick:-1}],[photo,{modes:['light']}],[photo,{groups:2}],
    [photo,{rings:3}],[photo,{source:json(core(0))}],[mark,{depth:0}],[mark,{source:json(view(14))}],
    [peak,{basis:json(peak).basis.reverse()}],[peak,{depth:6}],[peak,{solved:true}],
    [link,{choice:'kin'}],[link,{basis:json(link).basis.slice(0,2)}],[link,{peak:null}]]){
    const before=db.get(key),raw=JSON.stringify({...json(key),...patch});
    db.set(key,raw);
    const cold=open().r,now=cold.ice.file;
    assert.ok(!now.linked,key);
    assert.equal(now.solved,key===link,key);
    assert.equal(now.ready,key!==source&&key!==photo,key);
    assert.equal(cold.balance,r.balance);
    assert.equal(db.get(key+':damaged'),raw);
    assert.equal(db.get(key),raw);
    db.set(key,before);
  }
  const other=fixture();
  for(const k of [mark,peak,link])other.db.set(k,db.get(k));
  assert.ok(!other.open().r.ice.file.linked);
});

test('N3 / another tab can add cuts and retract any dependency before notification',async()=>{
  const {start,db,live,sync,open}=fixture(),{r:a,d}=await start(),b=live().r;
  for(const depth of depths){
    assert.ok(a.ice.take(depth,car).ok&&b.ice.inspect(depth,90,modes).ok);
  }
  assert.ok(a.ice.mark(10).ok&&b.ice.verify().ok);
  slides(a,d);
  // The discovery ledger introduces a brand-new slide via its storage event.
  assert.ok(!b.ice.propose('deposit').ok&&!db.has(link));
  sync('astra:discovery:1:'+water);
  assert.ok(b.ice.propose('deposit').ok);
  sync(link);
  for(const key of [field+'sample',field+'section',core(0),core(10),view(6),view(10),mark,peak,link,
    researchPrefix+'installed',control,sand,slide(water,1),bed,researchPrefix+'B1:'+water,'astra:discovery:1:'+water]){
    const original=db.get(key);
    assert.ok(original,key);
    db.delete(key);
    if(key!==link)assert.ok(!a.ice.propose('deposit').ok,key);
    sync(key);
    const cold=open().r;
    for(const screen of [a,b]){
      assert.deepEqual(screen.ice.file,cold.ice.file,key);
      assert.equal(screen.balance,cold.balance,key);
      assert.ok(!screen.ice.file.linked,key);
      assert.equal(screen.ice.file.solved,key===link||![field,root,researchPrefix+'installed'].some(k=>key.startsWith(k)),key);
    }
    db.set(key,original);sync(key);
    assert.ok(a.ice.file.linked&&b.ice.file.linked,key);
  }
});

test('N3 / an explicit repair may recover the actual image but never auto-confirms either judgment',async()=>{
  for(const key of [field+'sample',field+'section',core(10),view(10),view(3),mark,peak,sand,bed,control]){
    const {start,open,sync,db}=fixture(),{r,d}=await start();
    finish(r,d);
    const prior=db.get(link);
    db.delete(key);sync(key);
    assert.ok(!r.ice.file.linked);
    if(key===field+'sample')r.collectField(car);
    if(key===field+'section')r.surveyField(car,70);
    if(key===core(10))assert.ok(r.ice.take(10,{...car,tick:80}).ok);
    if(key===view(10))assert.ok(r.ice.inspect(10,110,modes).ok);
    if(key===view(3))assert.ok(r.ice.inspect(3,103,modes).ok);
    if(key===mark)assert.ok(r.ice.mark(10).ok);
    if(key===peak)assert.ok(r.ice.verify().ok);
    if(key===sand)assert.ok(r.micro.observe('sand',3,80,modes).ok);
    if(key===bed)assert.ok(r.strata.measure('bed',wall).ok);
    if(key===control)assert.ok(r.micro.observe('control',0,80,modes).ok);
    assert.equal(db.get(link+':damaged'),prior,key);
    const now=r.ice.file;
    assert.deepEqual(now,open().r.ice.file,key);
    assert.ok(now.ready&&!now.linked,key);
    assert.equal(now.solved,[sand,bed,control,peak].includes(key),key);
    assert.ok(r.ice.mark(10).ok&&r.ice.verify().ok&&r.ice.propose('deposit').ok,key);
    assert.ok(open().r.ice.file.linked,key);
  }
});

test('N3/N4 / the link retains its actual images when a different slide or grain later becomes available',async()=>{
  const {start,open,sync,db}=fixture(),{r,d}=await start();
  d.sample({id:'blue',tick:94,normal:surfaceNormal('blue',87,0)});
  r.collectField(wall);r.surveyField(wall,70);r.strata.measure('bed',wall);
  const polar='sample:blue:5';
  for(const [k,i] of [[polar,1],[polar,4],['sand',3],['control',0]])
    assert.ok(r.micro.observe(k,i,80,modes).ok);
  assert.ok(!r.ice.propose('deposit').ok);
  cores(r);
  assert.ok(r.ice.propose('deposit').ok);
  const prior=db.get(link);
  slides(r,d);
  assert.ok(r.micro.observe('sand',0,99,modes).ok);
  assert.ok(r.micro.verify('possible',water).ok);
  const cold=open().r;
  assert.equal(cold.ice.file.water,polar);
  assert.equal(cold.ice.file.sandParticle,3);
  assert.deepEqual(cold.ice.file.basis.map(o=>o.key),[polar,polar,'sand','control']);
  assert.equal(db.get(link),prior);
  db.delete(sand);sync(sand);
  assert.ok(r.micro.file.solved&&r.ice.file.solved&&!r.ice.file.linked);
  assert.ok(r.ice.propose('deposit').ok);
  assert.equal(open().r.ice.file.water,water);
  assert.equal(open().r.ice.file.sandParticle,0);
});

test('N3 / swapping the core under a valid view cannot silently reuse its measurements',async()=>{
  const {start,open,sync,db}=fixture(),{r,d}=await start();
  finish(r,d);
  const raw=JSON.parse(db.get(core(0)));
  db.set(core(0),JSON.stringify({...raw,tick:78}));sync(core(0));
  assert.equal(r.ice.file.cores.length,5);assert.equal(r.ice.file.views.length,4);
  assert.equal(r.ice.file.marked,10);
  assert.ok(!r.ice.file.solved&&!r.ice.file.linked);
  assert.ok(r.ice.inspect(0,111,modes).ok);
  assert.deepEqual(r.ice.file,open().r.ice.file);
  assert.ok(r.ice.file.ready&&!r.ice.file.solved);
  assert.ok(r.ice.verify().ok);
  assert.ok(!r.ice.file.linked);
});

test('N3 / quota and denied storage keep the session but do not persist unsupported conclusions',async()=>{
  for(const mode of ['blocked',core(0),view(10),mark,peak,link,control]){
    const {start,db,open}=fixture(mode),{r,d}=await start();
    finish(r,d);
    assert.ok(!r.persistent&&r.ice.file.linked,mode);
    assert.ok(!db.has(link),mode);
    const cold=open().r;
    assert.ok(!cold.ice.file.linked,mode);
    assert.equal(cold.ice.file.solved,[link,control].includes(mode),mode);
  }
});

test('N3 / a local-only ice slide survives another tab withdrawing and returning an independent source',async()=>{
  const {start,db,sync,open}=fixture(view(10)),{r,d}=await start();
  finish(r,d);
  for(const key of [view(0),core(3),control,bed]){
    const prior=db.get(key);
    db.delete(key);sync(key);
    assert.equal(r.ice.file.views.find(o=>o.depth===10).groups,3);
    assert.ok(!r.ice.file.linked&&!r.ice.propose('deposit').ok);
    assert.equal(r.ice.file.solved,[control,bed].includes(key));
    db.set(key,prior);sync(key);
    assert.ok(r.ice.file.linked&&!open().r.ice.file.linked);
  }
  db.delete(view(0));sync(view(0));
  assert.ok(r.ice.inspect(0,100,modes).ok);
  assert.ok(r.ice.file.ready&&!r.ice.file.solved);
  assert.ok(!db.has(view(0))&&!db.has(peak));
});

test('N3 / changing a mark under quota cannot revive a prior saved verdict behind a local change',async()=>{
  const initial=fixture(),{r,d}=await initial.start();
  finish(r,d);
  const {open,db}=fixture(mark);
  for(const [k,v] of initial.db)db.set(k,v);
  const {ice}=open().r;
  assert.ok(ice.mark(0).ok&&!ice.file.solved);
  assert.ok(ice.mark(10).ok);
  assert.ok(!ice.propose('deposit').ok);
  assert.ok(!ice.file.solved&&!ice.file.linked);
  assert.deepEqual(db,initial.db);
});

test('N3 / repairing a slide in session after quota never silently restores its old hypothesis',async()=>{
  const {start,db,sync}=fixture(control),{r,d}=await start();
  finish(r,d);
  db.delete(sand);sync(sand);
  assert.ok(r.ice.file.solved&&!r.ice.file.linked);
  assert.ok(r.micro.observe('sand',3,80,modes).ok);
  assert.ok(r.ice.verify().ok);
  assert.ok(r.micro.file.ready&&!r.ice.file.linked);
});

test('N3 / a same-depth replacement before a storage event requires a fresh look',async()=>{
  const {start,db}=fixture(),{r}=await start();
  assert.ok(r.ice.take(10,car).ok);
  const item=JSON.parse(db.get(core(10)));
  db.set(core(10),JSON.stringify({...item,tick:item.tick+1}));
  assert.ok(!r.ice.inspect(10,100,modes).ok);
  assert.ok(!db.has(view(10)));
  assert.ok(r.ice.inspect(10,110,modes).ok);
  const image=JSON.parse(db.get(view(10)));
  db.set(view(10),JSON.stringify({...image,tick:image.tick+1}));
  assert.ok(!r.ice.mark(10).ok);
  assert.ok(!db.has(mark));
  assert.ok(r.ice.mark(10).ok);
});

test('N3 / a newly selected comparison cannot borrow the decision made on a stale image',async()=>{
  const {start,db}=fixture(),{r,d}=await start();
  cores(r);slides(r,d);
  assert.ok(r.micro.observe('sand',0,120,modes).ok);
  assert.equal(r.micro.file.sandParticle,0);
  db.delete(slide('sand',0));
  assert.ok(!r.ice.propose('deposit').ok);
  assert.ok(!db.has(link)&&r.ice.file.solved);
  assert.equal(r.micro.file.sandParticle,3);
  assert.ok(r.ice.propose('deposit').ok);
  assert.equal(r.ice.file.sandParticle,3);
});
