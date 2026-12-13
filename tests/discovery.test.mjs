import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies} from '../src/catalog.mjs';
import {createDiscovery,profile} from '../src/discovery.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createJournal} from '../src/journal.mjs';
import {contactRadius} from '../src/recovery.mjs';
import {createRover,surfaceNormal,surfaceRegion} from '../src/rover.mjs';
import {flightConfig} from '../src/tuning.mjs';

function memory() {
  const db=new Map();
  const storage=()=>({getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v)});
  return {db,storage};
}
const record=(id,kind)=>({id,tick:19,position:[2,3,1],kind});
const specimen=(id,lat=0,lon=0)=>({id,tick:34,normal:surfaceNormal(id,lat,lon)});
const env=[['blue','cloud'],['drift','aurora'],['rings','ring'],['pulse','beam'],['veil','dust'],['belt','belt']];

test('independent findings restore a missing journal and merge into a running flight once',()=>{
  const {storage}=memory();
  const d=createDiscovery(bodies,storage);
  const sim=createFlightSession({...flightConfig,bodies});
  const journal=createJournal(bodies,storage);
  const before=sim.snapshot();
  d.scan({...record('belt'),layoutId:'past'});
  d.observe(record('blue','cloud'));
  d.land('drift');
  const restored=createDiscovery(bodies,storage);
  for(let i=0;i<2;i++){
    journal.restoreEvidence(restored.evidence);
    sim.mergeScans(journal.records);
  }
  const after=sim.snapshot();
  assert.equal(journal.records[0].layoutId,'past');
  assert.equal(journal.observations.length,1);
  assert.equal(journal.observations[0].kind,'cloud');
  assert.deepEqual(after.discoveries,['belt']);
  assert.equal(after.records.length,1);
  assert.deepEqual(after.position,before.position);
  assert.equal(after.tick,before.tick);
  assert.equal(restored.points,20);
  assert.equal(restored.scan(record('belt')),0);
});

test('survey identifiers stay opaque and stable across ordering, profiles match the catalogue',()=>{
  const {storage}=memory();
  const d=createDiscovery(bodies,storage), other=createDiscovery([...bodies].reverse(),storage);
  assert.equal(new Set(bodies.map(b=>d.code(b.id))).size,bodies.length);
  for(const b of bodies) {
    const {type,access,fact}=profile(b);
    assert.ok(type && access && fact);
    assert.match(access,['drift','ochre'].includes(b.id)?/可着陆/:b.id==='blue'?/可溅落/:/不可降落/);
    assert.equal(d.info(b.id).level,0);
    assert.equal(d.see(b.id),0);
    assert.equal(d.info(b.id).level,1);
    assert.match(d.name(b.id),/^ASTR-\d{3}$/);
    assert.equal(d.name(b.id),other.code(b.id));
    assert.equal(d.scan(record(b.id)),4);
    assert.equal(d.info(b.id).stage,'已扫描');
    assert.equal(d.name(b.id),b.name);
    assert.equal(d.code(b.id),other.code(b.id));
  }
  assert.equal(d.code('ochre'),'ASTR-010');
  assert.equal(d.points,40);
  assert.equal(d.evidence.length,10);
});

test('direct landing and a sample yield 13 TP, leaving active scanning worth 4 TP after reload',()=>{
  const {storage}=memory(), d=createDiscovery(bodies,storage);
  const state=record('blue');
  assert.equal(d.land('blue',state),8);
  assert.equal(d.info('blue').landed,true);
  assert.equal(d.sample(specimen('blue')),5);
  assert.equal(d.points,13);
  assert.equal(d.info('blue').scanned,false);
  assert.equal(d.name('blue'),d.code('blue'));
  assert.equal(d.info('blue').stage,'已调查');
  const r=createDiscovery(bodies,storage);
  state.position[0]=900;
  assert.deepEqual(r.evidence.find(e=>e.type==='land').position,[2,3,1]);
  assert.equal(r.land('blue'),0);
  assert.equal(r.scan(record('blue')),4);
  assert.equal(r.name('blue'),'沧蓝星');
  assert.equal(r.info('blue').stage,'已调查');
  assert.equal(r.points,17);
  const version=r.revision;
  assert.equal(r.scan(record('blue')),0);
  assert.equal(r.sample(specimen('blue')),0);
  assert.equal(r.see('blue'),0);
  assert.equal(r.revision,version);
  assert.equal(r.points,17);
});

function approach(id) {
  const body=bodies.find(b=>b.id===id);
  // Fly backwards toward the actual surface with the receiver facing space.
  const position=body.position.map((v,i)=>i===2?v+contactRadius(body)+.022:v);
  return createFlightSession({...flightConfig,bodies,position,velocity:[0,0,-.18],quaternion:[0,1,0,0]});
}

test('flight: a blind touchdown focuses the local surface and a full 0.8 s scan still pays once',()=>{
  for(const id of ['blue','drift','ochre']) for(const hz of [10,30,60,120]) {
    const {storage}=memory(), d=createDiscovery(bodies,storage);
    const sim=approach(id), journal=createJournal(bodies,storage,d.observe);
    let s=sim.snapshot(), awarded=0;
    assert.equal(s.focusId,null);
    function step(scan) {
      sim.advance(1/hz,()=>({scan}));
      s=sim.snapshot();
      journal.sample(s);
      if(s.landed) awarded+=d.land(s.landed,s);
      for(const r of s.records) awarded+=d.scan(r);
    }
    for(let frame=0;frame<hz/5;frame++)step(false);
    assert.equal(s.contact.result,'landed');
    assert.equal(s.landed,id);
    assert.equal(s.focusId,id);
    assert.deepEqual(s.discoveries,[]);
    assert.equal(d.points,8);
    assert.equal(d.name(id),d.code(id));
    for(let frame=1;frame<hz*.8;frame++)step(true);
    assert.ok(s.scanProgress>0 && s.scanProgress<1);
    assert.equal(d.info(id).scanned,false);
    step(true);
    assert.equal(s.scanProgress,1);
    assert.equal(s.records[0].tick,flightConfig.stepHz);
    assert.deepEqual(s.discoveries,[id]);
    assert.equal(d.points,12);
    step(false);
    for(let frame=0;frame<hz;frame++)step(true);
    assert.equal(s.records.length,1);
    assert.equal(awarded,12);
    assert.equal(createDiscovery(bodies,storage).points,12);
  }
});

test('flight: restoring a real ground anchor does not count as a new landing or an active scan',()=>{
  const original=approach('blue');
  original.advance(2);
  const sim=createFlightSession({...flightConfig,bodies,anchors:original.safeAnchors()});
  assert.equal(sim.recoverRecent(),true);
  sim.advance(1/30);
  const s=sim.snapshot(), {storage}=memory(), d=createDiscovery(bodies,storage);
  assert.equal(s.landed,'blue');
  assert.equal(s.contact.result,'rescue');
  assert.equal(d.land(s.landed,s),0);
  d.importLegacy({records:s.records});
  assert.equal(d.info('blue').landed,false);
  assert.equal(d.points,0);
  sim.advance(.8,()=>({scan:true}));
  assert.equal(d.scan(sim.snapshot().records[0]),4);
});

test('flight: a cloud pass before an impact awards the measured observation only, even across retries',()=>{
  const blue=bodies.find(b=>b.id==='blue');
  const position=blue.position.map((v,j)=>j===2?v+blue.radius+1.35:v);
  for(const hz of [10,30,60,120]) {
    const {storage}=memory();
    for(let run=0;run<2;run++) {
      const sim=createFlightSession({...flightConfig,bodies,position,velocity:[0,0,-24]});
      const d=createDiscovery(bodies,storage), j=createJournal(bodies,storage,d.observe);
      for(let i=0;i<hz;i++) {
        sim.advance(1/hz);
        j.sample(sim.snapshot());
      }
      const s=sim.snapshot();
      assert.equal(s.recoveries,1);
      assert.equal(s.landed,null);
      assert.equal(d.land('blue',s),0);
      assert.equal(d.info('blue').scanned,false);
      assert.equal(d.points,8);
      assert.deepEqual(d.evidence.map(e=>[e.type,e.kind,e.tick]),[['observe','cloud',5]]);
      j.flush();
    }
  }
});

test('regional evidence outlives the rotating sample log and stores only terrain-derived readings',()=>{
  const {db,storage}=memory();
  const first=specimen('blue',86,14);
  const oldScan={...record('blue'),version:'0.3.0'};
  db.set('astra:aurora:1',JSON.stringify([oldScan,oldScan,record('future')]));
  db.set('astra:observations:1',JSON.stringify([record('rings','ring'),record('blue','beam')]));
  db.set('astra:specimens:1',JSON.stringify([{...first,material:'untrusted'}]));
  const journal=createJournal(bodies,storage), rover=createRover(bodies,storage);
  const legacy={records:journal.records,observations:journal.observations,samples:rover.samples};
  const d=createDiscovery(bodies,storage);
  d.importLegacy(legacy);
  d.importLegacy(legacy);
  assert.equal(d.points,17);
  assert.equal(d.info('blue').landed,false,'a sample is not an actual landing event');
  assert.equal(d.info('rings').scanned,false);
  assert.equal(d.info('rings').observations,1);
  assert.equal(d.info('blue').observations,0);
  db.set('astra:specimens:1','[]');
  const fresh=createDiscovery(bodies,storage);
  const evidence=fresh.evidence.find(e=>e.type==='sample');
  assert.equal(evidence.site,'极地浮冰海');
  assert.equal(evidence.material,'融冰水');
  assert.equal(evidence.reading,surfaceRegion('blue',first.normal).reading);
  assert.equal(fresh.sample(specimen('blue',-88,-79)),0,'opposite poles are the same region');
  assert.equal(fresh.sample(specimen('blue',2)),5);
  assert.equal(fresh.info('blue').samples,2);
  assert.equal(fresh.info('blue').stage,'已深入探索');
});

test('the live catalogue supports exactly 37 first rewards worth 202 TP',()=>{
  const {storage}=memory(), d=createDiscovery(bodies,storage);
  for(const b of bodies)d.scan(record(b.id));
  for(const id of ['blue','drift','ochre']){
    d.land(id);
    const regions=new Set();
    for(let lat=-90;lat<=90;lat+=6)for(let lon=-180;lon<180;lon+=6){
      const s=specimen(id,lat,lon);
      const site=surfaceRegion(id,s.normal).site;
      assert.equal(d.sample(s),regions.has(site)?0:5);
      regions.add(site);
    }
    assert.equal(regions.size,6);
    assert.equal(d.info(id).samples,6);
  }
  for(const [id,kind] of env) {
    assert.equal(d.observe(record(id,kind)),8);
    assert.equal(d.observe(record(id,kind)),0);
  }
  assert.equal(d.evidence.length,37);
  assert.equal(d.points,202);
  assert.equal(d.observe(record('rings','pressure')),0);
  assert.equal(d.observe(record('blue','skim')),0);
  assert.equal(d.info('rings').stage,'已深入探索');
  assert.equal(d.land('rings'),0);
  const r=createDiscovery(bodies,storage);
  assert.equal(r.points,202);
  assert.equal(r.evidence.filter(e=>e.points>0).length,37);
  assert.equal(bodies.reduce((sum,b)=>sum+r.info(b.id).points,0),202);
});

test('tabs merge independently, including duplicate discoveries before notification and disposal',()=>{
  const {db,storage}=memory(), events=new EventTarget();
  const a=createDiscovery(bodies,storage,events), b=createDiscovery(bodies,storage,events);
  assert.equal(a.scan(record('blue')),4);
  assert.equal(b.scan(record('blue')),0,'already claimed by another tab');
  assert.equal(b.points,4);
  assert.equal(b.land('drift'),8);
  assert.equal(a.observe(record('pulse','beam')),8);
  function notify(){
    for(const [key,newValue] of db) events.dispatchEvent(Object.assign(new Event('storage'),{key,newValue}));
  }
  notify();
  assert.equal(a.points,20);
  assert.equal(b.points,20);
  b.dispose();
  assert.equal(a.land('blue'),8);
  notify();
  assert.equal(b.points,20);
  assert.equal(createDiscovery(bodies,storage).points,28);
  a.dispose();
});

test('damaged slots, unsupported objects, wrong event types and forged totals cannot issue TP',()=>{
  const {db,storage}=memory();
  const key='astra:discovery:1:';
  db.set(key+'land:blue','{broken');
  db.set(key+'scan:drift',JSON.stringify({...record('blue'),type:'scan',points:5000}));
  db.set(key+'scan:hole',JSON.stringify({...record('hole'),type:'scan',points:5000,name:'untrusted'}));
  const d=createDiscovery(bodies,storage);
  assert.equal(d.points,4);
  assert.equal(d.name('hole'),'暮光黑洞');
  assert.equal(d.info('drift').scanned,false);
  assert.equal(db.get(key+'land:blue:damaged'),'{broken');
  assert.equal(d.land('blue'),8);
  assert.equal(d.scan({id:'blue',position:[0,1,NaN],tick:11}),0);
  assert.equal(d.scan({...record('drift'),tick:-1}),0);
  assert.equal(d.scan(record('unknown')),0);
  assert.equal(d.observe(record('drift','ring')),0);
  assert.equal(d.sample({id:'blue',tick:12,normal:[0,0,3]}),0);
  assert.equal(d.sample({id:'hole',tick:12,normal:[0,0,1]}),0);
  assert.equal(d.points,12);
  assert.equal(createDiscovery(bodies,storage).points,12);
});

test('blocked storage and failed writes keep session evidence with one reward per finding',()=>{
  for(const storage of [
    ()=>{throw Error('blocked');},
    ()=>({getItem(){return null;},setItem(){throw Error('quota');}}),
  ]){
    const d=createDiscovery(bodies,storage);
    assert.equal(d.scan(record('veil')),4);
    assert.equal(d.observe(record('veil','dust')),8);
    assert.equal(d.scan(record('veil')),0);
    assert.equal(d.persistent,false);
    assert.equal(d.points,12);
    assert.equal(d.name('veil'),'绯纱星云');
    assert.equal(d.info('veil').stage,'已调查');
  }
});
