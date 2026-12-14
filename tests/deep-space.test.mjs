import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies,layoutId} from '../src/catalog.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch,researchPrefix} from '../src/research.mjs';
import {bands,cruiseStops,skyTargets,spectrum,triangulate,createReceiverAlerts} from '../src/deep-space.mjs';

const pose=(position=[0,0,0],tick=42)=>({position,tick,velocity:[0,0,-8]});
const A=pose(),B=pose([0,0,-180],1340),source=cruiseStops[2].position;
const prefix=researchPrefix+'deep:'+layoutId+':';
function fixture(mode='normal'){
  const db=new Map();
  const store=()=>{
    if(mode==='blocked')throw Error('denied');
    return {getItem:k=>db.get(k)??null,setItem(k,v){
      if(mode==='full')throw Error('quota');
      db.set(k,v);
    }};
  };
  const discovery=createDiscovery(bodies,store);
  for(const {id} of bodies)discovery.scan({id,...A});
  const open=()=>createResearch(discovery,store,{},null);
  return {db,open,r:open()};
}
async function kit(r){
  assert.ok(await r.install('S1'));
  assert.ok(await r.install('S3'));
  assert.equal(r.balance,12);
}
async function equipped(r){
  await kit(r);
  assert.equal(r.deep.observe('signal','ir',A).points,0);
  assert.equal(r.deep.observe('signal','radio',A).points,20);
  assert.ok(await r.install('P3'));
}
function solve(deep){
  assert.equal(deep.locate(A).points,0);
  assert.equal(deep.locate(B).points,24);
  for(const body of ['blue','drift'])assert.ok(deep.observe(body,'radio',B).ok);
  assert.ok(deep.verify('remote').ok);
  assert.ok(deep.observe('signal','radio',pose(source)).ok);
}

test('seven survey directions, three repeatable channels and one position-sensitive source',()=>{
  assert.equal(bodies.length,10);
  assert.equal(skyTargets.length,7);
  for(const t of skyTargets){
    const shapes=new Set();
    for(const b of bands){
      const sample=spectrum(t.id,b.id,A);
      assert.deepEqual(sample,spectrum(t.id,b.id,A));
      assert.ok(sample.values.length===64&&sample.values.every(x=>x>=0&&x<=1));
      assert.ok(Math.abs(Math.hypot(...sample.direction)-1)<1e-10);
      shapes.add(JSON.stringify(sample.values));
    }
    assert.equal(shapes.size,3);
  }
  assert.equal(spectrum('veil','ir',A).period,0);
  assert.ok(spectrum('signal','radio',A).strength<spectrum('signal','radio',pose(source)).strength);
  assert.equal(spectrum('signal','radio',pose(source)).period,7.2);
  assert.equal(spectrum('unknown','radio',A),null);
  assert.equal(spectrum('blue','bogus',A),null);
});
test('a near-parallel line, unphysical station or a baseline below 48 u cannot locate the source',()=>{
  assert.equal(triangulate(A,A),null);
  assert.equal(triangulate(A,pose([47.99,0,0])),null);
  assert.equal(triangulate(A,pose(source.map(v=>v/2))),null);
  assert.equal(triangulate(A,pose(source)),null);
  assert.equal(triangulate(A,pose([0,Infinity,0])),null);
  for(const b of bodies.filter(b=>b.radius))assert.equal(triangulate(A,pose(b.position)),null);
  for(const b of [B,pose([0,48,0]),pose([80,210,71]),pose([2081,-330,-2491])]){
    const fix=triangulate(A,b);
    assert.ok(fix.baseline>=48&&fix.angle>0&&fix.error<1e-5);
    assert.ok(Math.hypot(...source.map((v,i)=>v-fix.position[i]))<1e-5);
  }
});
test('activation requires real evidence, and an unfunded or cancelled purchase cannot unlock a channel',async()=>{
  const {r}=fixture();
  assert.equal(r.deep.destinations.length,2);
  assert.ok(!r.deep.observe('frost','visible',A).ok);
  assert.ok(r.deep.observe('cinder','visible',A).ok);
  assert.ok(!r.deep.select('signal'));
  assert.ok(!r.deep.observe('signal','ir',A).ok);
  assert.ok(!r.deep.locate(A).ok);
  assert.ok(!await r.install('P3')&&!await r.install('S3'));
  await r.install('S1');
  assert.ok(!await r.install('S3',()=>false));
  assert.ok(await r.install('S3'));
  assert.equal(r.complete('S3',{id:'space',tick:33,infrared:100,radio:99}),0);
  r.deep.observe('veil','radio',A);
  r.deep.observe('signal','ir',A);
  assert.ok(!r.available('P3'));
  assert.equal(r.deep.observe('signal','radio',A).points,20);
  assert.equal(r.deep.observe('signal','radio',B).points,0);
  assert.ok(await r.install('P3'));
  for(const bad of [{...A,warning:{}},{...A,landed:'drift'},{...A,sliding:'blue'},null,pose([1,2])])
    assert.equal(r.deep.locate(bad).ok,false);
  assert.equal(r.deep.bearings.length,0);
  assert.equal(r.deep.locate(A).points,0);
  assert.ok(!r.deep.locate(A).ok);
  assert.ok(!r.deep.fix);
  assert.equal(r.deep.locate(B).points,24);
  assert.equal(r.deep.locate(B).points,0);
  assert.ok(r.deep.select('signal')&&r.deep.target==='signal');
  assert.ok(!r.deep.verify('remote').ok);
  assert.ok(!r.deep.visited);
});
test('both background observations are needed, and only recording radio within 20 u verifies a visit',async()=>{
  const {r,open}=fixture();
  await equipped(r);
  const d=r.deep;
  d.locate(A);d.locate(B);
  d.observe('blue','radio',B);
  d.observe('drift','ir',B);
  assert.ok(!d.verify('remote').ok);
  d.observe('drift','radio',B);
  for(const id of ['ice','ocean','bad'])assert.ok(!d.verify(id).ok&&!d.solved);
  assert.ok(d.verify('remote').ok&&d.solved);
  d.observe('signal','ir',pose(source));
  d.observe('signal','radio',pose([source[0]+20.01,...source.slice(1)]));
  assert.ok(!d.visited);
  d.observe('signal','radio',pose([source[0]+20,...source.slice(1)]));
  assert.ok(d.visited);
  const reload=open();
  assert.equal(reload.balance,36);
  assert.equal(reload.deep.target,'','reloading must not start or select a cruise');
  assert.ok(reload.deep.solved&&reload.deep.visited);
  assert.deepEqual(d.fix,reload.deep.fix);
});
test('first bearing survives a flight restart and a different tick origin',async()=>{
  const {r,open}=fixture();
  await equipped(r);
  r.deep.locate({...A,tick:5000});
  const after=open();
  assert.equal(after.deep.bearings.length,1);
  assert.equal(after.deep.locate(B).points,24);
  assert.equal(open().deep.fix.baseline,180);
});
test('different tabs merge spectra and do not replace the first station before storage events arrive',async()=>{
  const {r:a,open}=fixture();await kit(a);
  const b=open();
  a.deep.observe('signal','radio',A);
  assert.equal(b.deep.observe('signal','ir',B).points,20);
  assert.ok(await a.install('P3'));
  const c=open();
  a.deep.locate(A);
  assert.equal(c.deep.locate(B).points,24);
  assert.equal(a.deep.locate(B).points,0);
  assert.equal(open().deep.fix.baseline,180);
  assert.equal(open().balance,36);
});
test('tampered curves, points, bearings and coordinates are recomputed from accepted inputs',async()=>{
  const {r,open,db}=fixture();await equipped(r);solve(r.deep);
  for(const code of ['S3','P3']){
    const key=researchPrefix+code+':space';
    const data=JSON.parse(db.get(key));
    db.set(key,JSON.stringify({...data,infrared:999,radio:-20,position:[0,0,0],angle:80,points:500,baseline:-8}));
  }
  const after=open();
  assert.equal(after.balance,36);
  assert.equal(after.deep.fix.baseline,180);
  assert.deepEqual(after.evidence,r.evidence);
  const key=prefix+'bearing';
  db.set(key,JSON.stringify(pose(bodies[0].position)));
  const broken=open();
  assert.ok(db.has(key+':damaged'));
  assert.equal(broken.balance,12);
  assert.ok(!broken.deep.fix&&!broken.deep.visited&&!broken.deep.solved);
  assert.ok(!broken.deep.select('signal'));
  db.delete(prefix+'signal:ir');
  assert.deepEqual(open().installed,['S1','S3']);
});
for(const mode of ['blocked','full'])test('deep research remains playable with storage '+mode,async()=>{
  const {r}=fixture(mode);
  await equipped(r);solve(r.deep);
  assert.ok(r.deep.solved&&r.deep.visited&&!r.persistent);
  assert.equal(r.balance,36);
});
test('passive reception suggests a revisit without granting an observation',async()=>{
  const {r}=fixture(),alerts=[],notify=createReceiverAlerts(r.deep,m=>alerts.push(m));
  notify(B);notify({...B,tick:1600});
  assert.equal(alerts.length,1);
  assert.ok(!r.deep.has('signal','radio'));
  await equipped(r);r.deep.locate(A);
  notify({...B,tick:1800});
  assert.match(alerts.at(-1),/基线/);
  r.deep.locate(B);
  notify(pose(source,2000));
  assert.match(alerts.at(-1),/近场/);
  assert.equal(r.deep.visited,false);
});
