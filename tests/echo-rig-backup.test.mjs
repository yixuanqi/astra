// Untouched v0.28 downloads from two empty, offline profiles. One flew both
// sides of the rift. The other bought S1 on blue, then measured one section.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {version} from '../src/version.mjs';
import {researchPrefix} from '../src/research.mjs';
import {riftRocks} from '../src/rift.mjs';
import {riftKeys} from '../src/rift-study.mjs';
import {memory,account} from './optical-study.mjs';

const prior=name=>readFileSync(new URL('./fixtures/v0280-'+name+'.json',import.meta.url),'utf8');
const installed=researchPrefix+'installed',echo=researchPrefix+'S1:blue';
const cases=[
  ['rift',10,[4,0,4],4,0],
  ['installed',13,[25,12,13],0,0],
  ['profile',14,[41,12,29],0,1]
];

for(const [name,keys,ledger,sightings,measurements] of cases){
  test('S1 / W4 / v0.28 '+name+' restores purchases and evidence independently',()=>{
    const text=prior(name),file=JSON.parse(text),store=memory();
    assert.equal(file.version,'0.28.0');
    assert.equal(Object.keys(file.records).length,keys);
    const view=store.load(text);
    const owns=ledger[1]>0;
    assert.deepEqual([view.version,view.anchors,view.skippedAnchors,view.sightings,view.installed,view.measurements,view.balance],
      [file.version,1,0,sightings,Number(owns),measurements,ledger[2]]);
    const {r}=store.play();
    assert.equal(r.has('S1'),owns);
    assert.deepEqual(account(r),ledger);
    assert.equal(r.evidence.length,measurements);
    if(measurements){
      assert.equal(r.evidence[0].trace.length,17);
      assert.deepEqual(r.evidence[0],{...file.records[echo],points:16});
    }
    const current=JSON.parse(store.backup().exportFile());
    assert.equal(current.version,version);
    assert.equal(current.schema,1);
    assert.deepEqual(current.records,file.records);
    const before=new Map(store.db);
    store.load(text);
    assert.deepEqual(store.db,before);
    assert.deepEqual(account(store.play().r),ledger);
  });
}

test('S1 / replacing a profile removes the result, then the device, without a second charge or award',async()=>{
  const store=memory();
  store.load(prior('profile'));
  const original=JSON.parse(prior('profile')).records[echo];
  assert.equal(store.play().r.complete('S1',original),0);
  store.load(prior('installed'));
  const {r}=store.play();
  assert.equal(r.has('S1'),true);
  assert.equal(await r.install('S1'),false);
  assert.equal(store.db.has(echo),false);
  assert.deepEqual(account(r),[25,12,13]);
  assert.equal(r.complete('S1',original),16);
  assert.equal(store.play().r.complete('S1',original),0);
  assert.deepEqual(account(store.play().r),[41,12,29]);
  store.load(prior('rift'));
  assert.equal(store.db.has(echo)||store.db.has(installed),false);
  assert.equal(store.play().r.complete('S1',original),0);
  assert.deepEqual(account(store.play().r),[4,0,4]);
});

test('S1 / old profiles with just the endpoints still work without inventing a trace',()=>{
  const file=JSON.parse(prior('profile')),store=memory();
  delete file.records[echo].trace;
  store.load(JSON.stringify(file));
  const {r}=store.play();
  assert.equal(r.evidence[0].trace,undefined);
  assert.deepEqual(account(r),[41,12,29]);
  assert.deepEqual(JSON.parse(store.backup().exportFile()).records,file.records);
});

test('S2 / v0.28 already had rock collisions and four distinct measurement sectors',()=>{
  const store=memory(),backup=store.backup(),file=JSON.parse(prior('rift'));
  for(const v of ['0.27.0','0.28.1','0.29.1','1.0.0'])
    assert.throws(()=>backup.preview(JSON.stringify({...file,version:v})));
  const crossing=structuredClone(file);
  crossing.records['astra:safe:1'][0].position=riftRocks[0].center;
  assert.throws(()=>backup.preview(JSON.stringify(crossing)),/安全航迹/);
  file.records[riftKeys[0]]=file.records[riftKeys[1]];
  assert.throws(()=>backup.preview(JSON.stringify(file)));
  assert.equal(store.db.size,0);
});

test('S2 / a visual state, invalid profile or missing purchase cannot restore S1 or change the live save',()=>{
  const store=memory();
  store.load(prior('rift'));
  const backup=store.backup(),before=new Map(store.db);
  for(const update of [
    f=>f.records[researchPrefix+'echoRig']={deployed:true},
    f=>f.records[echo].deployed=true,
    f=>f.records[echo].trace[0]++,
    f=>f.records[echo].reward=16,
    f=>delete f.records[installed],
    f=>f.records[installed].push('S1'),
    f=>f.records[echo].distance=0
  ]){
    const file=JSON.parse(prior('profile'));
    update(file);
    backup.preview(prior('installed'));
    assert.throws(()=>backup.preview(JSON.stringify(file)),Error,update.toString());
    assert.throws(()=>backup.confirm());
    assert.deepEqual(store.db,before);
  }
});
