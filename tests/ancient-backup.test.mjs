import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {version} from '../src/version.mjs';
import {ancientKeys as keys} from '../src/ancient.mjs';
import {cruiseStops} from '../src/deep-space.mjs';
import {icePrefix} from '../src/ice-core.mjs';
import {microPrefix} from '../src/micro.mjs';
import {strataPrefix} from '../src/strata.mjs';
import {openBackup} from '../src/backup.mjs';
import {flightGalaxy,layoutId} from '../src/catalog.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch,researchPrefix} from '../src/research.mjs';

// Downloaded via the original, offline v0.24.3 save desk in separate
// contexts. Four single investigations and one calibrated, pre-flight save.
const archive=name=>readFileSync(new URL('fixtures/v0243-'+name+'.json',import.meta.url),'utf8');
const deep=researchPrefix+'deep:'+layoutId+':';
const near=tick=>({tick,position:[...cruiseStops[2].position]});
const flags=preview=>[preview.ancientPlan,preview.ancientPrior,preview.ancientSample,preview.ancientSolved];
const calibrated=['S1','S3','P3','B1','M1','M2','P1','P2','N1','N2','N3'];

function memory(){
  const db=new Map([['unrelated','do not touch']]);
  let fail;
  const storage=()=>({
    getItem:k=>db.get(k)??null,
    setItem(k,v){
      if(k===fail){fail=null;throw Error('quota')}
      db.set(k,v);
    },
    removeItem:k=>db.delete(k)
  });
  const open=()=>openBackup({storage,events:{}});
  function load(text){
    const b=open(),view=b.preview(text);
    b.confirm();b.dispose();
    return view;
  }
  function play(){
    const b=open(),d=createDiscovery(flightGalaxy,b.storage,{});
    return createResearch(d,b.storage,{},null);
  }
  return {db,open,load,play,failWrite:key=>{fail=key}};
}

for(const [name,count,earned,spent,balance,installed,water,rock,ice,echo] of [
  ['water',9,29,12,17,['B1'],true,false,false,false],
  ['rock',13,36,0,36,[],false,true,false,false],
  ['ice',16,12,12,0,['B1'],false,false,true,false],
  ['echo',20,84,48,36,['S1','S3','P3'],false,false,false,true],
  ['ready',84,311,200,111,calibrated,true,true,true,true]
])test('N5/S1: v0.24.3 '+name+' survives cancel, import, reload and re-export without new observations',()=>{
  const text=archive(name),original=JSON.parse(text),store=memory(),client=store.open();
  assert.equal(original.version,'0.24.3');
  assert.equal(original.schema,1);
  assert.equal(Object.keys(original.records).length,count);
  const before=new Map(store.db);
  const preview=client.preview(text);
  assert.equal(preview.balance,balance);
  assert.equal(preview.installed,installed.length);
  assert.deepEqual(flags(preview),[false,false,false,false]);
  client.cancel();
  assert.throws(()=>client.confirm(),/预览/);
  assert.deepEqual(store.db,before);

  store.load(text);
  for(let i=0;i<2;i++){
    const r=store.play();
    assert.deepEqual([r.earned,r.spent,r.balance],[earned,spent,balance]);
    assert.deepEqual(r.installed,installed);
    assert.deepEqual([!!r.micro.file.water,r.strata.file.solved,r.ice.file.solved,r.deep.solved],
      [water,rock,ice,echo]);
    assert.equal(r.deep.visited,false);
    const {ready,plan,prior,sample,solved}=r.ancient.file;
    assert.equal(ready,name==='ready');
    assert.deepEqual([plan,prior,sample,solved],[null,null,null,false]);
    assert.equal(r.ice.file.linked,name==='ready');
    assert.deepEqual(r.outposts.shipments.map(s=>s.remaining),name==='ready'?[21]:[]);
    const output=store.open().exportFile(),saved=JSON.parse(output);
    assert.equal(saved.version,version);
    assert.deepEqual(saved.records,original.records);
    assert.equal(store.db.get('unrelated'),'do not touch');
    if(i===0)store.load(output);
  }
});

test('N5/S1: preserve a prediction before P2 calibration or a separate microscope verdict',()=>{
  const store=memory(),copy=memory(),uncalibrated=JSON.parse(archive('ready'));
  delete uncalibrated.records[researchPrefix+'P2:pulse'];
  delete uncalibrated.records[microPrefix+'case'];
  store.load(JSON.stringify(uncalibrated));
  const r=store.play();
  assert.ok(!r.micro.file.solved&&r.ice.file.linked&&r.ancient.file.ready);
  assert.ok(r.ancient.predict([4,7]).ok);
  const text=store.open().exportFile();
  assert.deepEqual(flags(copy.load(text)),[true,false,false,false]);
  assert.equal(copy.play().ancient.capture(near(4020)).ok,false);
  assert.deepEqual(JSON.parse(copy.open().exportFile()).records,JSON.parse(text).records);
});

test('N2/N6: visiting the source does not create a prediction or a measurement for it',()=>{
  const store=memory();
  store.load(archive('ready'));
  assert.ok(store.play().deep.observe('signal','radio',near(4020)).ok);
  const copy=memory();
  assert.deepEqual(flags(copy.load(store.open().exportFile())),[false,false,false,false]);
  const r=copy.play();
  assert.equal(r.deep.caseFile.near.period,7.2);
  assert.equal(r.deep.caseFile.near.tick,4020);
  assert.ok(r.ancient.predict([4,7]).ok);
  assert.equal(copy.play().ancient.verify('source').ok,false);
  assert.equal(copy.play().ancient.file.sample,null);
  // A flight timer can restart. The recorded order is independent of tick.
  assert.ok(copy.play().ancient.capture(near(7)).ok);
  assert.ok(copy.play().ancient.verify('source').ok);
  assert.equal(copy.play().deep.caseFile.near.tick,4020);
  assert.deepEqual(flags(store.load(copy.open().exportFile())),[true,false,true,true]);
  assert.equal(store.play().ancient.file.solved,true);
});

// Reopen the ordinary ledger after each operation. A pre-prediction reading
// remains available for comparison and can never become the later observation.
function stages(){
  const store=memory();
  store.load(archive('ready'));
  const chapter=()=>store.play().ancient,save=()=>store.open().exportFile();
  assert.ok(chapter().capture(near(4060)).ok);
  const prior=save();
  assert.ok(chapter().predict([4,7]).ok);
  const plan=save();
  assert.equal(chapter().verify('source').ok,false);
  assert.ok(chapter().capture(near(4516)).ok);
  const sample=save();
  assert.equal(chapter().verify('control').ok,false);
  assert.deepEqual(JSON.parse(save()).records,JSON.parse(sample).records);
  assert.ok(chapter().verify('source').ok);
  return {prior,plan,sample,solved:save()};
}

test('N6/S1: chapter snapshots restore in both directions, including an unanswered comparison',()=>{
  const {prior,plan,sample,solved}=stages(),store=memory();
  for(const [text,expected] of [
    [prior,[false,true,false,false]], [plan,[true,true,false,false]],
    [sample,[true,true,true,false]], [solved,[true,true,true,true]],
    [solved,[true,true,true,true]], [plan,[true,true,false,false]],
    [archive('ready'),[false,false,false,false]], [solved,[true,true,true,true]]
  ]){
    const preview=store.load(text);
    assert.deepEqual(flags(preview),expected);
    const r=store.play(),f=r.ancient.file;
    assert.deepEqual([!!f.plan,!!f.prior,!!f.sample,f.solved],expected);
    assert.deepEqual([r.earned,r.spent,r.balance],[311,200,111]);
    assert.deepEqual(r.installed,calibrated);
    assert.deepEqual(r.outposts.shipments.map(s=>s.remaining),[21]);
    assert.deepEqual(JSON.parse(store.open().exportFile()).records,JSON.parse(text).records);
  }
});

test('N6/S2: reject missing dependencies, substituted traces and version downgrades before writing',()=>{
  const {solved}=stages(),store=memory();
  store.load(archive('water'));
  const before=new Map(store.db),client=store.open();
  function reject(change){
    const file=JSON.parse(solved);
    change(file.records,file);
    client.preview(solved);
    assert.throws(()=>client.preview(JSON.stringify(file)));
    assert.throws(()=>client.confirm(),/预览/);
    assert.deepEqual(store.db,before);
  }
  for(const key of [keys.plan,keys.sample,deep+'case',deep+'near',strataPrefix+'case',
    icePrefix+'link',researchPrefix+'P2:pulse'])reject(records=>delete records[key]);
  reject((_,file)=>{file.version='0.24.3'});
  reject(records=>{records[keys.sample]=records[keys.prior]});
  reject(records=>{records[keys.plan].marks=[4,4]});
  reject(records=>{records[keys.plan].basis.radio.blue.tick++});
  reject(records=>{records[keys.sample].clock.correction+=.1});
  reject(records=>{records[keys.sample].seq=records[keys.plan].seq});
  reject(records=>{records[keys.prior].source[0]+=1});
  reject(records=>{records[keys.sample].control.pop()});
  reject(records=>{records[keys.sample].pose.position=[0,0,0]});
  reject(records=>{records[keys.sample].points=1});
  reject(records=>{records[keys.case]={solved:true}});
});

test('S2/S3: a failed final verdict write rolls back, a concurrent prediction cancels import',()=>{
  const {solved}=stages(),store=memory();
  store.load(archive('ready'));
  const client=store.open(),before=new Map(store.db);
  client.preview(solved);
  store.failWrite(keys.case);
  assert.throws(()=>client.confirm(),/已保留/);
  assert.deepEqual(store.db,before);
  client.preview(solved);
  assert.ok(store.play().ancient.predict([4,7]).ok);
  const live=new Map(store.db);
  assert.throws(()=>client.confirm(),/已变化/);
  assert.deepEqual(store.db,live);
  assert.deepEqual(flags(client.preview(client.exportFile())),[true,false,false,false]);
});
