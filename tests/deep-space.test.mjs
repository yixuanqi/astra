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
    return {getItem:k=>db.get(k)??null,removeItem:k=>db.delete(k),setItem(k,v){
      if(mode==='full')throw Error('quota');
      db.set(k,v);
    }};
  };
  const discovery=createDiscovery(bodies,store);
  for(const {id} of bodies)discovery.scan({id,...A});
  const open=(events={})=>createResearch(discovery,store,events,null);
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
  assert.ok(r.deep.select('signal'));
  assert.ok(r.deep.caseFile.solved&&r.deep.caseFile.visited);
  assert.equal(r.deep.caseFile.near.period,7.2);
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

test('N1 / replay first radio measurements, independently of fix, order and active flight',async()=>{
  const {r,open,db}=fixture(),d=r.deep;
  assert.deepEqual(d.caseFile.traces,{blue:null,drift:null,signal:null});
  assert.equal(d.caseFile.fix,null);
  assert.equal(d.caseFile.near,null);
  assert.deepEqual(d.caseFile.missing,['S3','ir','signal','P3','first','second','blue','drift']);
  await kit(r);
  const poses={blue:pose([1,2,3],8),drift:B,signal:A};
  for(const id of ['drift','signal','blue'])assert.ok(d.observe(id,'radio',poses[id]).ok);
  const saved=d.caseFile;
  assert.equal(saved,d.caseFile);
  assert.equal(saved.ready,false);
  assert.deepEqual(saved.missing,['ir','P3','first','second']);
  assert.equal(saved.fix,null);
  assert.ok(!d.select('signal'));
  for(const [id,s] of Object.entries(poses)){
    const row=saved.traces[id],expected=spectrum(id,'radio',s);
    assert.deepEqual(row.position,s.position);
    assert.equal(row.tick,s.tick);
    assert.equal(row.id,id);assert.equal(row.band,'radio');
    assert.equal(row.period,expected.period);
    assert.equal(row.strength,expected.strength);
    assert.deepEqual(row.values,expected.values);
    assert.throws(()=>{row.values[0]=0});
    assert.throws(()=>{row.position[0]=0});
  }
  assert.throws(()=>{saved.traces.signal=null});
  d.observe('signal','radio',B);
  assert.equal(d.observe('signal','ir',B).points,20);
  assert.ok(await r.install('P3'));
  d.locate(B);
  assert.deepEqual(d.caseFile.missing,['second']);
  assert.equal(d.locate(A).points,24);
  assert.ok(d.caseFile.ready);
  assert.deepEqual(d.caseFile.missing,[]);
  assert.equal(d.caseFile.fix.baseline,180);
  assert.deepEqual(d.caseFile.traces,saved.traces);
  for(const [id,period] of [['ice','5.6'],['ocean','3.1']]){
    const response=d.verify(id);
    assert.ok(!response.ok&&response.message.includes(period)&&response.message.includes('7.2'));
    assert.equal(r.balance,36);assert.equal(db.has(prefix+'case'),false);
  }
  assert.ok(d.verify('remote').ok);
  assert.equal(r.balance,36);
  assert.equal(d.caseFile.solved,true);
  assert.equal(d.caseFile.visited,false);
  assert.deepEqual(open().deep.caseFile,d.caseFile);
});

test('N1 / no detached verdict, missing reference or invalid station can resolve the case',async()=>{
  const {db,r,open}=fixture();
  db.set(prefix+'case','"remote"');
  assert.equal(open().deep.solved,false);
  await equipped(r);
  r.deep.locate(A);r.deep.locate(B);
  for(const id of ['drift','blue'])r.deep.observe(id,'radio',A);
  assert.equal(r.deep.solved,false);
  assert.equal(open().deep.solved,false);
  assert.ok(r.deep.verify('remote').ok);
  const original=new Map(db);
  for(const key of [prefix+'blue:radio',prefix+'drift:radio',prefix+'signal:radio',prefix+'signal:ir',
      prefix+'bearing',researchPrefix+'P3:space',researchPrefix+'S3:space']){
    db.delete(key);
    const next=open().deep;
    assert.ok(!next.solved&&!next.verify('remote').ok,key);
    assert.ok(next.caseFile.missing.length>0,key);
    db.set(key,original.get(key));
  }
  const p=researchPrefix+'P3:space',stored=JSON.parse(original.get(p));
  for(const patch of [{b:A,tick:A.tick},{b:pose([1,0,0]),tick:42},{a:B},{b:pose(source,stored.tick)}]){
    db.set(p,JSON.stringify({...stored,...patch}));
    const next=open();
    assert.equal(next.deep.fix,null);
    assert.equal(next.deep.solved,false);
    assert.equal(next.balance,12);
  }
  // An independent first station and a stored second station suffice.
  db.set(p,JSON.stringify({...stored,a:undefined}));
  assert.deepEqual(open().deep.caseFile,r.deep.caseFile);
  db.set(p,original.get(p));
  assert.ok(open().deep.solved);
});

test('N2 / only an active post-fix radio reading at or inside 20 u counts, even before verification',async()=>{
  for(const radius of [20.000001,20,19.999999]){
    const {r,open}=fixture();await equipped(r);
    const d=r.deep,pos=pose([source[0]+radius,...source.slice(1)],420);
    const accepted=radius<=20;
    d.observe('signal','radio',pos);
    d.locate(A);d.locate(B);
    assert.equal(d.nearby(pos),accepted);
    assert.ok(!d.nearby({...pos,recoveryFailed:true}));
    assert.ok(!d.observe('signal','radio',{...pos,recoveryFailed:true}).ok);
    assert.equal(d.visited,false);
    d.observe('signal','ir',pos);
    assert.equal(d.visited,false);
    assert.equal(d.observe('signal','radio',pos).points,0);
    assert.equal(d.visited,accepted);
    assert.equal(d.solved,false);
    assert.equal(open().deep.visited,accepted);
    if(accepted){
      const near=d.caseFile.near;
      assert.ok(Math.abs(near.distance-radius)<1e-8);
      assert.equal(near.period,7.2);
      assert.deepEqual(near.values,spectrum('signal','radio',pos).values);
      assert.deepEqual(d.caseFile.traces.signal.position,A.position);
      d.observe('signal','radio',pose(source));
      assert.deepEqual(open().deep.caseFile.near,near);
    }else assert.equal(d.caseFile.near,null);
    assert.equal(r.balance,36);
  }
});

test('N1/N2 / lost prerequisites in another tab invalidate dependencies and drop stale target',async()=>{
  const {r,open,db}=fixture();await equipped(r);solve(r.deep);
  const events=new EventTarget(),tab=open(events);
  for(const key of [prefix+'drift:radio',prefix+'blue:radio',prefix+'bearing',prefix+'near',
      prefix+'signal:ir',prefix+'signal:radio',researchPrefix+'S3:space',researchPrefix+'P3:space',
      researchPrefix+'installed',prefix+'case']){
    const old=db.get(key);
    assert.ok(tab.deep.select('signal'));
    for(const raw of [null,'{corrupt',old]){
      if(raw===null)db.delete(key);else db.set(key,raw);
      events.dispatchEvent(Object.assign(new Event('storage'),{key,newValue:raw}));
      const cold=open();
      assert.deepEqual(tab.deep.caseFile,cold.deep.caseFile,key);
      assert.deepEqual(tab.installed,cold.installed,key);
      assert.equal(tab.balance,cold.balance,key);
      if(!cold.deep.fix)assert.equal(tab.deep.target,'');
    }
    assert.equal(tab.deep.solved,true);
    assert.equal(tab.deep.visited,true);
  }
  db.delete(prefix+'drift:radio');
  events.dispatchEvent(Object.assign(new Event('storage'),{key:prefix+'drift:radio',newValue:null}));
  assert.ok(!tab.deep.solved&&tab.deep.visited);
  tab.deep.observe('drift','radio',A);
  assert.ok(!tab.deep.solved&&!open().deep.solved);
  assert.ok(tab.deep.verify('remote').ok&&open().deep.solved);
  assert.equal(open().balance,36);
});

test('N1/N2 / two tabs keep first readings and never pay again for verification or near observations',async()=>{
  const {r,open,db}=fixture();await equipped(r);
  const events=new EventTarget(),tab=open(events);
  r.deep.locate(A);tab.deep.locate(B);
  for(const id of ['blue','drift']){
    assert.ok(tab.deep.observe(id,'radio',A).ok);
    assert.equal(r.deep.observe(id,'radio',B).points,0);
  }
  events.dispatchEvent(Object.assign(new Event('storage'),{key:researchPrefix+'P3:space'}));
  assert.equal(r.deep.locate(B).points,0);
  r.deep.verify('remote');tab.deep.verify('remote');
  tab.deep.observe('signal','radio',pose(source,777));
  const snapshot=new Map(db);
  r.deep.observe('signal','radio',pose(source,888));
  for(const key of [prefix+'near',prefix+'case',researchPrefix+'P3:space']){
    events.dispatchEvent(Object.assign(new Event('storage'),{key,newValue:db.get(key)}));
  }
  assert.deepEqual(db,snapshot);
  assert.equal(tab.deep.caseFile.near.tick,777);
  assert.equal(tab.deep.caseFile.traces.blue.tick,A.tick);
  assert.equal(tab.balance,36);assert.equal(open().balance,36);
  assert.deepEqual(tab.deep.caseFile,open().deep.caseFile);
});

test('N1/N2 / a repaired S3 result or matching first station keeps real evidence but never answers or visits',async()=>{
  for(const key of [researchPrefix+'S3:space',prefix+'bearing',prefix+'signal:ir',prefix+'signal:radio']){
    const {r,open,db}=fixture();await equipped(r);solve(r.deep);
    const invalid=key.includes('signal:');
    if(invalid)db.set(key,JSON.stringify(pose(bodies[0].position)));
    else db.delete(key);
    // A storage event may not have arrived when the player takes action.
    assert.ok(!r.deep.verify('remote').ok);
    assert.ok(!r.deep.visited);
    if(invalid){
      assert.ok(db.has(key+':damaged'));
      assert.ok(!r.deep.caseFile.multispectral);
      assert.ok(r.deep.observe('signal',key.endsWith('ir')?'ir':'radio',pose(source)).ok);
    }else if(key.endsWith('S3:space')){
      assert.ok(r.deep.caseFile.infrared&&r.deep.caseFile.traces.signal);
      assert.equal(r.deep.caseFile.multispectral,false);
      r.deep.observe('signal','visible',B);
      assert.ok(!r.deep.caseFile.multispectral&&!open().deep.solved);
      r.deep.observe('signal','ir',B);
    }else r.deep.locate(A);
    const file=r.deep.caseFile;
    assert.ok(file.multispectral&&file.ready&&!file.solved&&!file.visited);
    assert.equal(r.balance,36);
    assert.deepEqual(file,open().deep.caseFile);
    assert.equal(db.get(prefix+'case:damaged'),'"remote"');
    assert.ok(db.has(prefix+'near:damaged'));
    assert.ok(r.deep.verify('remote').ok&&!r.deep.visited);
    assert.equal(r.deep.observe('signal','radio',pose(source)).points,0);
    assert.ok(open().deep.solved&&open().deep.visited);
    assert.equal(open().balance,36);
  }
});

test('N1/N2 / targeting checks a stale fix before the next storage event, including broken direct evidence',async()=>{
  for(const key of [prefix+'bearing',prefix+'signal:ir',prefix+'signal:radio',researchPrefix+'P3:space']){
    const {db,r,open}=fixture();await equipped(r);solve(r.deep);
    assert.ok(r.deep.select('signal'));
    const original=db.get(key);
    db.set(key,'{damaged');
    assert.ok(!r.deep.select('signal'));
    assert.equal(r.deep.target,'');
    assert.deepEqual(r.deep.caseFile,open().deep.caseFile);
    assert.equal(db.get(key+':damaged'),'{damaged');
    db.set(key,original);
    assert.ok(r.deep.select('signal'));
    assert.deepEqual(r.deep.caseFile,open().deep.caseFile);
    assert.equal(r.balance,36);
  }
});
