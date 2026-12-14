import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies,galaxy,capability,systems,systemAt} from '../src/catalog.mjs';
import {skyTargets} from '../src/deep-space.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {remoteFieldSites,siteForecast} from '../src/field-research.mjs';
import {arrivalLog} from '../src/routes.mjs';
import {createResearch} from '../src/research.mjs';
import {grain} from '../src/lab-art.mjs';

const disk=()=>{
  const data=new Map();
  const storage=()=>({getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)});
  return {data,storage};
};
const report=id=>({id,position:galaxy.find(b=>b.id===id).position,tick:75});
test('each old catalogue slot is stable and both former candidates match their navigable stars',()=>{
  const d=createDiscovery(galaxy,disk().storage);
  assert.equal(galaxy.length,18);
  assert.deepEqual(galaxy.slice(0,10),bodies);
  for(const [i,b] of galaxy.entries()){
    assert.equal(d.code(b.id),'ASTR-'+String(i+1).padStart(3,'0'));
    assert.equal(systemAt(b.position).id,b.system??'home');
  }
  assert.deepEqual(galaxy.filter(b=>capability(b).surface).map(b=>b.id),['blue','drift','ochre','amber','prism','dune','caldera','brine']);
  for(const t of skyTargets.filter(t=>t.kind==='远星')){
    const star=galaxy.find(b=>b.id===t.id);
    assert.deepEqual(star.position,t.position);
    assert.equal(star.kind,'star');
    assert.equal(d.land(t.id,report(t.id)),0);
    assert.equal(d.scan(report(t.id)),4);
    const system=systems.find(s=>s.id===star.system);
    assert.notDeepEqual(system.position,t.position);
    assert.equal(galaxy.find(b=>b.id===system.planet).lightFrom,star.id);
  }
});

test('arrival log accepts local proximity only, ignores broken data and survives independent visits',()=>{
  const {storage,data}=disk();
  const a=arrivalLog(storage),b=arrivalLog(storage);
  for(const p of [[1e8,0,0],[NaN,0,0],[0,0],null,systems[0].position])assert.equal(a.sample(p),'');
  assert.equal(a.sample(systems[1].position),'cinder');
  assert.equal(a.sample(systems[1].position),'');
  assert.equal(b.sample(galaxy.find(p=>p.id==='prism').position),'frost');
  assert.equal(a.sample(galaxy.find(p=>p.id==='brine').position),'gloam');
  a.restore();b.restore();
  for(const s of systems)assert.ok(a.has(s.id)&&b.has(s.id));
  for(const k of data.keys())data.set(k,k.endsWith('frost')?'{':'[0,0,0]');
  const c=arrivalLog(storage);
  assert.ok(!c.has('cinder')&&!c.has('frost')&&!c.has('gloam'));
  const transient=arrivalLog(()=>{throw Error('denied')});
  assert.equal(transient.sample(systems[2].position),'frost');
  assert.ok(transient.has('frost'));
});

test('old spectra, purchases and a pending first bearing survive the catalogue extension',async()=>{
  const {storage}=disk();
  const prior=createDiscovery(bodies,storage);
  for(const b of bodies)prior.scan(report(b.id));
  const old=createResearch(prior,storage);
  assert.ok(await old.install('S1')&&await old.install('S3'));
  const pose={position:[0,0,0],tick:78};
  for(const id of ['cinder','frost','signal']){
    for(const band of ['ir','radio'])assert.ok(old.deep.observe(id,band,pose).ok);
  }
  assert.ok(await old.install('P3')&&old.deep.locate(pose).ok);
  const current=createDiscovery(galaxy,storage),r=createResearch(current,storage);
  assert.equal(r.balance,old.balance);
  assert.deepEqual(r.installed,old.installed);
  for(const id of ['cinder','frost']){
    assert.ok(r.deep.has(id,'radio'));
    assert.equal(current.info(id).scanned,false);
  }
  assert.equal(r.deep.locate({position:systems[1].position,tick:1}).points,24);
  assert.equal(r.deep.locate({position:systems[2].position,tick:2}).points,0);
  const reload=createResearch(createDiscovery(galaxy,storage),storage);
  assert.equal(reload.balance,old.balance+24);
  assert.ok(reload.deep.fix);
});

test('remote specimens support microscopy, one first reward, and bounded landing forecasts',async()=>{
  const {storage}=disk();
  const d=createDiscovery(galaxy,storage);
  for(const s of remoteFieldSites){
    assert.equal(d.sample({id:s.id,normal:s.normal,tick:20}),5);
    const forecast=siteForecast(s);
    assert.ok(forecast.low<forecast.high&&forecast.maxSlope>=0&&forecast.maxSlope<90);
  }
  const r=createResearch(d,storage);
  assert.ok(await r.install('B1'));
  const samples=d.evidence.filter(e=>e.type==='sample');
  assert.equal(samples.length,6);
  for(const [i,s] of samples.entries()){
    const m={id:s.id,sample:s.key,particle:i,tick:120};
    assert.ok(grain(s,i).label);
    assert.equal(r.complete('B1',m),i?0:16);
    assert.equal(r.complete('B1',m),0);
  }
  const restored=createResearch(createDiscovery(galaxy,storage),storage);
  assert.equal(restored.evidence.length,6);
  assert.equal(restored.balance,34);
  assert.equal(restored.available('G3'),false);
});
