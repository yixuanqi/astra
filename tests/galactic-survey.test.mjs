import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies,galaxy,flightGalaxy,layoutId,sector} from '../src/catalog.mjs';
import {measureLight,fitLight} from '../src/galactic-survey.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch,researchPrefix} from '../src/research.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createJournal} from '../src/journal.mjs';
import {readHull} from '../src/flight-lab.mjs';

const origin={position:[0,0,0],tick:120};
const first=sector.systems[0],middle=sector.systems[3],last=sector.systems.at(-1);
const body=id=>flightGalaxy.find(b=>b.id===id);
const root=researchPrefix+'survey:'+layoutId+':';
const lightKey=s=>root+'light:'+sector.seed+':'+s.id;
const arrival=id=>'astra:arrivals:1:'+layoutId+':'+id;

function open(db=new Map(),mode='',catalog=flightGalaxy){
  const events=new EventTarget();
  const storage=()=>{
    if(mode==='blocked')throw Error('storage blocked');
    return {getItem:k=>db.get(k)??null,setItem(k,v){
      if(mode==='quota')throw Error('quota exhausted');
      db.set(k,v);
    }};
  };
  const d=createDiscovery(catalog,storage,events),r=createResearch(d,storage,events,null);
  const sync=key=>events.dispatchEvent(Object.assign(new Event('storage'),{key,newValue:db.get(key)}));
  return {d,r,sky:r.sky,db,storage,sync};
}
async function multispectral({d,r}){
  for(const {id} of bodies)d.scan({id,...origin});
  assert.ok(await r.install('S1'));
  assert.ok(await r.install('S3'));
}
async function infrared({r}){
  for(const [source,band] of [['cinder','visible'],['cinder','ir'],['signal','ir'],['signal','radio']])
    assert.ok(r.deep.observe(source,band,origin).ok);
  assert.ok(await r.install('S4'));
}
function expose(sky,s=first){
  assert.ok(sky.observeSector(s.id,origin).ok);
  assert.equal(sky.status(s.id),'candidate');
  assert.equal(sky.spectrum(s.id).temperature,s.temperature);
}
function fit(sky,s=first){
  assert.ok(sky.observeSector(s.id,origin).ok);
  assert.equal(sky.status(s.id),'located');
  assert.equal(sky.label(s.id),s.name);
}

test('four-band radiometry recovers stellar temperature and range at every address and respects inverse square falloff',()=>{
  const reference=[8.17320370689178e-9,8.672027778975877e-9,7.549342142953307e-9,4.521599825386989e-9];
  const fit=fitLight(reference,8);
  assert.equal(fit.temperature,5500);assert.ok(Math.abs(fit.range-8000)<1e-5);
  for(const s of sector.systems){
    const star=body(s.id);
    for(const position of [origin.position,[135,-406,280],s.position]){
      const distance=Math.hypot(...star.position.map((x,i)=>x-position[i]));
      const flux=measureLight(s,star,position),solution=fitLight(flux,star.radius);
      assert.equal(solution.temperature,s.temperature);
      assert.ok(Math.abs(solution.range-distance)<1e-5);
      assert.equal(solution.bands.length,4);assert.equal(Math.max(...solution.bands),1);
      assert.ok(solution.bands.every(x=>x>0&&x<=1));
      const farther=fitLight(flux.map(v=>v/4),star.radius);
      assert.equal(farther.temperature,s.temperature);
      assert.ok(Math.abs(farther.range/solution.range-2)<1e-10);
      const corrupt=flux.slice();corrupt[3]*=1.01;
      assert.equal(fitLight(corrupt,star.radius),null);
    }
    assert.equal(measureLight(s,star,star.position),null);
  }
  for(const input of [null,[],[1,0,3,4],[1,2,NaN,4],[1,2,3,Infinity],reference.slice(0,3),[...reference.slice(0,3),,]])
    assert.equal(fitLight(input,8),null);
  for(const radius of [0,-8,NaN,Infinity])assert.equal(fitLight(reference,radius),null);
});

test('a fresh chart reveals three anonymous signals, rejecting unsafe poses and unknown or out-of-band targets',()=>{
  const {sky,r,db}=open();
  for(const s of sector.systems){
    assert.equal(sky.status(s.id),s.index<3?'anomaly':'hidden');
    assert.ok(!sky.label(s.id).includes(s.name));
    assert.equal(sky.spectrum(s.id),null);
    for(const id of s.planets){
      assert.equal(sky.status(id),'hidden');assert.ok(!sky.label(id).includes(body(id).name));
    }
  }
  for(const id of ['home','gloam','missing',first.planet,middle.id,last.id])
    assert.equal(sky.observeSector(id,origin).ok,false);
  for(const patch of [{warning:true},{landed:'blue'},{sliding:'drift'},{recoveryFailed:true},
    {tick:-1},{position:[NaN,0,0]},{position:body('blue').position},{position:body(last.planet).position}]){
    assert.equal(sky.observeSector(first.id,{...origin,...patch}).ok,false);
  }
  assert.equal(r.balance,0);assert.ok(!db.has(lightKey(first)));
});

test('S3 then S4 reveal 3, 6 and 12 signals. Only actual fits resolve remote companions before arrival',async()=>{
  const session=open(),{db,sky,r}=session;
  const signals=()=>sector.systems.filter(s=>sky.status(s.id)!=='hidden').length;
  assert.equal(signals(),3);expose(sky);
  assert.equal(open(db).sky.status(first.id),'candidate');
  fit(sky);
  assert.equal(sky.status(first.planet),'candidate');
  assert.equal(r.balance,0);
  await multispectral(session);
  assert.equal(signals(),6);
  expose(sky,middle);fit(sky,middle);
  assert.equal(sky.status(middle.planet),'candidate');
  assert.equal(sky.observeSector(last.id,origin).ok,false);
  await infrared(session);
  assert.equal(signals(),12);
  assert.equal(sky.status(last.planet),'hidden');
  const balance=r.balance;
  for(const s of sector.systems){
    if(!sky.known(s.id)){expose(sky,s);fit(sky,s)}
    for(const id of s.planets){
      assert.equal(sky.status(id),'located');
      assert.equal(sky.label(id),body(id).name);
      assert.equal(sky.measurement('S4',{id,...origin}),null);
    }
    assert.equal(sky.observeSector(s.id,origin).ok,false);
  }
  const restored=open(db);
  assert.equal(restored.r.balance,balance);
  for(const s of sector.systems){
    assert.equal(restored.sky.spectrum(s.id).temperature,s.temperature);
    assert.ok(s.planets.every(restored.sky.known));
    assert.equal(restored.sky.arrivals.has(s.id),false);
  }
});

test('a mapped arrival resolves all planets without a bonus. Entering a hidden system independently pays exactly once',()=>{
  const {sky,r,d,db}=open();
  expose(sky);fit(sky);
  assert.equal(sky.sample(first.position),first.id);
  assert.ok(first.planets.every(sky.known));
  assert.equal(r.balance,0);
  assert.equal(sky.status(last.id),'hidden');
  assert.equal(sky.sample(last.position),last.id);
  assert.equal(sky.sample(last.position),'');
  assert.ok(last.planets.every(sky.known));assert.ok(sky.independent(last.id));
  assert.equal(r.balance,8);
  const id=last.planet;
  assert.equal(d.scan({id,position:last.position,tick:999}),4);
  assert.equal(sky.status(id),'surveyed');assert.equal(sky.status(last.id),'surveyed');
  assert.equal(d.land(id,{position:last.position,tick:999}),0);
  const restored=open(db);
  assert.equal(restored.sky.sample(last.position),'');
  assert.equal(restored.sky.points,8);
  assert.equal(restored.r.balance,12);
  assert.equal(restored.sky.status(id),'surveyed');
});

test('a legacy S4 save preserves the original research ledger and does not invent remote observations',async()=>{
  const previous=open(new Map(),'',galaxy);
  await multispectral(previous);await infrared(previous);
  assert.equal(previous.sky.resolve('cinder',origin).points,24);
  const snapshot=new Map(previous.db),current=open(previous.db);
  assert.deepEqual(current.db,snapshot);
  assert.deepEqual(current.r.evidence,previous.r.evidence);
  assert.deepEqual(current.r.installed,previous.r.installed);
  assert.equal(current.r.balance,previous.r.balance);
  assert.ok(current.sky.imaged('amber'));
  for(const s of sector.systems){
    assert.equal(current.sky.status(s.id),'anomaly');
    assert.equal(current.sky.spectrum(s.id),null);
    assert.ok(!current.sky.arrivals.has(s.id));
  }
  expose(current.sky,last);fit(current.sky,last);
  assert.equal(current.r.balance,previous.r.balance);
  for(const [key,value] of snapshot)assert.equal(current.db.get(key),value);
});

test('storage events synchronize exposures, fits, visits and cross-tab claims without doubling awards',()=>{
  const a=open(),b=open(a.db),key=lightKey(first);
  expose(a.sky);
  b.sync(key);assert.equal(b.sky.status(first.id),'candidate');
  fit(b.sky);a.sync(key+':fit');
  assert.equal(a.sky.status(first.id),'located');
  assert.equal(a.sky.sample(first.position),first.id);
  b.sync(arrival(first.id));
  assert.ok(b.sky.known(first.planet));
  assert.equal(b.sky.sample(last.position),last.id);
  a.sync(root+'entry:'+last.id);a.sync(arrival(last.id));
  for(const x of [a,b,open(a.db)]){
    assert.equal(x.sky.sample(last.position),'');
    assert.equal(x.r.balance,8);assert.equal(x.sky.points,8);
  }
});

test('replay requires the right universe, system, pose and temperature. Corrupt evidence cannot unlock a route',()=>{
  const {db,sky}=open(),key=lightKey(first);
  expose(sky);fit(sky);
  const frame=JSON.parse(db.get(key)),fitKey=key+':fit',solution=JSON.parse(db.get(fitKey));
  for(const [k,bad,expected] of [
    [key,'{broken','anomaly'],[key,{...frame,id:last.id},'anomaly'],
    [key,{...frame,seed:frame.seed+1},'anomaly'],[key,{...frame,position:body(last.planet).position},'anomaly'],
    [key,{...frame,tick:-1},'anomaly'],[fitKey,{...solution,temperature:first.temperature+1},'candidate'],
    [fitKey,{...solution,seed:last.seed},'candidate'],[fitKey,{...solution,id:first.planet},'candidate']
  ]){
    const faults=new Map(db),raw=typeof bad==='string'?bad:JSON.stringify(bad);
    faults.set(k,raw);
    const restored=open(faults);
    assert.equal(restored.sky.status(first.id),expected,k+' '+raw);
    assert.equal(restored.r.balance,0);assert.equal(faults.get(k+':damaged'),raw);
  }
  const stale=new Map([...db].map(([k,v])=>[k.replace('light:'+sector.seed+':','light:0:'),v]));
  stale.set(root+'entry:'+last.id,JSON.stringify({position:first.position,independent:true}));
  stale.set(arrival(last.id),JSON.stringify(first.position));
  const ignored=open(stale);
  assert.equal(ignored.sky.status(first.id),'anomaly');
  assert.equal(ignored.sky.status(last.id),'hidden');
  assert.equal(ignored.r.balance,0);
});

test('a denied store or a full quota leaves observations, arrivals and research usable for this session only',()=>{
  for(const mode of ['blocked','quota']){
    const {sky,r,db}=open(new Map(),mode);
    expose(sky);fit(sky);
    sky.sample(first.position);sky.sample(last.position);sky.sample(last.position);
    assert.equal(r.balance,8);assert.equal(r.persistent,false);
    assert.ok(sky.known(first.planet)&&sky.known(last.planet));
    assert.equal(open(db).sky.status(first.id),'anomaly');
    assert.equal(open(db).sky.status(last.id),'hidden');
  }
});

test('foreign gas and ring encounters affect the vehicle but cannot complete the original ring studies',()=>{
  const {d,storage,db}=open();
  const journal=createJournal(flightGalaxy,storage,r=>d.observe(r));
  function visit(b,field){
    const radius=field==='pressure'?b.radius+.16:b.radius*1.6;
    const [x,y]=b.axis;
    const n=[y,-x,0].map(v=>v/Math.hypot(x,y));
    const position=b.position.map((p,i)=>p+radius*n[i]);
    const session=createFlightSession({bodies:flightGalaxy,position,velocity:[0,0,.06]});
    session.advance(.1);
    const s=session.snapshot();
    assert.equal(s.recoveries,0);
    assert.equal(s.environment[field]>.2,field==='pressure'||b.ring!==false);
    if(b.generated){
      assert.equal(s.fields[field].seenTick,0);
      assert.equal(readHull(s,flightGalaxy),null);
    }else{
      assert.ok(s.fields[field].seenTick>0);
      if(field==='pressure')assert.equal(readHull(s,flightGalaxy).id,'rings');
    }
    journal.sample(s);journal.flush();
  }
  for(const b of sector.bodies.filter(b=>b.kind==='giant')){
    visit(b,'ring');visit(b,'pressure');
  }
  assert.equal(d.info('rings').observations,0);assert.equal(d.points,0);
  assert.equal(open(db).d.info('rings').observations,0);
  visit(body('rings'),'ring');visit(body('rings'),'pressure');
  assert.equal(d.info('rings').observations,2);
  assert.equal(d.points,8);
});
